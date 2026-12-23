import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {authorizeKnowledgeInspection,authorizeKnowledgeQualification,createPrincipal,publishBuiltinRoleAssignment,publishKnowledgeGovernancePolicy,recordAuthorizationDecision}
 from '../../packages/authorization/src/index.mjs';
import {SourceFaithfulReviewService,sourceReviewResourceId} from '../../packages/knowledge-registry/src/source-faithful.mjs';
import {ScientificQualificationService,qualificationResourceId} from '../../packages/knowledge-registry/src/qualification.mjs';
import {SOURCE_CONTEXT_FAMILIES} from '../../packages/scientific-compiler/src/index.mjs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {createDurableCustomerPdfFixtureV1,aciarPdfSha256,makeSowingPreviewPdf} from './customer-private-pdf-durable.fixture.mjs';

const file=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
for(const real of [false,true])test(real?'ACIAR PDF: existing K03 independent reviewer rejects an isolated proposed use because local seed context is unreported, NL not applied':
 'authored PDF: independent K03 acceptance is source assertion only, not a sowing qualification',
 {skip:real&&!file},async()=>{
 const original=real?readFileSync(file):makeSowingPreviewPdf(),digest=sourceContentHash(original);
 if(real)assert.equal(digest,aciarPdfSha256);
 const page=real?22:1,fx=createDurableCustomerPdfFixtureV1({original,real,targetCountry:'NL',sourceCountryHint:real?'KH':'NL'});
 const request={slotId:fx.slotId,assertCurrent:async()=>{}};
 const reviewer=createPrincipal({...fx.scope,principalId:'isolated-test-k03-reviewer',type:'USER'});
 const audit=(id,who=reviewer)=>({eventId:id,occurredAt:new Date(fx.clock()).toISOString(),actor:{type:who.type,id:who.principalId}});
 const iam={type:'SERVICE_ACCOUNT',principalId:'isolated-test-iam'};
 const list=(ledger,ref)=>{
  const p=ledger.resolve(ref).semanticPayload;
  assert.equal(p.outputAuthority,'PROPOSAL_ONLY');
  const decisions=ledger.exportSnapshot().records.filter(x=>x.ref.kind==='SourceFaithfulReviewDecision');
  return p.claimCandidateRefs.map((claimRef,i)=>{
   const claim=ledger.resolve(claimRef);
   const context=ledger.resolve(p.sourceContextCandidateRefs[i]);
   assert.deepEqual(context.semanticPayload.claimCandidateRef,claimRef);
   const decision=decisions.find(x=>x.semanticPayload.claimCandidateRef.semanticHash===claimRef.semanticHash);
   return {claim,context,decision};
  });
 };
 try{
  await fx.guardedPort.intakeOriginal({...request,actor:fx.uploader,bytes:original});
  fx.grantPdfExtraction();
  const draft=await fx.draftPort.draftClaims({...request,actor:fx.reader,page});
  assert.equal(draft.reviewState,'PENDING_INDEPENDENT_REVIEW');
  assert.equal(draft.targetDisposition,real?'OUTSIDE_SOURCE_COUNTRY_HINT_NOT_APPLIED':'PENDING_INDEPENDENT_REVIEW');
  const proof=fx.state.withTransaction({write:true,run:({ledger})=>{
   const rows=list(ledger,draft.compilationRef);
   assert.equal(rows.length,2);
   assert.ok(rows.every(r=>!r.decision));
   const source=ledger.resolve(rows[0].claim.semanticPayload.sourceRef);
   const roleAssignment=publishBuiltinRoleAssignment({ledger,logicalId:'test-pdf-K03-reviewer-role',version:'1',
    principal:reviewer,role:'AGRONOMY_REVIEWER',scope:fx.scope,audit:audit('role',iam)});
   const policy=publishKnowledgeGovernancePolicy({ledger,logicalId:'test-pdf-K03-review-policy',version:'1',
    resourceId:sourceReviewResourceId(source.ref),ownership:fx.scope,
    visibilityPolicy:[{principalId:reviewer.principalId}],qualificationScope:[{use:'*'}],
    deploymentScope:[{organizationId:fx.scope.organizationId}],audit:audit('policy',iam)});
   const decision=authorizeKnowledgeInspection({principal:reviewer,policy,roleAssignments:[roleAssignment],authorizationScope:fx.scope});
   const auth=recordAuthorizationDecision({ledger,decision,audit:audit('review-authorization',iam)});
   const service=new SourceFaithfulReviewService({ledger});
   const outputs=[];
   for(const [i,row] of rows.entries()){
    const {sourceLocator,sourceArtifactContentHash,assertion}=row.claim.semanticPayload;
    assert.equal(sourceArtifactContentHash,digest);
    assert.equal(sourceLocator.coordinates.page,page);
    assert.equal(sourceLocator.coordinates.evidenceText,assertion);
    assert.equal(sourceLocator.evidenceHash,sourceContentHash(Buffer.from(assertion)));
    // Separate independent rejection fixture; verified cover geography does not supply seed context.
    if(real){
     assert.equal(row.context.semanticPayload.contextFamilies.JURISDICTION_ECONOMIC.status,'REPORTED');
     assert.equal(row.context.semanticPayload.contextFamilies.MANAGEMENT.status,'NOT_REPORTED');
    }
    const input={reviewLogicalId:'test-pdf-review-'+i,reviewVersion:'1',compilationResultRef:draft.compilationRef,
     claimCandidateRef:row.claim.ref,sourceContextCandidateRef:row.context.ref,
     disposition:real?'REJECT_SOURCE_FAITHFUL':'ACCEPT_SOURCE_FAITHFUL',
     reasonCodes:real?['MATERIAL_SOURCE_CONTEXT_OMITTED']:[],
     contextAdjudication:Object.fromEntries(SOURCE_CONTEXT_FAMILIES.map(k=>[k,[]])),
     reviewPrincipal:reviewer,authorizationDecisionAuditRef:auth.ref,
     claimLogicalId:'test-pdf-assertion-'+i,claimVersion:'1',sourceContextLogicalId:'test-pdf-context-'+i,sourceContextVersion:'1',
     audit:audit('review-'+i)};
    assert.throws(()=>service.reviewCandidate({...input,reviewPrincipal:fx.uploader,audit:audit('wrong-reviewer-'+i,fx.uploader)}));
    const reviewed=service.reviewCandidate(input);
    if(real){
     assert.ok(!reviewed.claim&&!reviewed.sourceContext);
     assert.deepEqual(reviewed.review.semanticPayload.reasonCodes,['MATERIAL_SOURCE_CONTEXT_OMITTED']);
    }else{
     assert.equal(reviewed.claim.semanticPayload.authorityClass,'SOURCE_ASSERTION');
     assert.deepEqual(reviewed.claim.semanticPayload.sourceLocator,sourceLocator);
     assert.equal(reviewed.claim.semanticPayload.assertion,assertion);
     assert.ok(!('structured' in reviewed.claim.semanticPayload));
     assert.throws(()=>JSON.parse(reviewed.claim.semanticPayload.assertion)); // not the existing projection claim envelope
    }
    outputs.push(reviewed.review.ref);
   }
   if(!real){
    const payload=ledger.resolve(outputs[0]).semanticPayload;
    // Exercise existing K04 with DOCUMENT_COORDINATE in a non-agronomic,
    // isolated use only. No QualifiedKnowledge or sowing-use decision is made.
    const claim=ledger.listVersions('Claim','test-pdf-assertion-0')[0];
    const context=ledger.listVersions('SourceContext','test-pdf-context-0')[0];
    assert.equal(payload.disposition,'ACCEPT_SOURCE_FAITHFUL');
    const approver=createPrincipal({...fx.scope,principalId:'isolated-test-k04-approver',type:'USER'});
    const target={use:'TEST_ONLY_PDF_LOCATOR_REVIEW'};
    const assignment=publishBuiltinRoleAssignment({ledger,logicalId:'test-pdf-K04-approver-role',version:'1',
     principal:approver,role:'SCIENTIFIC_APPROVER',scope:fx.scope,audit:audit('qualification-role',iam)});
    const usePolicy=publishKnowledgeGovernancePolicy({ledger,logicalId:'test-pdf-K04-policy',version:'1',
     resourceId:qualificationResourceId(claim,context),ownership:fx.scope,visibilityPolicy:[{principalId:approver.principalId}],
     qualificationScope:[target],deploymentScope:[{organizationId:fx.scope.organizationId}],audit:audit('qualification-policy',iam)});
    const recorded=recordAuthorizationDecision({ledger,decision:authorizeKnowledgeQualification({principal:approver,policy:usePolicy,
     roleAssignments:[assignment],qualificationTarget:target,authorizationScope:fx.scope}),audit:audit('qualification-authorization',iam)});
    const output=new ScientificQualificationService({ledger}).recordQualificationDecision({
     decisionLogicalId:'test-pdf-K04-locator-only',decisionVersion:'1',claimRef:claim,sourceContextRef:context,
     disposition:'QUALIFY_USE',qualificationTarget:target,approverPrincipal:approver,
     authorizationDecisionAuditRef:recorded.ref,audit:audit('qualify-locator-only',approver)});
    assert.deepEqual(output.semanticPayload.qualificationTarget,target);
   }
   return outputs;
  }});
  fx.reopen();
  fx.state.withTransaction({write:false,run:({ledger})=>{
   const rows=list(ledger,draft.compilationRef);
   assert.deepEqual(rows.map(r=>r.decision.ref),proof);
   assert.equal(ledger.exportSnapshot().records.filter(r=>r.ref.kind==='QualifiedKnowledge').length,0);
  }});
  assert.equal(fx.state.counts().records.Claim,real?undefined:2);
  assert.equal(fx.state.counts().records.ScientificQualificationDecision,real?undefined:1);
  assert.equal(fx.state.counts().records.SourceFaithfulReviewDecision,2);
 }finally{fx.close();}
});
