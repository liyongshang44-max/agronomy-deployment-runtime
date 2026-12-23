// Isolated reviewer host seam, NOT an identity provider, HTTP route, or scientific-use grant.
import {documentCountryFromTitleEvidence,supportedCropFromTitleEvidence} from './customer-private-pdf-title-context-v1.mjs';
import {isDeepStrictEqual} from 'node:util';
import {assertAuthorityRef,sameAuthorityRef} from '../../packages/contracts/src/authority.mjs';
import {authorizeKnowledgeInspection,recordAuthorizationDecision} from '../../packages/authorization/src/index.mjs';
import {evaluateRightsReadOnly} from '../../packages/rights-authority/src/index.mjs';
import {SourceFaithfulReviewService,sourceReviewResourceId} from '../../packages/knowledge-registry/src/source-faithful.mjs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';

const purpose='CUSTOMER_PRIVATE_PDF_SOURCE_FAITHFUL_REVIEW_TEST_ONLY';
const fail=code=>Object.assign(Error(code),{code});
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(x);
const digest=x=>sourceContentHash(Buffer.from(x,'utf8'));
const sameScope=(a,b)=>a?.organizationId===b?.organizationId&&a?.tenantId===b?.tenantId;
const exactScopedRole=(role,actor)=>role?.principal?.type===actor.type&&role.principal.principalId===actor.principalId&&
 sameScope(role.principal,actor)&&sameScope(role.scope,actor);
const requestKeys=(x,k)=>x&&Object.keys(x).length===k.length&&k.every(key=>Object.hasOwn(x,key));
const kinds=(ledger,ref,kind)=>{const r=ledger.resolve(assertAuthorityRef(ref));if(r?.ref.kind!==kind)throw fail('PRIVATE_PDF_REVIEW_SELECTION_DENIED');return r;};

function titleContextForReview(families,metadata){
 const adjudication={},evidence=[];
 for(const [family,record] of Object.entries(families)){
  if(record.status==='NOT_REPORTED'&&record.dimensions?.length===0){adjudication[family]=[];continue;}
  const expected=family==='BIOLOGICAL'?['document.crop.identity',metadata.documentCropHint,'crop.code',supportedCropFromTitleEvidence]:
   family==='JURISDICTION_ECONOMIC'?['document.regional.scope',metadata.documentRegionHint,'document.region.country',documentCountryFromTitleEvidence]:null;
  const d=record.dimensions?.[0],loc=d?.sourceLocator,c=loc?.coordinates;
  if(metadata.sourceContextRevision!=='RETAINED_PDF_TITLE_SOURCE_CONTEXT_V2'||record.status!=='REPORTED'||
     record.dimensions?.length!==1||!expected?.[1]||d.semanticHint!==expected[0]||d.valueCandidate!==expected[1]||
     d.supportClass!=='EXPLICIT_SOURCE'||loc?.kind!=='DOCUMENT_COORDINATE'||loc.scheme!=='PDF_PAGE_TEXT_V1'||
     c?.page!==1||typeof c.evidenceText!=='string'||expected[3](c.evidenceText)!==d.valueCandidate||
     !Number.isSafeInteger(c.start)||c.start<0||c.endExclusive!==c.start+c.evidenceText.length||
     c.pageTextHash!==metadata.titlePageTextHash||digest(c.evidenceText)!==loc.evidenceHash)
   return {adjudication:null,evidence:[]};
  adjudication[family]=[{semanticId:expected[2],valueType:'CATEGORY'}];
  evidence.push({family,value:d.valueCandidate,page:c.page,evidenceText:c.evidenceText,evidenceHash:loc.evidenceHash,pageTextHash:c.pageTextHash});
 }
 return {adjudication,evidence};
}

export function createCustomerPrivatePdfK03ReviewPortV1({testOnly,state,fieldId,pdfSlots,resolveReviewSelection,clock=Date.now}={}){
 if(testOnly!==true||typeof state?.withTransaction!=='function'||!label(fieldId)||!Array.isArray(pdfSlots)||
   pdfSlots.length<1||pdfSlots.length>16||!pdfSlots.every(label)||new Set(pdfSlots).size!==pdfSlots.length||
   typeof resolveReviewSelection!=='function'||typeof clock!=='function')throw fail('PRIVATE_PDF_REVIEW_CONFIGURATION_INVALID');
 const slots=new Set(pdfSlots);
 async function run(input,submit){
  const keys=['actor','slotId','assertCurrent',...(submit?['claimCandidateRef','disposition','reasonCodes',...(Object.hasOwn(input??{},'contextAdjudication')?['contextAdjudication']:[])]:[])];
  if(!requestKeys(input,keys)||typeof input.assertCurrent!=='function'||!label(input.slotId))
   throw fail('PRIVATE_PDF_REVIEW_REQUEST_INVALID');
  const {slotId,assertCurrent}=input,actor=structuredClone(input.actor);
  const requested=submit?structuredClone({claimCandidateRef:input.claimCandidateRef,disposition:input.disposition,reasonCodes:input.reasonCodes,contextAdjudication:input.contextAdjudication}):null;
  if(!slots.has(slotId)||actor?.type!=='USER'||![actor.principalId,actor.organizationId,actor.tenantId].every(label))
   throw fail('PRIVATE_PDF_REVIEW_SELECTION_DENIED');
  if(submit&&(!Array.isArray(requested.reasonCodes)||requested.reasonCodes.length>8||!requested.reasonCodes.every(label)||
    !['ACCEPT_SOURCE_FAITHFUL','REJECT_SOURCE_FAITHFUL'].includes(requested.disposition)))throw fail('PRIVATE_PDF_REVIEW_REQUEST_INVALID');
  await assertCurrent();
  const result=state.withTransaction({write:submit,run:({ledger})=>{
   const authorize=(action)=>{
    const now=new Date(clock()).toISOString();
    const binding=resolveReviewSelection({actor:structuredClone(actor),fieldId,slotId,action,at:now});
    if(binding?.status!=='ACTIVE'||binding.fieldId!==fieldId||binding.slotId!==slotId||binding.principalId!==actor.principalId||
       !sameScope(binding,actor)||!(Date.parse(binding.validUntil)>Date.parse(now))||
       !Array.isArray(binding.roleAssignmentRefs)||binding.roleAssignmentRefs.length<1||binding.roleAssignmentRefs.length>16)
     throw fail('PRIVATE_PDF_REVIEW_SELECTION_DENIED');
    const compilation=kinds(ledger,binding.compilationRef,'ScientificCompilationResult');
    const p=compilation.semanticPayload;
    const source=kinds(ledger,p.sourceRef,'Source');
    const original=kinds(ledger,binding.originalRef,'SourceArtifact');
    if(!sameScope(source.semanticPayload.ownership,actor)||!sameAuthorityRef(original.semanticPayload.sourceRef,source.ref)||
       !sameAuthorityRef(p.sourceArtifactRef,original.ref)||p.sourceArtifactContentHash!==original.semanticPayload.contentHash||
       original.semanticPayload.mediaType!=='application/pdf'||original.semanticPayload.materializationIdentity!==slotId||
       p.outputAuthority!=='PROPOSAL_ONLY'||p.runMetadata?.reviewState!=='PENDING_INDEPENDENT_REVIEW'||
       !Array.isArray(p.claimCandidateRefs)||p.claimCandidateRefs.length<1||p.claimCandidateRefs.length>2||
       p.sourceContextCandidateRefs?.length!==p.claimCandidateRefs.length)
     throw fail('PRIVATE_PDF_REVIEW_SELECTION_DENIED');
    const policy=kinds(ledger,binding.reviewPolicyRef,'KnowledgeGovernancePolicy');
    if(!sameScope(policy.semanticPayload.ownership,actor)||policy.semanticPayload.resourceId!==sourceReviewResourceId(source.ref))
     throw fail('PRIVATE_PDF_REVIEW_SELECTION_DENIED');
    const assignments=binding.roleAssignmentRefs.map(r=>kinds(ledger,r,'RoleAssignment'));
    const decision=authorizeKnowledgeInspection({principal:actor,policy,roleAssignments:assignments,
     authorizationScope:{organizationId:actor.organizationId,tenantId:actor.tenantId}});
    if(!decision.allowed||!Object.values(decision.assignmentRefs??[]).some(ref=>{
     const role=ledger.resolve(ref).semanticPayload;
     return exactScopedRole(role,actor)&&role.permissions?.includes('source.read')&&role.permissions?.includes('knowledge.inspect');
    }))throw fail('PRIVATE_PDF_REVIEW_SELECTION_DENIED');
    evaluateRightsReadOnly({ledger,rightsPolicyRef:binding.rightsPolicyRef,subjectRef:original.ref,actor,
     evaluatorPrincipal:binding.rightsEvaluator,operation:'DISPLAY_EXCERPT',purpose,jurisdiction:binding.jurisdiction,
     evaluatedAt:now,enforceableObligations:[]});
    return {binding,compilation,p,decision,original,now};
   };
   const action=submit?'REVIEW_SOURCE_FAITHFUL':'LIST_SOURCE_FAITHFUL_CANDIDATES';
   const selected=authorize(action);
   const {compilation,p,decision,original,now}=selected;
   const currentDecisions=ledger.exportSnapshot().records.filter(x=>x.ref.kind==='SourceFaithfulReviewDecision');
   const pairs=p.claimCandidateRefs.map((ref,i)=>{
    const claim=kinds(ledger,ref,'ClaimCandidate'),context=kinds(ledger,p.sourceContextCandidateRefs[i],'SourceContextCandidate');
    const locator=claim.semanticPayload.sourceLocator,c=locator?.coordinates;
    if(!sameAuthorityRef(context.semanticPayload.claimCandidateRef,claim.ref)||!sameAuthorityRef(claim.semanticPayload.sourceArtifactRef,original.ref)||
     !sameAuthorityRef(context.semanticPayload.sourceArtifactRef,original.ref)||claim.semanticPayload.sourceArtifactContentHash!==p.sourceArtifactContentHash||
     context.semanticPayload.sourceArtifactContentHash!==p.sourceArtifactContentHash||locator?.kind!=='DOCUMENT_COORDINATE'||locator.scheme!=='PDF_PAGE_TEXT_V1'||
     !Number.isSafeInteger(c?.page)||c.page<1||c.page>80||typeof c.evidenceText!=='string'||c.evidenceText.length>1024||
     c.evidenceText!==claim.semanticPayload.assertion||c.pageTextHash!==p.runMetadata.pageTextHash||digest(c.evidenceText)!==locator.evidenceHash||
     !Number.isSafeInteger(c.start)||c.start<0||c.endExclusive!==c.start+c.evidenceText.length)
     throw fail('PRIVATE_PDF_REVIEW_LOCATOR_UNVERIFIED');
    const prior=currentDecisions.filter(r=>sameAuthorityRef(r.semanticPayload.claimCandidateRef,claim.ref));
    if(prior.length>1)throw fail('PRIVATE_PDF_REVIEW_DECISION_CONFLICT');
    return {claim,context,c,locator,prior:prior[0],titleContext:titleContextForReview(context.semanticPayload.contextFamilies,p.runMetadata)};
   });
   if(!submit)return {compilationRef:compilation.ref,originalHash:p.sourceArtifactContentHash,targetDisposition:p.runMetadata.targetDisposition,
    candidates:pairs.map(({claim,c,locator,prior,titleContext})=>({claimCandidateRef:claim.ref,page:c.page,evidenceText:c.evidenceText,
     evidenceHash:locator.evidenceHash,pageTextHash:c.pageTextHash,disposition:prior?.semanticPayload.disposition??'PENDING_INDEPENDENT_REVIEW',
     reviewRef:prior?.ref??null,sourceContextEvidence:titleContext.evidence})),productionAuthority:false};
   const pair=pairs.find(x=>sameAuthorityRef(x.claim.ref,requested.claimCandidateRef));
   if(!pair)throw fail('PRIVATE_PDF_REVIEW_SELECTION_DENIED');
   if(pair.prior)throw fail('PRIVATE_PDF_REVIEW_ALREADY_RECORDED');
   // Source fidelity is separate from applying a reference in the target field.
   // Only the narrow verified title semantics are mapped here.
   if(requested.disposition==='ACCEPT_SOURCE_FAITHFUL'){
    const expected=pair.titleContext.adjudication;
    if(!expected)throw fail('PRIVATE_PDF_REVIEW_NEEDS_FULL_CONTEXT');
    const reported=Object.fromEntries(Object.entries(expected).filter(([,values])=>values.length));
    if(!isDeepStrictEqual(requested.contextAdjudication??{},reported))throw fail('PRIVATE_PDF_REVIEW_EXPLICIT_CONTEXT_ADJUDICATION_REQUIRED');
   }
   const id='private-pdf-review:'+pair.claim.ref.semanticHash.slice(7),audit=eventId=>({eventId,occurredAt:now,actor:{id:actor.principalId,type:actor.type}});
   const authorization=recordAuthorizationDecision({ledger,decision,audit:audit(id+':authorization')});
   const reviewed=new SourceFaithfulReviewService({ledger}).reviewCandidate({
    reviewLogicalId:id,reviewVersion:'1',compilationResultRef:compilation.ref,claimCandidateRef:pair.claim.ref,sourceContextCandidateRef:pair.context.ref,
    disposition:requested.disposition,reasonCodes:requested.reasonCodes,contextAdjudication:requested.contextAdjudication??{},reviewPrincipal:actor,
    authorizationDecisionAuditRef:authorization.ref,claimLogicalId:id+':claim',claimVersion:'1',
    sourceContextLogicalId:id+':context',sourceContextVersion:'1',audit:audit(id+':review')
   });
   const after=authorize(action);
   if(!sameAuthorityRef(after.compilation.ref,compilation.ref)||!sameAuthorityRef(after.original.ref,original.ref))
    throw fail('PRIVATE_PDF_REVIEW_SELECTION_DENIED');
   return {reviewRef:reviewed.review.ref,disposition:reviewed.review.semanticPayload.disposition,claimRef:reviewed.claim?.ref??null,productionAuthority:false};
  }});
  await assertCurrent();
  return Object.freeze(result);
 }
 return Object.freeze({mode:'TEST_ONLY',listCandidates:input=>run(input,false),reviewCandidate:input=>run(input,true)});
}
