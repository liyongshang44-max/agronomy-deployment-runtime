import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {openCustomerPrivatePdfRuntimeV1 as open} from '../../deploy/adr-pilot-host/customer-private-pdf-runtime-v1.mjs';
import {createDynamicPdfCustomerFixtureV1,makeSowingPreviewPdf} from './customer-private-pdf-dynamic-customer.fixture.mjs';

const aciar=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
for(const real of [false,true])test(real?'Exact real PDF native single-writer host lifecycle':'Authored exact PDF native single-writer host lifecycle',{skip:real&&!aciar},async()=>{
 const original=real?readFileSync(aciar):makeSowingPreviewPdf();
 const actor={type:'USER',principalId:'manager',tenantId:'tenant',organizationId:'org'},reviewer={...actor,principalId:'reviewer'};
 const fx=createDynamicPdfCustomerFixtureV1({original,real,actor,reviewerActor:reviewer});
 let current=true,run;
 const assertCurrent=async()=>{};
 const route={mode:'TEST_ONLY',fieldId:fx.fieldId,approvalRef:'isolation-route',validUntil:fx.until,pdfSlots:[],sourceSelections:[fx.sourceSelection]};
 const session={};
 const authority={...fx.runtimeAuthority,assertRouteAdmission:binding=>current&&binding.approvalRef===route.approvalRef,
  authenticateCustomer:key=>key===session?actor:null,resolveSowingSelection:()=>null,resolvePhosphorusSelection:()=>null};
 const config={testOnly:true,clock:fx.clock,statePath:fx.statePath,route,authority};
 const input={actor,sourceSelection:fx.sourceSelection,assertCurrent,readBytes:async()=>original};
 try{
  assert.throws(()=>open({...config,testOnly:false}),{code:'CUSTOMER_PDF_RUNTIME_TRUSTED_AUTHORITIES_REQUIRED'});
  for(const name of Object.keys(authority))assert.throws(()=>open({...config,authority:{...authority,[name]:undefined}}),{code:'CUSTOMER_PDF_RUNTIME_TRUSTED_AUTHORITIES_REQUIRED'});
  assert.throws(()=>open({...config,route:null}),{code:'CUSTOMER_PDF_RUNTIME_ROUTE_REQUIRED'});
  assert.throws(()=>open({...config,route:{...route,approvalRef:'someone-else'}}),{code:'CUSTOMER_PDF_RUNTIME_ROUTE_NOT_CURRENT'});
  assert.throws(()=>open({...config,route:{...route,validUntil:new Date(fx.clock()).toISOString()}}),{code:'CUSTOMER_PDF_RUNTIME_ROUTE_NOT_CURRENT'});
  assert.throws(()=>open(config),/CUSTOMER_SOURCE_STATE_ALREADY_OPEN/);
  fx.state.close();
  const malformedPath=join(dirname(fx.statePath),'corrupt.json');
  writeFileSync(malformedPath,'broken',{mode:0o600});
  const nonPrivateDir=join(dirname(fx.statePath),'non-private');
  mkdirSync(nonPrivateDir,{mode:0o755});chmodSync(nonPrivateDir,0o755);
  assert.throws(()=>open({...config,statePath:join(nonPrivateDir,'state.json')}),/CUSTOMER_SOURCE_PRIVATE_DIRECTORY_REQUIRED/);
  assert.throws(()=>open({...config,statePath:join(dirname(fx.statePath),'missing.json')}));
  assert.throws(()=>open({...config,statePath:malformedPath}),/CUSTOMER_SOURCE_STATE_INTEGRITY_REJECTED/);
  assert.equal(readFileSync(malformedPath,'utf8'),'broken');
  run=open(config);
  assert.throws(()=>open(config),/CUSTOMER_SOURCE_STATE_ALREADY_OPEN/);
  await assert.rejects(run.registrationPort.registerOriginal({...input,sourceSelection:'not-authorized'}),{code:'CUSTOMER_PDF_RUNTIME_REQUEST_DENIED'});
  const receipt=await run.registrationPort.registerOriginal(input);
  const probe={actor,assertCurrent,slotId:receipt.slotId};
  assert.equal((await run.dynamicReadback.readOriginal(probe)).originalHash,receipt.originalHash);
  const extraction={...probe,page:real?22:1},review={...probe,actor:reviewer};
  await assert.rejects(run.draftPort.draftClaims(extraction));
  run.close();run.close();
  await assert.rejects(run.dynamicReadback.readOriginal(probe),{code:'CUSTOMER_PDF_RUNTIME_ROUTE_NOT_CURRENT'});
  fx.reopen();fx.grantPdfExtraction();fx.state.close();
  run=open(config);
  const candidate=await run.draftPort.draftClaims(extraction);
  await assert.rejects(run.reviewerPort.listCompilations(review),{code:'PRIVATE_PDF_REVIEW_SELECTION_DENIED'});
  run.close();
  fx.reopen();fx.grantPdfReview();fx.state.close();
  run=open(config);
  const selection={...review,compilationRef:candidate.compilationRef};
  const pending=await run.reviewerPort.listCandidates(selection);
  assert.equal(pending.candidates.length,2);
  const saved=await run.reviewerPort.reviewCandidate({...selection,claimCandidateRef:pending.candidates[0].claimCandidateRef,
   disposition:'REJECT_SOURCE_FAITHFUL',reasonCodes:['MATERIAL_SOURCE_CONTEXT_OMITTED']});
  assert.equal(saved.productionAuthority,false);
  const sameField={tenant_id:actor.tenantId,project_id:'project',group_id:'group',field_id:fx.fieldId};
  assert.throws(()=>run.projectSowing(session,{scope:sameField,season_id:'season'}),/PDF_SOWING_.*SELECTION_DENIED/);
  assert.throws(()=>run.projectPhosphorus(session,{scope:sameField,season_id:'season',program_fact_id:'plan'}),/PDF_P_LABEL_.*SELECTION_DENIED/);
  const unopened=()=>run.projectSowing(session,{scope:{...sameField,field_id:'other-field'},season_id:'season'});
  assert.throws(unopened,{code:'CUSTOMER_PDF_RUNTIME_REQUEST_DENIED'});
  run.close();
  run=open(config);
  assert.deepEqual((await run.reviewerPort.listCandidates(selection)).candidates[0].reviewRef,saved.reviewRef);
  fx.revokeSourceProof();
  await assert.rejects(run.dynamicReadback.readOriginal(probe));
  await assert.rejects(run.reviewerPort.listCandidates(selection));
  current=false;
  await assert.rejects(run.reviewerPort.listOriginals({actor:reviewer,assertCurrent}),{code:'CUSTOMER_PDF_RUNTIME_ROUTE_NOT_CURRENT'});
 }finally{run?.close();fx.close();}
});

test('cold-restored private checkpoint retains exact native K04 proofs without restoring revoked authority',async()=>{
 const {createReviewedPdfSowingProjectionFixtureV2:fixture,scope}=await import('./reviewed-pdf-sowing-field-projection-v2.fixture.mjs');
 const {REVIEWED_PDF_PHOSPHORUS_LABEL_USE_V1:use}=await import('../../deploy/adr-pilot-host/reviewed-pdf-phosphorus-label-projection-v1.mjs');
 const product_label='TEST_ONLY independent mineral P',label_version='label-rev-3',program_fact_id='test-exact-plan';
 for(const phosphorus of [false,true]){
  const e=await fixture(undefined,phosphorus?{assertionOverrides:{phosphorus:'Mineral single phosphorus fertilizer label: '+product_label+
   '; label version: '+label_version+'; market: NL; N: 0%; P2O5: 20%; K2O: 0%'},uses:{phosphorus:use},rightsPurpose:use,automatic:true}:{automatic:true});
  const {fx,saved,manager}=e;
  let rt;
  try{
   const fields=await e.publishAutomaticTestChains();
   const selected=phosphorus?{...saved,usage:use,program_fact_id,qualifiedKnowledgeRef:fields.phosphorus.qualifiedKnowledgeRef,
    selected_product:{product_label,label_version,product_fact_id:'verified-declaration'}}:{...saved,fields};
   const session={};
   const authority={...fx.runtimeAuthority,assertRouteAdmission:()=>true,authenticateCustomer:key=>key===session?manager:null,
    resolveSowingSelection:()=>phosphorus?null:selected,resolvePhosphorusSelection:()=>phosphorus?selected:null};
   e.grantRights();fx.state.close();
   const config={testOnly:true,statePath:fx.statePath,clock:fx.clock,authority,
    route:{mode:'TEST_ONLY',fieldId:scope.field_id,approvalRef:'isolated-k04-proof',validUntil:fx.until,pdfSlots:[],sourceSelections:[fx.sourceSelection]}};
   rt=open(config);
   const req={scope,season_id:saved.season_id};
   const project=()=>phosphorus?rt.projectPhosphorus(session,{...req,program_fact_id}):rt.projectSowing(session,req);
   const result=project();
   if(phosphorus){
    assert.equal(result.science_use,'LABEL_IDENTITY_ONLY_NOT_APPLICATION_AUTHORITY');
    assert.equal(result.p_fertilizer.p2o5_mass_pct,20);
   }else{
    assert.deepEqual(result.reviewed_reference.density,{basis:'SOWN_SEEDS_PER_HA',range:[80000,84000]});
    assert.deepEqual(result.reviewed_reference.depth_cm,[3,5]);
   }
   // Cold copy after releasing the sole writer; no new grant or bootstrap.
   const original=await rt.dynamicReadback.readOriginal({actor:manager,slotId:e.slotId,assertCurrent:async()=>{}});
   rt.close();
   const snapshot=readFileSync(fx.statePath),restoreDir=join(dirname(fx.statePath),'cold-private-restore');
   mkdirSync(restoreDir,{mode:0o700});
   const restored=join(restoreDir,'state.json');
   writeFileSync(restored,snapshot,{flag:'wx',mode:0o600});
   rt=open({...config,statePath:restored});
   assert.deepEqual(project(),result);
   const recovered=await rt.dynamicReadback.readOriginal({actor:manager,slotId:e.slotId,assertCurrent:async()=>{}});
   assert.equal(recovered.originalHash,original.originalHash);
   assert.deepEqual(readFileSync(restored),snapshot);
   assert.deepEqual(readFileSync(fx.statePath),snapshot);
   fx.revokeSourceProof();
   assert.throws(project,/DYNAMIC_ORIGIN_NOT_CURRENT/);
   await assert.rejects(rt.dynamicReadback.readOriginal({actor:manager,slotId:e.slotId,assertCurrent:async()=>{}}));
   assert.deepEqual(readFileSync(restored),snapshot);
  }finally{rt?.close();fx.close();}
 }
});

// Native local kernel custody: a second process may not overwrite the same
// checkpoint, and a killed process must not leave a stale lock blocking recovery.
test('durable private checkpoint admits one OS process, releases after crash, and retains exact bytes',async()=>{
 const {spawn,spawnSync}=await import('node:child_process');const {once}=await import('node:events');
 const {openDurableCustomerSourceStateV1:durable}=await import('../../deploy/adr-pilot-host/customer-source-durable-state.mjs');
 const original=makeSowingPreviewPdf(),actor={type:'USER',principalId:'manager',tenantId:'tenant',organizationId:'org'},reviewer={...actor,principalId:'reviewer'};
 const fx=createDynamicPdfCustomerFixtureV1({original,actor,reviewerActor:reviewer});
 const url=new URL('../../deploy/adr-pilot-host/customer-source-durable-state.mjs',import.meta.url).href;
 const script=`import {openDurableCustomerSourceStateV1 as open} from ${JSON.stringify(url)};try{const state=open({statePath:process.argv[1]});console.log('OPENED');if(process.argv[2]==='hold')setInterval(()=>{},1000);else state.close();}catch(e){console.log(e.message);process.exitCode=2;}`;
 let child,restored;
 try{
  const bytes=readFileSync(fx.statePath),counts=fx.state.counts();
  const denied=spawnSync(process.execPath,['--input-type=module','-e',script,fx.statePath],{encoding:'utf8',timeout:10000});
  assert.equal(denied.status,2);assert.match(denied.stdout,/CUSTOMER_SOURCE_STATE_ALREADY_OPEN/);
  assert.deepEqual(readFileSync(fx.statePath),bytes);
  fx.state.close();
  child=spawn(process.execPath,['--input-type=module','-e',script,fx.statePath,'hold'],{stdio:['ignore','pipe','pipe']});
  await new Promise((ok,fail)=>{
   const timer=setTimeout(()=>fail(Error('CHILD_LOCK_READY_TIMEOUT')),10000);
   let out='';child.stdout.on('data',x=>{out+=String(x);if(out.includes('OPENED')){clearTimeout(timer);ok();}});
   child.once('error',e=>{clearTimeout(timer);fail(e);});child.once('exit',()=>{clearTimeout(timer);if(!out.includes('OPENED'))fail(Error('CHILD_LOCK_DID_NOT_OPEN'));});
  });
  assert.throws(()=>durable({statePath:fx.statePath}),/CUSTOMER_SOURCE_STATE_ALREADY_OPEN/);
  const exited=once(child,'exit');child.kill('SIGKILL');await exited;child=undefined;
  restored=durable({statePath:fx.statePath});assert.deepEqual(restored.counts(),counts);assert.deepEqual(readFileSync(fx.statePath),bytes);
 }finally{if(child){const exited=once(child,'exit');if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await exited;}}restored?.close();fx.close();}
});
