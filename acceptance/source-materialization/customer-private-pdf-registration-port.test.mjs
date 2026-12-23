import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCustomerPrivatePdfDynamicReadbackV1} from '../../deploy/adr-pilot-host/customer-private-pdf-dynamic-readback-v1.mjs';
import {createCustomerPrivatePdfK02DraftPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-k02-draft-port-v1.mjs';
import {SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {createCustomerPrivatePdfRegistrationPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-registration-port-v1.mjs';
import {aciarPdfSha256,createDurableCustomerPdfFixtureV1,makeSowingPreviewPdf} from './customer-private-pdf-durable.fixture.mjs';

const file=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
for(const real of [false,true])test(real?'ACIAR approved source original gets computed stable slot without configured file digest':
 'authored PDF registration with independently approved source and origin verification',{skip:real&&!file},async()=>{
 const original=real?readFileSync(file):makeSowingPreviewPdf();
 const sourceEvidenceHash=sourceContentHash(original);
 if(real)assert.equal(sourceEvidenceHash,aciarPdfSha256);
 const fx=createDurableCustomerPdfFixtureV1({original,real});
 const refs=fx.state.withTransaction({write:false,run:({ledger})=>{
  const records=ledger.exportSnapshot().records;
  return {sourceRef:records.find(r=>r.ref.kind==='Source').ref,rightsPolicyRef:records.find(r=>r.ref.kind==='RightsPolicy').ref};
 }});
 const licensingActor={type:'USER',principalId:'test-rights-owner',...fx.scope};
 const sourceSelection='approved-source-document-collection';
 const originMode=real?'TRUSTED_SOURCE_PROVENANCE':'AUTHORIZED_CUSTOMER_OWNER';
 let permitted=true,originCurrent=true,wrongProofScope=false,reads=0,verifications=0,readAdmitted=true;
 const assertCurrent=async()=>{};
 const base={actor:fx.uploader,sourceSelection,assertCurrent};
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
 const readBytes=async()=>{reads++;return original;};
 try{
  const status=await makePort().preflight(base);
  assert.equal(status.scientificUse,'NOT_GRANTED_BY_INTAKE');
  assert.equal(reads,0);
  await assert.rejects(makePort().registerOriginal({...base,sourceSelection:'arbitrary-source-name',readBytes}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  await assert.rejects(makePort().registerOriginal({...base,actor:fx.foreign,readBytes}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  await assert.rejects(makePort().registerOriginal({...base,actor:fx.reader,readBytes}),{code:'RIGHTS_DENIED'});
  assert.equal(reads,0);
  const wrong=Buffer.from(original);wrong[wrong.length-1]^=1;
  await assert.rejects(makePort().registerOriginal({...base,readBytes:async()=>wrong}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  const verifiedBefore=verifications;
  await assert.rejects(makePort().registerOriginal({...base,readBytes:async()=>{permitted=false;return original;}}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  assert.equal(verifications,verifiedBefore);
  permitted=true;
  wrongProofScope=true;
  await assert.rejects(makePort().registerOriginal({...base,readBytes}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  wrongProofScope=false;
  originCurrent=false;
  await assert.rejects(makePort().registerOriginal({...base,readBytes}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  originCurrent=true;
  assert.equal(fx.state.counts().objects,0);
  const registered=await makePort().registerOriginal({...base,readBytes});
  assert.match(registered.slotId,/^private-pdf-[0-9a-f]{64}$/);
  assert.equal(registered.originalHash,sourceEvidenceHash);
  assert.equal(registered.scientificUse,'NOT_GRANTED_BY_INTAKE');
  assert.equal(Object.hasOwn(registered,'bytes'),false);
  assert.deepEqual(registered.sourceRef,refs.sourceRef);
  fx.reopen();
  assert.deepEqual(await makePort().registerOriginal({...base,readBytes}),registered);
  fx.state.withTransaction({write:false,run:({ledger,artifactStore})=>{
   const registry=new SourceRegistry({ledger,artifactStore});
   assert.deepEqual(registry.readArtifactBytes(registered.originalRef),original);
   assert.equal(registry.resolveArtifact(registered.originalRef).semanticPayload.materializationIdentity,registered.slotId);
   const proof=ledger.auditFor(registered.originalRef)[0].details.registrationOriginProof;
   assert.equal(proof.mode,originMode);
   assert.equal(proof.evidenceId,'isolated-local-publisher-or-ownership-evidence');
  }});
  const reader={actor:fx.reader,sourceSelection,assertCurrent};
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
   dynamicReadback:makeDynamic(),targetCountry:'NL',clock:fx.clock});
  const list=await makeDynamic().listOriginals(reader);
  assert.deepEqual(list,[{slotId:registered.slotId,originalHash:sourceEvidenceHash,byteLength:original.length,
   mediaType:'application/pdf',scientificUse:'NOT_GRANTED_BY_INTAKE'}]);
  const lookup={actor:fx.reader,slotId:registered.slotId,assertCurrent};
  assert.deepEqual(await makeDynamic().readOriginal(lookup),list[0]);
  assert.deepEqual(await makeDynamic('other-field').listOriginals(reader),[]);
  await assert.rejects(makeDynamic('other-field').readOriginal(lookup),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  await assert.rejects(makeDynamic().listOriginals({...reader,actor:fx.uploader}),{code:'PRIVATE_PDF_DYNAMIC_READ_DENIED'});
  const extraction={actor:fx.reader,slotId:registered.slotId,page:real?22:1,assertCurrent};
  await assert.rejects(makeDraft().draftClaims(extraction),{code:'RIGHTS_DENIED'});
  fx.grantPdfExtraction();
  await assert.rejects(makeDraft().draftClaims({...extraction,slotId:'private-pdf-'+'0'.repeat(64)}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  const candidates=await makeDraft().draftClaims(extraction);
  assert.equal(candidates.claimCandidateRefs.length,2);
  assert.equal(candidates.originalHash,sourceEvidenceHash);
  fx.reopen();
  assert.deepEqual(await makeDynamic().listOriginals(reader),list);
  assert.deepEqual(await makeDynamic().readOriginal(lookup),list[0]);
  assert.deepEqual(await makeDraft().draftClaims(extraction),candidates);
  readAdmitted=false;
  await assert.rejects(makeDynamic().listOriginals(reader),{code:'PRIVATE_PDF_DYNAMIC_READ_DENIED'});
  await assert.rejects(makeDynamic().readOriginal(lookup),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  await assert.rejects(makeDraft().draftClaims(extraction),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  readAdmitted=true;originCurrent=false;
  assert.deepEqual(await makeDynamic().listOriginals(reader),[]);
  await assert.rejects(makeDraft().draftClaims(extraction),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  assert.equal(fx.state.counts().objects,1);
  assert.equal(fx.state.counts().records.QualifiedKnowledge,undefined);
  assert.equal(fx.state.counts().records.SourceArtifact,1);
  assert.ok(verifications>=5);
 }finally{fx.close();}
});
