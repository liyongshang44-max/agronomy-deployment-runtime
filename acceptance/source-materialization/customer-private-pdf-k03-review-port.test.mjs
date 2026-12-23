import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPrincipal,publishBuiltinRoleAssignment,publishKnowledgeGovernancePolicy} from '../../packages/authorization/src/index.mjs';
import {publishRightsGrant} from '../../packages/rights-authority/src/index.mjs';
import {sourceReviewResourceId} from '../../packages/knowledge-registry/src/source-faithful.mjs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {createCustomerPrivatePdfK03ReviewPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-k03-review-port-v1.mjs';
import {createDurableCustomerPdfFixtureV1,aciarPdfSha256,makeSowingPreviewPdf} from './customer-private-pdf-durable.fixture.mjs';

const fixturePath=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
for(const mode of ['no-cover','Portugal','real']){const real=mode==='real',other=mode==='Portugal';test(real?'real ACIAR PDF: independent reviewer explicitly accepts retained title context without field applicability':
 other?'authored Corn Portugal PDF title uses dynamic K02 and K03 country mapping':'authored PDF: trusted reviewer accepts a source assertion only, then reopens review',{skip:real&&!fixturePath},async()=>{
 const original=real?readFileSync(fixturePath):makeSowingPreviewPdf({titleLines:other?['Field Crop Manual: Corn','A Guide to Upland Production in Portugal']:[]}), page=real?22:1;
 const hash=sourceContentHash(original);
 if(real)assert.equal(hash,aciarPdfSha256);
 const fx=createDurableCustomerPdfFixtureV1({original,real,sourceCountryHint:real?'KH':'NL',targetCountry:'NL'});
 const reviewer=createPrincipal({...fx.scope,type:'USER',principalId:'test-independent-pdf-reviewer'}),
  owner={...fx.scope,type:'USER',principalId:'test-rights-owner'};
 let admitted=true,remainingReviewChecks=Infinity;
 const request={actor:reviewer,slotId:fx.slotId,assertCurrent:async()=>{}};
 const audit=(eventId,actor=owner)=>({eventId,occurredAt:new Date(fx.clock()).toISOString(),actor:{type:actor.type,id:actor.principalId}});
 try {
  await fx.guardedPort.intakeOriginal({...request,actor:fx.uploader,bytes:original});
  fx.grantPdfExtraction();
  const draft=await fx.draftPort.draftClaims({...request,actor:fx.reader,page});
  const {grantDisplay,...binding}=fx.state.withTransaction({write:true,run:({ledger})=>{
   const rows=ledger.exportSnapshot().records;
   const originalRef=rows.find(r=>r.ref.kind==='SourceArtifact').ref;
   const sourceRef=ledger.resolve(originalRef).semanticPayload.sourceRef;
   const role=publishBuiltinRoleAssignment({ledger,logicalId:'pdf-real-independent-role',version:'1',principal:reviewer,
    role:'AGRONOMY_REVIEWER',scope:fx.scope,audit:audit('reviewer-role')});
   const policy=publishKnowledgeGovernancePolicy({ledger,logicalId:'pdf-real-independent-review-policy',version:'1',
    ownership:fx.scope,resourceId:sourceReviewResourceId(sourceRef),visibilityPolicy:[{principalId:reviewer.principalId}],
    qualificationScope:[{use:'*'}],deploymentScope:[{organizationId:fx.scope.organizationId}],audit:audit('reviewer-policy')});
   const rightsPolicyRef=rows.find(r=>r.ref.kind==='RightsPolicy').ref;
   return {originalRef,roleAssignmentRefs:[role.ref],reviewPolicyRef:policy.ref,rightsPolicyRef,
    grantDisplay:{logicalId:'pdf-reviewer-display-only',version:'1',rightsPolicyRef,subjectRef:originalRef,grantorPrincipal:owner,
     grantee:{...fx.scope,principalId:reviewer.principalId},rules:[{operation:'DISPLAY_EXCERPT',
      purposes:['CUSTOMER_PRIVATE_PDF_SOURCE_FAITHFUL_REVIEW_TEST_ONLY'],jurisdictions:['KH'],obligations:[]}],
     validFrom:new Date(fx.clock()).toISOString(),validUntil:fx.until,audit:audit('reviewer-excerpt-right')}};
  }});
  const makePort=()=>createCustomerPrivatePdfK03ReviewPortV1({testOnly:true,state:fx.state,fieldId:fx.fieldId,pdfSlots:[fx.slotId],
   clock:fx.clock,resolveReviewSelection:({actor,action})=>admitted&&actor.principalId===reviewer.principalId&&
    (action!=='REVIEW_SOURCE_FAITHFUL'||--remainingReviewChecks>=0)?{
     ...binding,...fx.scope,principalId:reviewer.principalId,status:'ACTIVE',validUntil:fx.until,
     fieldId:fx.fieldId,slotId:fx.slotId,compilationRef:draft.compilationRef,rightsEvaluator:owner,jurisdiction:'KH'
    }:null});
  await assert.rejects(makePort().listCandidates({...request,actor:fx.uploader}),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  await assert.rejects(makePort().listCandidates({...request,actor:{...reviewer,tenantId:'another-tenant'}}),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  await assert.rejects(makePort().listCandidates(request),{code:'RIGHTS_DENIED'});
  fx.state.withTransaction({write:true,run:({ledger})=>publishRightsGrant({ledger,...grantDisplay})});
  const pending=await makePort().listCandidates(request);
  assert.equal(pending.originalHash,hash);
  assert.equal(pending.candidates.length,2);
  assert.equal(pending.productionAuthority,false);
  for(const row of pending.candidates){
   assert.equal(row.disposition,'PENDING_INDEPENDENT_REVIEW');
   assert.equal(row.page,page);
   assert.equal(row.evidenceHash,sourceContentHash(Buffer.from(row.evidenceText)));
  }
  const target={...request,claimCandidateRef:pending.candidates[0].claimCandidateRef,
   disposition:'ACCEPT_SOURCE_FAITHFUL',reasonCodes:[]};
  if(real||other){
   assert.equal(pending.targetDisposition,'OUTSIDE_SOURCE_COUNTRY_HINT_NOT_APPLIED');
   const citations=pending.candidates[0].sourceContextEvidence;
   assert.deepEqual(citations.map(c=>[c.family,c.value,c.page]),[['BIOLOGICAL','MAIZE',1],['JURISDICTION_ECONOMIC',real?'KH':'PT',1]]);
   assert.ok(citations.every(c=>sourceContentHash(Buffer.from(c.evidenceText))===c.evidenceHash));
   await assert.rejects(makePort().reviewCandidate(target),{code:'PRIVATE_PDF_REVIEW_EXPLICIT_CONTEXT_ADJUDICATION_REQUIRED'});
   await assert.rejects(makePort().reviewCandidate({...target,contextAdjudication:{BIOLOGICAL:[{semanticId:'wrong.semantic.id',valueType:'CATEGORY'}]}}),
    {code:'PRIVATE_PDF_REVIEW_EXPLICIT_CONTEXT_ADJUDICATION_REQUIRED'});
   target.contextAdjudication={BIOLOGICAL:[{semanticId:'crop.code',valueType:'CATEGORY'}],
    JURISDICTION_ECONOMIC:[{semanticId:'document.region.country',valueType:'CATEGORY'}]};
  }else assert.deepEqual(pending.candidates[0].sourceContextEvidence,[]);
  remainingReviewChecks=1;
  await assert.rejects(makePort().reviewCandidate(target),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  assert.equal(fx.state.counts().records.SourceFaithfulReviewDecision,undefined);
  remainingReviewChecks=Infinity;
  const decision=await makePort().reviewCandidate(target);
  assert.equal(decision.productionAuthority,false);
  assert.equal(decision.disposition,target.disposition);
  assert.equal(decision.claimRef?.kind??null,'Claim');
  await assert.rejects(makePort().reviewCandidate(target),{code:'PRIVATE_PDF_REVIEW_ALREADY_RECORDED'});
  fx.reopen();
  const reopened=await makePort().listCandidates(request);
  assert.deepEqual(reopened.candidates[0].reviewRef,decision.reviewRef);
  assert.equal(reopened.candidates[0].evidenceHash,pending.candidates[0].evidenceHash);
  assert.equal(reopened.candidates[1].reviewRef,null);
  admitted=false;
  await assert.rejects(makePort().listCandidates(request),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  assert.equal(fx.state.counts().records.SourceFaithfulReviewDecision,1);
  assert.equal(fx.state.counts().records.QualifiedKnowledge,undefined);
 }finally{fx.close();}
});}
