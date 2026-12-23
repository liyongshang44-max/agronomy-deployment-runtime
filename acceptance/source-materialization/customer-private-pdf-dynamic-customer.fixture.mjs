import {createCustomerPrivatePdfK03ReviewPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-k03-review-port-v1.mjs';
import {publishBuiltinRoleAssignment,publishKnowledgeGovernancePolicy,createPrincipal} from '../../packages/authorization/src/index.mjs';
import {publishRightsGrant} from '../../packages/rights-authority/src/index.mjs';
import {sourceReviewResourceId} from '../../packages/knowledge-registry/src/source-faithful.mjs';
import {sameAuthorityRef} from '../../packages/contracts/src/authority.mjs';
import {createCustomerPrivatePdfDynamicReadbackV1} from '../../deploy/adr-pilot-host/customer-private-pdf-dynamic-readback-v1.mjs';
import {createCustomerPrivatePdfK02DraftPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-k02-draft-port-v1.mjs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {createCustomerPrivatePdfRegistrationPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-registration-port-v1.mjs';
import {aciarPdfSha256,createDurableCustomerPdfFixtureV1} from './customer-private-pdf-durable.fixture.mjs';

// Existing source, license, and independently verified origin for isolation only.
// Never mount this fixture for a real customer.
export function createDynamicPdfCustomerFixtureV1({original,real=false,actor,reviewerActor,fieldId,targetCountry='NL'}){
 if(!(original instanceof Uint8Array))throw Error('TEST_PDF_FIXTURE_ORIGINAL_REQUIRED');
 const sourceEvidenceHash=sourceContentHash(original);
 if(real&&sourceEvidenceHash!==aciarPdfSha256)throw Error('TEST_PDF_FIXTURE_ACIAR_HASH_MISMATCH');
 const fx=createDurableCustomerPdfFixtureV1({original,real,actor,fieldId,targetCountry});
 const refs=fx.state.withTransaction({write:false,run:({ledger})=>{
  const records=ledger.exportSnapshot().records;
  return {sourceRef:records.find(r=>r.ref.kind==='Source').ref,rightsPolicyRef:records.find(r=>r.ref.kind==='RightsPolicy').ref};
 }});
 const reviewer=reviewerActor?createPrincipal(reviewerActor):null;
 if(reviewer&&(reviewer.type!=='USER'||reviewer.principalId===fx.uploader.principalId||reviewer.organizationId!==fx.scope.organizationId||reviewer.tenantId!==fx.scope.tenantId)){fx.close();throw Error('TEST_PDF_REVIEWER_SCOPE_INVALID');}
 const licensingActor={type:'USER',principalId:'test-rights-owner',...fx.scope};
 const sourceSelection='approved-source-document-collection';
 const originMode=real?'TRUSTED_SOURCE_PROVENANCE':'AUTHORIZED_CUSTOMER_OWNER';
 let permitted=true,originCurrent=true,wrongProofScope=false,verifications=0,readAdmitted=true,reviewAdmitted=false,reviewRights=null;
 const registrationAuthority={
  resolveRegistration:({actor,fieldId,sourceSelection:chosen,operation})=>!permitted||chosen!==sourceSelection?null:{
   ...fx.scope,...refs,rightsEvaluator:licensingActor,fieldId,sourceSelection,operation,principalId:actor.principalId,
   status:'ACTIVE',purpose:'CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL',mediaType:'application/pdf',
   hashAtIntake:true,originMode,admissionId:'test-source-family-admission',jurisdiction:'KH',
   validFrom:'2026-08-18T01:00:00.000Z',validUntil:fx.until
  },
  // This test-side verifier represents an independent local publisher/ownership
  // confirmation. The authorization and K01 registration have no configured digest.
  verifySourceOriginal:async({actor,fieldId,sourceSelection,sourceRef,originalHash,bytes,mode})=>{
   verifications++;
   if(sourceContentHash(bytes)!==sourceEvidenceHash)return null;
   return {status:'VERIFIED',mode,sourceRef,sourceSelection,fieldId,originalHash,
    ...fx.scope,...(wrongProofScope?{tenantId:"wrong-proof-tenant"}:{}),principalId:actor.principalId,authorityId:'isolated-independent-origin-reviewer',
    evidenceId:'isolated-local-publisher-or-ownership-evidence',validUntil:fx.until};
  },
  isSourceProofCurrent:({proof,originalHash})=>originCurrent&&proof.originalHash===originalHash
 };
 const makePort=()=>createCustomerPrivatePdfRegistrationPortV1({...registrationAuthority,testOnly:true,state:fx.state,fieldId:fx.fieldId,clock:fx.clock});
 const readAuthority={
   resolveReadAdmission:({actor,operation,fieldId,sourceSelection})=>(readAdmitted&&actor.principalId===fx.reader.principalId||reviewAdmitted&&actor.principalId===reviewer?.principalId)?{
    ...fx.scope,...refs,rightsEvaluator:licensingActor,principalId:actor.principalId,operation,fieldId,sourceSelection,
    status:'ACTIVE',purpose:'CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL',admissionId:'test-independent-dynamic-source-read',
    jurisdiction:'KH',validFrom:'2026-08-18T01:00:00.000Z',validUntil:fx.until
   }:null,
   isSourceProofCurrent:({proof,originalHash,uploader})=>originCurrent&&originalHash===sourceEvidenceHash&&
    uploader.principalId===fx.uploader.principalId&&proof.evidenceId==='isolated-local-publisher-or-ownership-evidence'
 };
 const makeDynamic=(fieldId=fx.fieldId)=>createCustomerPrivatePdfDynamicReadbackV1({...readAuthority,testOnly:true,state:fx.state,fieldId,sourceSelections:[sourceSelection],clock:fx.clock});
  const makeDraft=(country=targetCountry)=>createCustomerPrivatePdfK02DraftPortV1({testOnly:true,state:fx.state,fieldId:fx.fieldId,pdfSlots:[],
   dynamicReadback:makeDynamic(),targetCountry:country,clock:fx.clock});
 const registrationPort=Object.freeze({mode:'TEST_ONLY',
  preflight:input=>makePort().preflight(input),registerOriginal:input=>makePort().registerOriginal(input)});
 const dynamicReadback=Object.freeze({mode:'TEST_ONLY',listOriginals:input=>makeDynamic().listOriginals(input),listOriginalsWithReviewStatus:input=>makeDynamic().listOriginalsWithReviewStatus(input),
  readOriginal:input=>makeDynamic().readOriginal(input),resolveOriginalAdmission:input=>makeDynamic().resolveOriginalAdmission(input)});
 const draftPort=Object.freeze({mode:'TEST_ONLY',draftClaims:input=>makeDraft().draftClaims(input)});
 const resolveReviewSelection=({actor,slotId,fieldId})=>reviewAdmitted&&reviewRights&&actor.principalId===reviewer?.principalId?
   {...fx.scope,...reviewRights,rightsPolicyRef:refs.rightsPolicyRef,rightsEvaluator:licensingActor,principalId:reviewer.principalId,
    jurisdiction:'KH',status:'ACTIVE',validUntil:fx.until,slotId,fieldId}:null;
 const makeReviewer=()=>createCustomerPrivatePdfK03ReviewPortV1({testOnly:true,state:fx.state,fieldId:fx.fieldId,pdfSlots:[],
  dynamicReadback:makeDynamic(),sourceSelections:[sourceSelection],clock:fx.clock,resolveReviewSelection});
 const reviewerPort=Object.freeze({mode:'TEST_ONLY',listOriginals:input=>makeReviewer().listOriginals(input),listCompilations:input=>makeReviewer().listCompilations(input),
  listCandidates:input=>makeReviewer().listCandidates(input),reviewCandidate:input=>makeReviewer().reviewCandidate(input)});
 function grantPdfReview(){
  if(!reviewer)throw Error('TEST_PDF_REVIEWER_REQUIRED');
  const at=new Date(fx.clock()).toISOString();
  const result=fx.state.withTransaction({write:true,run:({ledger})=>{
   const audit=id=>({eventId:id,occurredAt:at,actor:{type:licensingActor.type,id:licensingActor.principalId}});
   const role=reviewRights?ledger.resolve(reviewRights.roleAssignmentRefs[0]):publishBuiltinRoleAssignment({ledger,
    logicalId:'fixture-dynamic-k03-role',version:'1',principal:reviewer,role:'AGRONOMY_REVIEWER',scope:fx.scope,audit:audit('reviewer-role')});
   const policy=reviewRights?ledger.resolve(reviewRights.reviewPolicyRef):publishKnowledgeGovernancePolicy({ledger,
    logicalId:'fixture-dynamic-k03-policy',version:'1',ownership:fx.scope,resourceId:sourceReviewResourceId(refs.sourceRef),
    visibilityPolicy:[{principalId:reviewer.principalId}],qualificationScope:[{use:'*'}],
    deploymentScope:[{organizationId:fx.scope.organizationId}],audit:audit('reviewer-policy')});
   const grant=(subjectRef,kind,purpose,id)=>{
    if(ledger.listVersions('RightsGrant',id).length)return;
    publishRightsGrant({ledger,logicalId:id,version:'1',rightsPolicyRef:refs.rightsPolicyRef,subjectRef,grantorPrincipal:licensingActor,
     grantee:{...fx.scope,principalId:reviewer.principalId},rules:[{operation:kind,purposes:[purpose],jurisdictions:['KH'],obligations:[]}],
     validFrom:at,validUntil:fx.until,audit:audit(id)});
   };
   grant(refs.sourceRef,'RETAIN_FULLTEXT','CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL','fixture-dynamic-reviewer-source-read');
   for(const r of ledger.exportSnapshot().records)if(r.ref.kind==='SourceArtifact'&&sameAuthorityRef(r.semanticPayload.sourceRef,refs.sourceRef)){
    grant(r.ref,'DISPLAY_EXCERPT','CUSTOMER_PRIVATE_PDF_SOURCE_FAITHFUL_REVIEW_TEST_ONLY','fixture-review-excerpt-'+r.ref.semanticHash.slice(7));
   }
   return {roleAssignmentRefs:[role.ref],reviewPolicyRef:policy.ref};
  }});
  reviewRights=result;reviewAdmitted=true;
 }
 return Object.freeze({mode:'TEST_ONLY',fieldId:fx.fieldId,sourceSelection,
  displayName:real?'ACIAR — Cambodia maize manual (TEST_ONLY)':'Authored maize sample (TEST_ONLY)',
  uploader:fx.uploader,reader:fx.reader,reviewer,foreign:fx.foreign,refs,originMode,sourceEvidenceHash,registrationPort,dynamicReadback,draftPort,reviewerPort,
  grantPdfReview,revokePdfReview:()=>{reviewAdmitted=false;},
  grantPdfExtraction:fx.grantPdfExtraction,revokePdfExtraction:fx.revokePdfExtraction,
  grantRead:()=>{readAdmitted=true;},revokeRead:()=>{readAdmitted=false;},
  grantSourceProof:()=>{originCurrent=true;},revokeSourceProof:()=>{originCurrent=false;},
  setRegistrationAdmitted:value=>{permitted=value;},setWrongProofScope:value=>{wrongProofScope=value;},
  get verificationCount(){return verifications;},get state(){return fx.state;},reopen:fx.reopen,close:fx.close,
  // Negative test-only access to a different field to prove binding.
  makeDynamic,makeDraft,statePath:fx.statePath,clock:fx.clock,until:fx.until,
  runtimeAuthority:Object.freeze({...registrationAuthority,...readAuthority,
    isSourceProofCurrent:input=>input.uploader?readAuthority.isSourceProofCurrent(input):registrationAuthority.isSourceProofCurrent(input),
    resolveOriginalAdmission:fx.resolveOriginalAdmission,resolveReviewSelection}),
 });
}

export {aciarPdfSha256,makeSowingPreviewPdf} from './customer-private-pdf-durable.fixture.mjs';
