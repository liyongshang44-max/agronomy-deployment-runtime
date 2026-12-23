import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {publishRightsGrant} from '../../packages/rights-authority/src/index.mjs';
import {createCustomerPrivatePdfK02DraftPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-k02-draft-port-v1.mjs';
import {aciarPdfSha256,createDurableCustomerPdfFixtureV1} from './customer-private-pdf-durable.fixture.mjs';

const file=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
test('native ACIAR PDF draft uses K02 with verified page locators and no K03 qualification',{skip:!file},async()=>{
 const original=readFileSync(file);
 assert.equal(sourceContentHash(original),aciarPdfSha256);
 const fx=createDurableCustomerPdfFixtureV1({original,real:true});
 const owner={...fx.scope,principalId:'test-rights-owner',type:'USER'};
 const request={actor:fx.reader,slotId:fx.slotId,page:22,assertCurrent:async()=>{}};
 const makePort=()=>createCustomerPrivatePdfK02DraftPortV1({testOnly:true,state:fx.state,fieldId:fx.fieldId,pdfSlots:[fx.slotId],
  resolveOriginalAdmission:fx.resolveOriginalAdmission,clock:fx.clock,sourceCountryHint:'KH',targetCountry:'NL'});
 try{
  await fx.guardedPort.intakeOriginal({actor:fx.uploader,slotId:fx.slotId,bytes:original,assertCurrent:request.assertCurrent});
  await assert.rejects(makePort().draftClaims(request),{code:'RIGHTS_DENIED'});
  const publishExtractionGrant=(operations,id)=>fx.state.withTransaction({write:true,run:({ledger})=>{
   const rows=ledger.exportSnapshot().records;
   const sourceRef=rows.find(r=>r.ref.kind==='Source').ref;
   const rightsPolicyRef=rows.find(r=>r.ref.kind==='RightsPolicy').ref;
   publishRightsGrant({ledger,logicalId:id,version:'1',rightsPolicyRef,subjectRef:sourceRef,grantorPrincipal:owner,
    grantee:{...fx.scope,principalId:fx.reader.principalId},
    rules:operations.map(operation=>({operation,purposes:['CUSTOMER_PRIVATE_PDF_PAGE_EXTRACTION_TEST_ONLY'],jurisdictions:['KH'],obligations:[]})),
    validFrom:'2026-08-18T01:00:00.000Z',validUntil:fx.until,
    audit:{eventId:id,occurredAt:new Date(fx.clock()).toISOString(),actor:{type:owner.type,id:owner.principalId}}});
  }});
  publishExtractionGrant(['READ_FOR_EXTRACTION'],'test-pdf-read-for-extraction');
  await assert.rejects(makePort().draftClaims(request),{code:'RIGHTS_DENIED'}); // read still cannot extract
  publishExtractionGrant(['EXTRACT_CLAIM'],'test-pdf-extract-claims');
  await assert.rejects(makePort().draftClaims({...request,actor:fx.foreign}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  await assert.rejects(makePort().draftClaims({...request,clientLocator:{page:1}}),{code:'PRIVATE_PDF_DRAFT_REQUEST_INVALID'});
  await assert.rejects(makePort().draftClaims({...request,page:80}),{code:'PRIVATE_PDF_DRAFT_LOCAL_EXTRACT_FAILED'});
  let checks=0;
  await assert.rejects(makePort().draftClaims({...request,assertCurrent:async()=>{if(++checks===2)fx.setReadAdmitted(false);}}),
   {code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
  assert.equal(fx.state.counts().objects,1);
  assert.equal(fx.state.counts().records.ClaimCandidate,undefined);
  fx.setReadAdmitted(true);
  const pending=await makePort().draftClaims(request);
  assert.equal(pending.reviewState,'PENDING_INDEPENDENT_REVIEW');
  assert.equal(pending.targetDisposition,'OUTSIDE_SOURCE_COUNTRY_HINT_NOT_APPLIED');
  assert.equal(pending.productionAuthority,false);
  assert.equal(pending.originalHash,aciarPdfSha256);
  assert.equal(pending.claimCandidateRefs.length,2);
  fx.reopen();
  assert.deepEqual(await makePort().draftClaims(request),pending);
  fx.state.withTransaction({write:false,run:({ledger})=>{
   const p=ledger.resolve(pending.compilationRef).semanticPayload;
   assert.equal(p.outputAuthority,'PROPOSAL_ONLY');
   const rows=pending.claimCandidateRefs.map(ref=>ledger.resolve(ref).semanticPayload);
   assert.deepEqual(rows.map(x=>x.structured),[
    {quantity:'SOWING_DEPTH',range:[2,5],unit:'cm'},
    {quantity:'ESTABLISHED_PLANT_DENSITY',range:[53000,66000],unit:'plants/ha'}]);
   for(const row of rows){
    assert.equal(row.authorityClass,'CANDIDATE_PROPOSAL');
    assert.equal(row.sourceArtifactContentHash,aciarPdfSha256);
    assert.deepEqual(row.sourceArtifactRef,p.sourceArtifactRef);
    const {coordinates:c,evidenceHash}=row.sourceLocator;
    assert.equal(row.sourceLocator.scheme,'PDF_PAGE_TEXT_V1');
    assert.equal(c.page,22);
    assert.equal(c.pageTextHash,p.runMetadata.pageTextHash);
    assert.equal(c.endExclusive-c.start,row.assertion.length);
    assert.equal(c.evidenceText,row.assertion);
    assert.equal(evidenceHash,sourceContentHash(Buffer.from(row.assertion)));
   }
  }});
  const counts=fx.state.counts();
  assert.equal(counts.objects,1);
  assert.equal(counts.records.ClaimCandidate,2);
  assert.equal(counts.records.SourceContextCandidate,2);
  assert.equal(counts.records.ScientificCompilationResult,1);
  assert.deepEqual(Object.keys(counts.records).sort(),['ClaimCandidate','RightsGrant','RightsPolicy','ScientificCompilationResult',
   'ScientificCompilerDefinition','Source','SourceArtifact','SourceContextCandidate']);
 }finally{fx.close();}
});
