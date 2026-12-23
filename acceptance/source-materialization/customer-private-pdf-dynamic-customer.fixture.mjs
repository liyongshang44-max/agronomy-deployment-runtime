import {createCustomerPrivatePdfDynamicReadbackV1} from '../../deploy/adr-pilot-host/customer-private-pdf-dynamic-readback-v1.mjs';
import {createCustomerPrivatePdfK02DraftPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-k02-draft-port-v1.mjs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {createCustomerPrivatePdfRegistrationPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-registration-port-v1.mjs';
import {aciarPdfSha256,createDurableCustomerPdfFixtureV1} from './customer-private-pdf-durable.fixture.mjs';

// Existing source, license, and independently verified origin for isolation only.
// Never mount this fixture for a real customer.
export function createDynamicPdfCustomerFixtureV1({original,real=false,actor,fieldId,targetCountry='NL'}){
 if(!(original instanceof Uint8Array))throw Error('TEST_PDF_FIXTURE_ORIGINAL_REQUIRED');
 const sourceEvidenceHash=sourceContentHash(original);
 if(real&&sourceEvidenceHash!==aciarPdfSha256)throw Error('TEST_PDF_FIXTURE_ACIAR_HASH_MISMATCH');
 const fx=createDurableCustomerPdfFixtureV1({original,real,actor,fieldId,targetCountry});
 const refs=fx.state.withTransaction({write:false,run:({ledger})=>{
  const records=ledger.exportSnapshot().records;
  return {sourceRef:records.find(r=>r.ref.kind==='Source').ref,rightsPolicyRef:records.find(r=>r.ref.kind==='RightsPolicy').ref};
 }});
 const licensingActor={type:'USER',principalId:'test-rights-owner',...fx.scope};
 const sourceSelection='approved-source-document-collection';
 const originMode=real?'TRUSTED_SOURCE_PROVENANCE':'AUTHORIZED_CUSTOMER_OWNER';
 let permitted=true,originCurrent=true,wrongProofScope=false,verifications=0,readAdmitted=true;
 const makePort=()=>createCustomerPrivatePdfRegistrationPortV1({
  testOnly:true,state:fx.state,fieldId:fx.fieldId,clock:fx.clock,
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
 });
  const makeDynamic=(fieldId=fx.fieldId)=>createCustomerPrivatePdfDynamicReadbackV1({
   testOnly:true,state:fx.state,fieldId,sourceSelections:[sourceSelection],clock:fx.clock,
   resolveReadAdmission:({actor,operation,fieldId,sourceSelection})=>readAdmitted&&actor.principalId===fx.reader.principalId?{
    ...fx.scope,...refs,rightsEvaluator:licensingActor,principalId:actor.principalId,operation,fieldId,sourceSelection,
    status:'ACTIVE',purpose:'CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL',admissionId:'test-independent-dynamic-source-read',
    jurisdiction:'KH',validFrom:'2026-08-18T01:00:00.000Z',validUntil:fx.until
   }:null,
   isSourceProofCurrent:({proof,originalHash,uploader})=>originCurrent&&originalHash===sourceEvidenceHash&&
    uploader.principalId===fx.uploader.principalId&&proof.evidenceId==='isolated-local-publisher-or-ownership-evidence'
  });
  const makeDraft=()=>createCustomerPrivatePdfK02DraftPortV1({testOnly:true,state:fx.state,fieldId:fx.fieldId,pdfSlots:[],
   dynamicReadback:makeDynamic(),targetCountry,clock:fx.clock});
 const registrationPort=Object.freeze({mode:'TEST_ONLY',
  preflight:input=>makePort().preflight(input),registerOriginal:input=>makePort().registerOriginal(input)});
 const dynamicReadback=Object.freeze({mode:'TEST_ONLY',listOriginals:input=>makeDynamic().listOriginals(input),
  readOriginal:input=>makeDynamic().readOriginal(input),resolveOriginalAdmission:input=>makeDynamic().resolveOriginalAdmission(input)});
 const draftPort=Object.freeze({mode:'TEST_ONLY',draftClaims:input=>makeDraft().draftClaims(input)});
 return Object.freeze({mode:'TEST_ONLY',fieldId:fx.fieldId,sourceSelection,
  displayName:real?'ACIAR — Cambodia maize manual (TEST_ONLY)':'Authored maize sample (TEST_ONLY)',
  uploader:fx.uploader,reader:fx.reader,foreign:fx.foreign,refs,originMode,sourceEvidenceHash,registrationPort,dynamicReadback,draftPort,
  grantPdfExtraction:fx.grantPdfExtraction,revokePdfExtraction:fx.revokePdfExtraction,
  grantRead:()=>{readAdmitted=true;},revokeRead:()=>{readAdmitted=false;},
  grantSourceProof:()=>{originCurrent=true;},revokeSourceProof:()=>{originCurrent=false;},
  setRegistrationAdmitted:value=>{permitted=value;},setWrongProofScope:value=>{wrongProofScope=value;},
  get verificationCount(){return verifications;},get state(){return fx.state;},reopen:fx.reopen,close:fx.close,
  // Negative test-only access to a different field to prove binding.
  makeDynamic
 });
}

export {aciarPdfSha256,makeSowingPreviewPdf} from './customer-private-pdf-durable.fixture.mjs';
