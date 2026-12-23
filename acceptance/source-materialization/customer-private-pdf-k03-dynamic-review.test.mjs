import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {listenIsolatedCustomerSourceHostV1} from '../../deploy/adr-pilot-host/customer-source-isolation.mjs';
import {createDynamicPdfCustomerFixtureV1,makeSowingPreviewPdf} from './customer-private-pdf-dynamic-customer.fixture.mjs';

const file=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
for(const real of [false,true])test(real?'real dynamic ACIAR original: independent review lists and selects exact historic compilation':
 'authored dynamic original: isolated reviewer rejection is persisted without a fixed slot',{skip:real&&!file},async()=>{
 const original=real?readFileSync(file):makeSowingPreviewPdf();
 const manager={type:'USER',principalId:'test-dynamic-manager',organizationId:'test-dynamic-org',tenantId:'test-dynamic-tenant'};
 const reviewer={...manager,principalId:'test-dynamic-reviewer'};
 const fx=createDynamicPdfCustomerFixtureV1({original,real,actor:manager,reviewerActor:reviewer});
 const assertCurrent=async()=>{};
 const register=()=>fx.registrationPort.registerOriginal({actor:manager,sourceSelection:fx.sourceSelection,
  assertCurrent,readBytes:async()=>original});
 const principalKey=p=>JSON.stringify({principalId:p.principalId,type:p.type,organizationId:p.organizationId,tenantId:p.tenantId,programIds:[]});
 const tokenOperationPolicies=new Map([[principalKey(reviewer),['workbench','listOriginals','listCompilations','listCandidates','reviewCandidate'].map(x=>'customerSourcePdfReviewer:'+x)]]);
 let host;
 try{
  const receipt=await register();
  const request={actor:reviewer,slotId:receipt.slotId,assertCurrent};
  const extraction={...request,actor:manager,page:real?22:1};
  fx.grantPdfExtraction();
  const prior=await fx.draftPort.draftClaims(extraction);
  const next=await fx.makeDraft('KH').draftClaims(extraction);
  assert.notDeepEqual(prior.compilationRef,next.compilationRef);
  await assert.rejects(fx.reviewerPort.listCompilations(request),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  fx.grantPdfReview(); // isolated existing-Scope F03 roles + source/read and exact original excerpt grants
  host=await listenIsolatedCustomerSourceHostV1({enabled:true,tokenBindings:new Map([['manager-token',manager],['reviewer-token',reviewer]]),
   tokenOperationPolicies,reviewerPort:fx.reviewerPort,reviewerWorkbench:({nonce})=>`<!doctype html><title>Reviewer-only PDF workbench</title><script nonce="${nonce}">document.title="reviewer-ready"</script>`,
   withTransaction:args=>fx.state.withTransaction(args),
   resolveOriginalAdmission:()=>null,resolveFieldSelection:()=>null,clock:fx.clock});
  const post=async(action,body,key='reviewer-token')=>{
   const response=await fetch('http://127.0.0.1:'+host.address().port+'/test-only/customer-sources/private-pdf/reviewer/'+action,{
    method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:typeof body==='string'?body:JSON.stringify(body)});
   return {status:response.status,item:await response.json()};
  };
  assert.equal((await post('compilations','{','manager-token')).status,404); // route role checked before JSON parse
  assert.equal((await post('compilations','{','unknown-token')).status,401);
  assert.equal((await post('compilations',{slotId:receipt.slotId,actor:manager})).status,400);
  const workbench=async(token,suffix='')=>fetch('http://127.0.0.1:'+host.address().port+
   '/test-only/customer-sources/private-pdf/reviewer/workbench'+suffix,{headers:{authorization:'Bearer '+token}});
  assert.equal((await workbench('manager-token')).status,404);
  assert.equal((await workbench('reviewer-token','?token=forbidden')).status,400);
  const panel=await workbench('reviewer-token');
  assert.equal(panel.status,200);
  const nonce=/nonce-([a-f0-9]{32})/.exec(panel.headers.get('content-security-policy'))?.[1];
  assert.ok(nonce);
  assert.match(await panel.text(),new RegExp('nonce="'+nonce+'"'));
  assert.equal(panel.headers.get('cache-control'),'no-store');
  assert.equal((await post('originals',{} ,'manager-token')).status,404);

  await assert.rejects(fx.reviewerPort.listCompilations({...request,actor:manager}),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  await assert.rejects(fx.reviewerPort.listCompilations({...request,slotId:'private-pdf-'+'0'.repeat(64)}),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  await assert.rejects(fx.reviewerPort.listCandidates(request),{code:'PRIVATE_PDF_REVIEW_REQUEST_INVALID'});
  const catalog=await fx.reviewerPort.listCompilations(request);
  assert.deepEqual(await post('compilations',{slotId:receipt.slotId}),{status:200,item:catalog});
  assert.deepEqual(await post('originals',{}),{status:200,item:[catalog]});
  assert.deepEqual(new Set(catalog.versions.map(row=>row.compilationRef.semanticHash)),new Set([prior.compilationRef.semanticHash,next.compilationRef.semanticHash]));
  assert.ok(catalog.versions.every(row=>row.pendingCount===2&&row.reviewedCount===0));
  assert.equal(catalog.originalHash,receipt.originalHash);
  const chosen={...request,compilationRef:prior.compilationRef};
  const list=await fx.reviewerPort.listCandidates(chosen);
  assert.deepEqual(await post('candidates',{slotId:receipt.slotId,compilationRef:prior.compilationRef}),{status:200,item:list});
  assert.equal(list.candidates[0].page,real?22:1);
  assert.match(list.candidates[0].evidenceText,/depth of 2 to 5\s*cm/i);
  const decision={...chosen,claimCandidateRef:list.candidates[0].claimCandidateRef,disposition:real?'ACCEPT_SOURCE_FAITHFUL':'REJECT_SOURCE_FAITHFUL',
   reasonCodes:real?[]:['MATERIAL_SOURCE_CONTEXT_OMITTED']};
  if(real){
   assert.equal(list.targetDisposition,'OUTSIDE_SOURCE_COUNTRY_HINT_NOT_APPLIED');
   assert.deepEqual(list.candidates[0].sourceContextEvidence.map(x=>[x.value,x.page]),[['MAIZE',1],['KH',1]]);
   await assert.rejects(fx.reviewerPort.reviewCandidate(decision),{code:'PRIVATE_PDF_REVIEW_EXPLICIT_CONTEXT_ADJUDICATION_REQUIRED'});
   decision.contextAdjudication={BIOLOGICAL:[{semanticId:'crop.code',valueType:'CATEGORY'}],
    JURISDICTION_ECONOMIC:[{semanticId:'document.region.country',valueType:'CATEGORY'}]};
  }
  await assert.rejects(fx.reviewerPort.reviewCandidate({...decision,compilationRef:next.compilationRef}),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  const {actor:_actor,assertCurrent:_current,...reviewBody}=decision;
  const submitted=await post('decision',reviewBody);
  assert.equal(submitted.status,201,JSON.stringify(submitted));
  const saved=submitted.item;
  assert.equal(saved.disposition,decision.disposition);
  assert.equal(saved.productionAuthority,false);
  fx.reopen();
  const reopened=await fx.reviewerPort.listCandidates(chosen);
  assert.deepEqual(reopened.candidates[0].reviewRef,saved.reviewRef);
  assert.equal(reopened.candidates[0].evidenceHash,list.candidates[0].evidenceHash);
  assert.ok((await fx.reviewerPort.listCandidates({...request,compilationRef:next.compilationRef})).candidates.every(c=>c.reviewRef===null));
  assert.deepEqual((await fx.reviewerPort.listCompilations(request)).versions.map(v=>v.pendingCount).sort(),[1,2]);
  fx.revokeSourceProof();
  await assert.rejects(fx.reviewerPort.listCandidates(chosen),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  fx.grantSourceProof();
  fx.revokePdfReview();
  assert.deepEqual(await post('originals',{}),{status:200,item:[]});
  assert.equal((await workbench('reviewer-token')).status,403);
  assert.equal((await post('candidates',{slotId:receipt.slotId,compilationRef:prior.compilationRef})).status,403);
  await assert.rejects(fx.reviewerPort.listCandidates(chosen),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  assert.equal(fx.state.counts().records.QualifiedKnowledge,undefined);
 }finally{if(host)await new Promise((resolve,reject)=>host.close(error=>error?reject(error):resolve()));fx.close();}
});
