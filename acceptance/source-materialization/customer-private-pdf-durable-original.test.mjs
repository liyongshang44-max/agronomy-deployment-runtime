import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {aciarPdfSha256 as expected,createDurableCustomerPdfFixtureV1,makeSowingPreviewPdf} from './customer-private-pdf-durable.fixture.mjs';
const pdfPath=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
for(const real of [false,true]) test(real?'exact ACIAR original uses private PDF durability with separate scoped admission':
 'native TEST_ONLY durable authored PDF preserves exact bytes, separate rights, no scientific authority',{skip:real&&!pdfPath},()=>{
 const original=real?readFileSync(pdfPath):makeSowingPreviewPdf();
 const digest=sourceContentHash(original);
 if(real)assert.equal(digest,expected);
 const fx=createDurableCustomerPdfFixtureV1({original,real});
 const {scope,slotId,operation,uploadSession,readSession,crossTenant,statePath,until}=fx;
 try {
  assert.throws(()=>operation(false,readSession,{slotId}),{code:'PRIVATE_ORIGINAL_NOT_RETAINED'});
  assert.throws(()=>operation(true,readSession,{slotId,bytes:original}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  assert.throws(()=>operation(true,uploadSession,{slotId:'old-structured-slot',bytes:original}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  const otherBytes=Buffer.from(original);otherBytes[otherBytes.length-1]^=1;
  assert.throws(()=>operation(true,uploadSession,{slotId,bytes:otherBytes}),{code:'PRIVATE_ORIGINAL_EXACT_BYTES_MISMATCH'});
  assert.equal(fx.state.counts().objects,0);
  if(real){
   assert.equal(original.length,1223712);
   assert.throws(()=>fx.state.withTransaction({write:true,run:({artifactStore})=>artifactStore.putForScope(scope,original)}),
     /INVALID_SCOPED_EXACT_BYTES_SIZE/);
   assert.throws(()=>fx.state.withTransaction({write:true,run:({artifactStore})=>artifactStore.putPrivatePdfForScope(scope,Buffer.alloc(2*1024*1024+1))}),
     /INVALID_SCOPED_EXACT_BYTES_SIZE/);
   assert.throws(()=>fx.state.withTransaction({write:true,run:({artifactStore})=>artifactStore.putPrivatePdfForScope(scope,Buffer.alloc(200000))}),
     /INVALID_PRIVATE_PDF_BYTES/);
   assert.throws(()=>fx.state.withTransaction({write:true,run:({artifactStore})=>artifactStore.putPrivatePdfForScope(scope,original)}),
     error=>error?.cause?.message==='UNREFERENCED_SCOPED_EXACT_BYTES');
  }
  fx.setIntakeChecks(1);
  assert.throws(()=>operation(true,uploadSession,{slotId,bytes:original}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  assert.equal(fx.state.counts().objects,0);
  fx.setIntakeChecks(Infinity);
  const receipt=operation(true,uploadSession,{slotId,bytes:original});
  assert.equal(receipt.originalHash,digest);
  assert.equal(receipt.byteLength,original.length);
  assert.equal(receipt.mediaType,'application/pdf');
  assert.equal(receipt.scientificUse,'NOT_GRANTED_BY_INTAKE');
  assert.equal(Object.hasOwn(receipt,'bytes'),false);
  assert.equal(statSync(statePath).mode&0o077,0);
  fx.reopen();
  assert.deepEqual(operation(false,readSession,{slotId}),receipt);
  // This storage-layer assertion is not a new customer read port or a raw-byte HTTP response.
  fx.state.withTransaction({write:false,run:({ledger,artifactStore})=>{
   assert.deepEqual(new SourceRegistry({ledger,artifactStore}).readArtifactBytes(receipt.originalRef),original);
  }});
  assert.throws(()=>operation(false,uploadSession,{slotId}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  assert.throws(()=>operation(false,crossTenant,{slotId}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  fx.setReadAdmitted(false);
  assert.throws(()=>operation(false,readSession,{slotId}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  fx.setReadAdmitted(true);fx.setNow(Date.parse(until));
  assert.throws(()=>operation(false,readSession,{slotId}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  assert.deepEqual(fx.state.counts(),{objects:1,records:{Source:1,RightsPolicy:1,RightsGrant:2,SourceArtifact:1}});
 }finally{fx.close();}
});

test('guarded in-process binary port uses the same exact durable ADR intake and current admissions',{skip:!pdfPath},async()=>{
 const original=readFileSync(pdfPath);
 assert.equal(sourceContentHash(original),expected);
 const actor={type:'USER',principalId:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',organizationId:'test-manager-org',tenantId:'test-manager-tenant'};
 const fx=createDurableCustomerPdfFixtureV1({original,real:true,actor,fieldId:'test-manager-field',slotId:'pdf-independent-slot'});
 let outerActive=true,checks=0;
 const assertCurrent=async()=>{checks++;if(!outerActive)throw Error('TEST_CURRENT_MANAGER_GRANT_REVOKED');};
 const request={actor,slotId:fx.slotId,assertCurrent};
 try{
  await assert.rejects(fx.guardedPort.intakeOriginal({...request,slotId:'old-structured-slot',bytes:original}),{code:'PRIVATE_PDF_GUARDED_ADMISSION_DENIED'});
  await assert.rejects(fx.guardedPort.intakeOriginal({...request,actor:{...actor,tenantId:'wrong-tenant'},bytes:original}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  assert.equal(fx.state.counts().objects,0);
  checks=0;
  const receipt=await fx.guardedPort.intakeOriginal({...request,bytes:original});
  assert.equal(checks,2);
  assert.deepEqual(receipt,{originalHash:expected,byteLength:original.length,mediaType:'application/pdf',scientificUse:'NOT_GRANTED_BY_INTAKE'});
  fx.reopen();
  checks=0;
  assert.deepEqual(await fx.guardedPort.readbackOriginal(request),receipt);
  assert.equal(checks,2);
  fx.setReadAdmitted(false);
  await assert.rejects(fx.guardedPort.readbackOriginal(request),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  fx.setReadAdmitted(true);
  outerActive=false;
  await assert.rejects(fx.guardedPort.readbackOriginal(request),/TEST_CURRENT_MANAGER_GRANT_REVOKED/);
  assert.deepEqual(fx.state.counts(),{objects:1,records:{Source:1,RightsPolicy:1,RightsGrant:1,SourceArtifact:1}});
 }finally{fx.close();}
});
