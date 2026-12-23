import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {aciarPdfSha256,createDurableCustomerPdfFixtureV1,makeSowingPreviewPdf} from './customer-private-pdf-durable.fixture.mjs';

const file=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
for(const real of [false,true])test(real?'native ACIAR PDF draft uses K02 with verified page locators and no K03 qualification':
 'authored PDF fixture grants and revokes K02 independently of original retention',{skip:real&&!file},async()=>{
 const original=real?readFileSync(file):makeSowingPreviewPdf();
 const digest=sourceContentHash(original),page=real?22:1;
 if(real)assert.equal(digest,aciarPdfSha256);
 const actor={type:'USER',principalId:'test-same-pdf-actor',organizationId:'test-pdf-review-org',tenantId:'test-pdf-review-tenant'};
 const fx=createDurableCustomerPdfFixtureV1({original,real,sourceCountryHint:'US',targetCountry:'NL',actor});
 const request={actor,slotId:fx.slotId,page,assertCurrent:async()=>{}};
 try{
  await fx.guardedPort.intakeOriginal({actor:fx.uploader,slotId:fx.slotId,bytes:original,assertCurrent:request.assertCurrent});
  await assert.rejects(fx.draftPort.draftClaims(request),{code:'RIGHTS_DENIED'});
  fx.grantPdfExtraction(['READ_FOR_EXTRACTION']);
  await assert.rejects(fx.draftPort.draftClaims(request),{code:'RIGHTS_DENIED'}); // read still cannot extract
  fx.grantPdfExtraction(['EXTRACT_CLAIM']);
  await assert.rejects(fx.draftPort.draftClaims({...request,actor:fx.foreign}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  await assert.rejects(fx.draftPort.draftClaims({...request,clientLocator:{page:1}}),{code:'PRIVATE_PDF_DRAFT_REQUEST_INVALID'});
  await assert.rejects(fx.draftPort.draftClaims({...request,page:80}),{code:'PRIVATE_PDF_DRAFT_LOCAL_EXTRACT_FAILED'});
  let checks=0;
  await assert.rejects(fx.draftPort.draftClaims({...request,assertCurrent:async()=>{if(++checks===2)fx.setReadAdmitted(false);}}),
   {code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  assert.equal(fx.state.counts().objects,1);
  assert.equal(fx.state.counts().records.ClaimCandidate,undefined);
  fx.setReadAdmitted(true);
  const pending=await fx.draftPort.draftClaims(request);
  assert.equal(pending.reviewState,'PENDING_INDEPENDENT_REVIEW');
  assert.equal(pending.targetDisposition,real?'OUTSIDE_SOURCE_COUNTRY_HINT_NOT_APPLIED':'PENDING_INDEPENDENT_REVIEW');
  assert.equal(pending.productionAuthority,false);
  assert.equal(pending.originalHash,digest);
  assert.equal(pending.claimCandidateRefs.length,2);
  fx.reopen();
  assert.deepEqual(await fx.draftPort.draftClaims(request),pending);
  fx.state.withTransaction({write:false,run:({ledger})=>{
   const p=ledger.resolve(pending.compilationRef).semanticPayload;
   assert.equal(p.outputAuthority,'PROPOSAL_ONLY');
   assert.equal(p.runMetadata.documentRegionHint,real?'KH':null);
   assert.equal(p.runMetadata.documentCropHint,real?'MAIZE':null);
   assert.equal(p.runMetadata.documentContextEvidence,real?'RETAINED_PDF_TITLE_PAGE':'NOT_REPORTED');
   assert.equal(p.runMetadata.sourceContextRevision,'RETAINED_PDF_TITLE_SOURCE_CONTEXT_V2');
   for(const ref of p.sourceContextCandidateRefs){
    const families=ledger.resolve(ref).semanticPayload.contextFamilies;
    assert.equal(families.BIOLOGICAL.status,real?'REPORTED':'NOT_REPORTED');
    assert.equal(families.JURISDICTION_ECONOMIC.status,real?'REPORTED':'NOT_REPORTED');
    if(real)for(const family of ['BIOLOGICAL','JURISDICTION_ECONOMIC']){
     const d=families[family].dimensions[0];
     assert.equal(d.supportClass,'EXPLICIT_SOURCE');
     assert.equal(d.sourceLocator.coordinates.page,1);
     assert.equal(d.sourceLocator.coordinates.pageTextHash,p.runMetadata.titlePageTextHash);
     assert.equal(d.sourceLocator.evidenceHash,sourceContentHash(Buffer.from(d.sourceLocator.coordinates.evidenceText)));
    }
   }
   const rows=pending.claimCandidateRefs.map(ref=>ledger.resolve(ref).semanticPayload);
   assert.deepEqual(rows.map(x=>x.structured),[
    {quantity:'SOWING_DEPTH',range:[2,5],unit:'cm'},
    {quantity:'ESTABLISHED_PLANT_DENSITY',range:[53000,66000],unit:'plants/ha'}]);
   for(const row of rows){
    assert.equal(row.authorityClass,'CANDIDATE_PROPOSAL');
    assert.equal(row.sourceArtifactContentHash,digest);
    assert.deepEqual(row.sourceArtifactRef,p.sourceArtifactRef);
    const {coordinates:c,evidenceHash}=row.sourceLocator;
    assert.equal(row.sourceLocator.scheme,'PDF_PAGE_TEXT_V1');
    assert.equal(c.page,page);
    assert.equal(c.pageTextHash,p.runMetadata.pageTextHash);
    assert.equal(c.endExclusive-c.start,row.assertion.length);
    assert.equal(c.evidenceText,row.assertion);
    assert.equal(evidenceHash,sourceContentHash(Buffer.from(row.assertion)));
   }
  }});
  // Revoke extraction rights, not original readback or the existing candidate.
  fx.revokePdfExtraction();
  await assert.rejects(fx.draftPort.draftClaims(request),{code:'RIGHTS_DENIED'});
  const retained=await fx.guardedPort.readbackOriginal({actor,slotId:fx.slotId,assertCurrent:request.assertCurrent});
  assert.equal(retained.originalHash,digest);
  fx.grantPdfExtraction();
  assert.deepEqual(await fx.draftPort.draftClaims(request),pending);
  const counts=fx.state.counts();
  assert.equal(counts.objects,1);
  assert.equal(counts.records.ClaimCandidate,2);
  assert.equal(counts.records.SourceContextCandidate,2);
  assert.equal(counts.records.ScientificCompilationResult,1);
  assert.deepEqual(Object.keys(counts.records).sort(),['ClaimCandidate','RightsGrant','RightsPolicy','RightsRevocation','ScientificCompilationResult',
   'ScientificCompilerDefinition','Source','SourceArtifact','SourceContextCandidate']);
 }finally{fx.close();}
});

for(const [name,titleLines] of [
 ['missing region',['Field Crop Manual: Corn']],
 ['unrecognized region',['Field Crop Manual: Maize','A Guide to Upland Production in Atlantis']],
 ['country substring only',['Field Crop Manual: Corn','A Guide to Upland Production in United States Corn Belt']],
 ['unsupported crop',['Field Crop Manual: Wheat','A Guide to Upland Production in Portugal']]
]) test('authored PDF title leaves '+name+' unreported, not inferred from configuration',async()=>{
 const original=makeSowingPreviewPdf({titleLines});
 const actor={type:'USER',principalId:'test-title-actor',organizationId:'test-title-org',tenantId:'test-title-tenant'};
 const fx=createDurableCustomerPdfFixtureV1({original,actor,sourceCountryHint:'NL',targetCountry:'NL'});
 const request={actor,slotId:fx.slotId,assertCurrent:async()=>{}};
 try{
  await fx.guardedPort.intakeOriginal({...request,bytes:original});
  fx.grantPdfExtraction();
  const pending=await fx.draftPort.draftClaims({...request,page:1});
  assert.equal(pending.targetDisposition,'PENDING_INDEPENDENT_REVIEW');
  fx.state.withTransaction({write:false,run:({ledger})=>{
   const compilation=ledger.resolve(pending.compilationRef).semanticPayload;
   assert.equal(compilation.runMetadata.documentRegionHint,null);
   assert.equal(compilation.runMetadata.documentCropHint,name==='unsupported crop'?null:'MAIZE');
   assert.equal(compilation.claimCandidateRefs.length,2);
   for(const ref of compilation.sourceContextCandidateRefs){
    const context=ledger.resolve(ref).semanticPayload.contextFamilies;
    assert.deepEqual(context.JURISDICTION_ECONOMIC,{status:'NOT_REPORTED',dimensions:[]});
   }
  }});
 }finally{fx.close();}
});
