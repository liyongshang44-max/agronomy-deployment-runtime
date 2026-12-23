import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {aciarPdfSha256,makeSowingPreviewPdf} from './customer-private-pdf-durable.fixture.mjs';

import {createDynamicPdfCustomerFixtureV1} from './customer-private-pdf-dynamic-customer.fixture.mjs';

const file=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
for(const real of [false,true])test(real?'ACIAR approved source original gets computed stable slot without configured file digest':
 'authored PDF registration with independently approved source and origin verification',{skip:real&&!file},async()=>{
 const original=real?readFileSync(file):makeSowingPreviewPdf();
 const sourceEvidenceHash=sourceContentHash(original);
 if(real)assert.equal(sourceEvidenceHash,aciarPdfSha256);
 const fx=createDynamicPdfCustomerFixtureV1({original,real});
 const {registrationPort,dynamicReadback,draftPort,sourceSelection,refs,originMode}=fx;
 let reads=0;
 const assertCurrent=async()=>{};
 const base={actor:fx.uploader,sourceSelection,assertCurrent};
 const readBytes=async()=>{reads++;return original;};
 try{
  const status=await registrationPort.preflight(base);
  assert.equal(status.scientificUse,'NOT_GRANTED_BY_INTAKE');
  assert.equal(reads,0);
  await assert.rejects(registrationPort.registerOriginal({...base,sourceSelection:'arbitrary-source-name',readBytes}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  await assert.rejects(registrationPort.registerOriginal({...base,actor:fx.foreign,readBytes}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  await assert.rejects(registrationPort.registerOriginal({...base,actor:fx.reader,readBytes}),{code:'RIGHTS_DENIED'});
  assert.equal(reads,0);
  const wrong=Buffer.from(original);wrong[wrong.length-1]^=1;
  await assert.rejects(registrationPort.registerOriginal({...base,readBytes:async()=>wrong}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  const verifiedBefore=fx.verificationCount;
  await assert.rejects(registrationPort.registerOriginal({...base,readBytes:async()=>{fx.setRegistrationAdmitted(false);return original;}}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  assert.equal(fx.verificationCount,verifiedBefore);
  fx.setRegistrationAdmitted(true);
  fx.setWrongProofScope(true);
  await assert.rejects(registrationPort.registerOriginal({...base,readBytes}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  fx.setWrongProofScope(false);
  fx.revokeSourceProof();
  await assert.rejects(registrationPort.registerOriginal({...base,readBytes}),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
  fx.grantSourceProof();
  assert.equal(fx.state.counts().objects,0);
  const registered=await registrationPort.registerOriginal({...base,readBytes});
  assert.match(registered.slotId,/^private-pdf-[0-9a-f]{64}$/);
  assert.equal(registered.originalHash,sourceEvidenceHash);
  assert.equal(registered.scientificUse,'NOT_GRANTED_BY_INTAKE');
  assert.equal(Object.hasOwn(registered,'bytes'),false);
  assert.deepEqual(registered.sourceRef,refs.sourceRef);
  fx.reopen();
  assert.deepEqual(await registrationPort.registerOriginal({...base,readBytes}),registered);
  fx.state.withTransaction({write:false,run:({ledger,artifactStore})=>{
   const registry=new SourceRegistry({ledger,artifactStore});
   assert.deepEqual(registry.readArtifactBytes(registered.originalRef),original);
   assert.equal(registry.resolveArtifact(registered.originalRef).semanticPayload.materializationIdentity,registered.slotId);
   const proof=ledger.auditFor(registered.originalRef)[0].details.registrationOriginProof;
   assert.equal(proof.mode,originMode);
   assert.equal(proof.evidenceId,'isolated-local-publisher-or-ownership-evidence');
  }});
  const reader={actor:fx.reader,sourceSelection,assertCurrent};
  const list=await dynamicReadback.listOriginals(reader);
  assert.deepEqual(list,[{slotId:registered.slotId,originalHash:sourceEvidenceHash,byteLength:original.length,
   mediaType:'application/pdf',scientificUse:'NOT_GRANTED_BY_INTAKE'}]);
  const lookup={actor:fx.reader,slotId:registered.slotId,assertCurrent};
  assert.deepEqual(await dynamicReadback.readOriginal(lookup),list[0]);
  assert.deepEqual(await fx.makeDynamic('other-field').listOriginals(reader),[]);
  await assert.rejects(fx.makeDynamic('other-field').readOriginal(lookup),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  await assert.rejects(dynamicReadback.listOriginals({...reader,actor:fx.uploader}),{code:'PRIVATE_PDF_DYNAMIC_READ_DENIED'});
  const extraction={actor:fx.reader,slotId:registered.slotId,page:real?22:1,assertCurrent};
  await assert.rejects(draftPort.draftClaims(extraction),{code:'RIGHTS_DENIED'});
  fx.grantPdfExtraction();
  await assert.rejects(draftPort.draftClaims({...extraction,slotId:'private-pdf-'+'0'.repeat(64)}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  const candidates=await draftPort.draftClaims(extraction);
  assert.equal(candidates.claimCandidateRefs.length,2);
  assert.equal(candidates.originalHash,sourceEvidenceHash);
  fx.reopen();
  assert.deepEqual(await dynamicReadback.listOriginals(reader),list);
  assert.deepEqual(await dynamicReadback.readOriginal(lookup),list[0]);
  assert.deepEqual(await draftPort.draftClaims(extraction),candidates);
  fx.revokeRead();
  await assert.rejects(dynamicReadback.listOriginals(reader),{code:'PRIVATE_PDF_DYNAMIC_READ_DENIED'});
  await assert.rejects(dynamicReadback.readOriginal(lookup),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  await assert.rejects(draftPort.draftClaims(extraction),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  fx.grantRead();fx.revokeSourceProof();
  assert.deepEqual(await dynamicReadback.listOriginals(reader),[]);
  await assert.rejects(draftPort.draftClaims(extraction),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  assert.equal(fx.state.counts().objects,1);
  assert.equal(fx.state.counts().records.QualifiedKnowledge,undefined);
  assert.equal(fx.state.counts().records.SourceArtifact,1);
  assert.ok(fx.verificationCount>=5);
 }finally{fx.close();}
});

test('browser-shaped dynamic fixture admits a single manager only through separate existing authorities',async()=>{
 const original=makeSowingPreviewPdf();
 const actor={type:'USER',principalId:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',organizationId:'test-manager-org',tenantId:'test-manager-tenant'};
 const fx=createDynamicPdfCustomerFixtureV1({original,actor,fieldId:'test-manager-field',targetCountry:'NL'});
 const assertCurrent=async()=>{};
 const source={actor,sourceSelection:fx.sourceSelection,assertCurrent};
 try{
  assert.equal((await fx.registrationPort.preflight(source)).scientificUse,'NOT_GRANTED_BY_INTAKE');
  const receipt=await fx.registrationPort.registerOriginal({...source,readBytes:async()=>original});
  const call={actor,slotId:receipt.slotId,assertCurrent};
  const draft={...call,page:1};
  assert.deepEqual(await fx.dynamicReadback.listOriginals(source),[await fx.dynamicReadback.readOriginal(call)]);
  await assert.rejects(fx.draftPort.draftClaims(draft),{code:'RIGHTS_DENIED'});
  fx.grantPdfExtraction();
  const candidate=await fx.draftPort.draftClaims(draft);
  fx.reopen();
  assert.deepEqual(await fx.draftPort.draftClaims(draft),candidate);
  fx.revokePdfExtraction();
  await assert.rejects(fx.draftPort.draftClaims(draft),{code:'RIGHTS_DENIED'});
  assert.equal((await fx.dynamicReadback.readOriginal(call)).originalHash,receipt.originalHash);
  fx.revokeRead();
  await assert.rejects(fx.dynamicReadback.readOriginal(call),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  fx.grantRead();
  fx.revokeSourceProof();
  assert.deepEqual(await fx.dynamicReadback.listOriginals(source),[]);
  fx.grantSourceProof();
  assert.equal((await fx.dynamicReadback.readOriginal(call)).originalHash,receipt.originalHash);
 }finally{fx.close();}
});
