import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createReviewedPdfPhosphorusLabelProjectionV1,REVIEWED_PDF_PHOSPHORUS_LABEL_USE_V1 as use}
 from '../../deploy/adr-pilot-host/reviewed-pdf-phosphorus-label-projection-v1.mjs';
import {createReviewedPdfSowingProjectionFixtureV2,scope} from './reviewed-pdf-sowing-field-projection-v2.fixture.mjs';

const label='TEST_ONLY independent mineral P',version='label-rev-3';
const assertion=(n=0)=>'Mineral single phosphorus fertilizer label: '+label+'; label version: '+version+'; market: NL; N: '+n+'%; P2O5: 20%; K2O: 0%';
const programFactId='test-exact-program-fact';
async function labelFixture(n=0,options={}){
 const e=await createReviewedPdfSowingProjectionFixtureV2(undefined,{assertionOverrides:{phosphorus:assertion(n)},uses:{phosphorus:use},rightsPurpose:use,...options});
 const published=options.automatic?await e.publishAutomaticTestChains():e.publishTestChains();
 const {fx,saved,manager}=e;
 const args={scope,season_id:saved.season_id,program_fact_id:programFactId};
 const selection={...saved,usage:use,program_fact_id:programFactId,qualifiedKnowledgeRef:published.phosphorus.qualifiedKnowledgeRef,
  selected_product:{product_label:label,label_version:version,product_fact_id:'test-manager-selected-product'}};
 const clock=()=>Date.parse('2026-08-18T02:00:00.000Z');
 const run=(overrides={},request=args,actor=manager)=>fx.state.withTransaction({write:false,run:({ledger,artifactStore})=>
  createReviewedPdfPhosphorusLabelProjectionV1({testOnly:true,ledger,artifactStore,clock,authenticateCustomer:()=>actor,
   dynamicReadback:fx.dynamicReadback,resolveFieldSelection:()=>({...selection,...overrides})}).project({},request)});
 return {e,run,selection,args};
}

test('authored, reviewed single-P PDF label becomes only the scoped existing nutrient-label input',async()=>{
 const {e,run,selection,args}=await labelFixture();
 try{
  assert.throws(()=>run(),{code:'RIGHTS_DENIED'});
  e.grantRights();
  const result=run();
  assert.equal(result.science_use,'LABEL_IDENTITY_ONLY_NOT_APPLICATION_AUTHORITY');
  assert.deepEqual(Object.keys(result.p_fertilizer).sort(),['content_sha256','fact_id','issued_at','k2o_mass_pct','n_mass_pct','p2o5_mass_pct',
   'product_label','scope','season_id']);
  assert.deepEqual([result.p_fertilizer.product_label,result.p_fertilizer.p2o5_mass_pct,result.p_fertilizer.n_mass_pct,result.p_fertilizer.k2o_mass_pct],[label,20,0,0]);
  assert.equal(result.pin.ref,result.p_fertilizer.fact_id);
  assert.equal(result.program_fact_id,programFactId);
  e.fx.reopen();assert.deepEqual(run(),result);e.fx.revokeSourceProof();assert.throws(()=>run(),{code:'PDF_P_LABEL_DYNAMIC_ORIGIN_NOT_CURRENT'});e.fx.grantSourceProof();e.fx.revokeRead();assert.throws(()=>run(),{code:'PDF_P_LABEL_DYNAMIC_ORIGIN_NOT_CURRENT'});e.fx.grantRead();assert.deepEqual(run(),result);
  assert.throws(()=>run({selected_product:{...selection.selected_product,label_version:'OTHER'}}),{code:'PDF_P_LABEL_PRODUCT_MISMATCH'});
  assert.throws(()=>run({}, {...args,program_fact_id:'another-plan-version'}),{code:'PDF_P_LABEL_SELECTION_DENIED'});
  assert.throws(()=>run({},args,{...e.manager,tenantId:'unauthorized-tenant'}),{code:'PDF_P_LABEL_SELECTION_DENIED'});
  assert.notEqual(run({selected_product:{...selection.selected_product,product_fact_id:'new-declaration'}}).p_fertilizer.fact_id,result.p_fertilizer.fact_id);
 }finally{e.fx.close();}
});

test('automatic retained PDF extraction and independent native review/qualification supply the exact P label',async()=>{
 const {e,run}=await labelFixture(0,{automatic:true});
 try{
  assert.throws(()=>run(),{code:'RIGHTS_DENIED'});
  e.grantRights();
  const p=run();
  assert.equal(p.p_fertilizer.product_label,label);assert.equal(p.label_version,version);assert.equal(p.p_fertilizer.p2o5_mass_pct,20);
  assert.equal(p.science_use,'LABEL_IDENTITY_ONLY_NOT_APPLICATION_AUTHORITY');
  const counts=e.fx.state.counts().records;
  assert.equal(counts.ClaimCandidate,1);assert.equal(counts.SourceFaithfulReviewDecision,1);assert.equal(counts.QualifiedKnowledge,1);
  e.fx.reopen();assert.deepEqual(run(),p);
  e.fx.revokeSourceProof();assert.throws(()=>run(),{code:'PDF_P_LABEL_DYNAMIC_ORIGIN_NOT_CURRENT'});
 }finally{e.fx.close();}
});

test('automatic extraction does not draft compound, ambiguous, wrong-market, or out-of-range labels',async()=>{
 for(const lines of [[assertion(5)],[assertion(),assertion()],[assertion().replace('market: NL','market: KH')],[assertion().replace('P2O5: 20%','P2O5: 120%')]]){
  const {makeSowingPreviewPdf}=await import('./customer-private-pdf-dynamic-customer.fixture.mjs');
  const bytes=makeSowingPreviewPdf({width:1200,titleLines:lines,includeDefaultClaims:false});
  const e=await createReviewedPdfSowingProjectionFixtureV2(bytes);
  try{
   e.fx.grantPdfExtraction();
   const draft=await e.fx.draftPort.draftClaims({actor:e.manager,slotId:e.slotId,page:1,assertCurrent:async()=>{}});
   assert.equal(draft.reviewState,'NO_SUPPORTED_TEXT_MATCH_REVIEW_REQUIRED');
   assert.equal(draft.compilationRef,null);
   assert.equal(e.fx.state.counts().records.ClaimCandidate,undefined);
  }finally{e.fx.close();}
 }
});

test('PDF compound N+P is not a single-P product; wrong retained PDF coordinates also fail closed',async()=>{
 for(const [n,options,code] of [[5,{},'PDF_P_LABEL_UNSUPPORTED_DECLARATION'],[0,{wrongLocation:true},'PDF_P_LABEL_ORIGINAL_UNVERIFIED']]){
  const {e,run}=await labelFixture(n,options);
  try{e.grantRights();assert.throws(()=>run(),{code});}finally{e.fx.close();}
 }
});

// The ordinary ADR suite is standalone. Joint validation may point to the
// exact unchanged GEOX 324ec1f7 evaluator; no table/formula is duplicated here.
const pkPath=process.env.GEOX_TEST_NATIVE_PDF_PK_EVALUATOR;
test('unchanged P/K evaluator reads the label only after independent soil/method/scope/ledger prerequisites',{skip:!pkPath},async()=>{
 const {evaluateNlMaizePKReferenceV1:evaluate,cbgvTable36Pin}=await import(pathToFileURL(pkPath));
 const {e,run,args}=await labelFixture(0,{automatic:true});
 try{
  e.grantRights();
  const {p_fertilizer}=run();
  const when=p_fertilizer.issued_at;
  const stable=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
  const facts={scope,season_id:args.season_id,issued_at:when};
  const fact=(kind,x)=>({...facts,...x,fact_id:'isolated-'+kind,content_sha256:'1'.repeat(64)});
  const program={source:'manager/field-program/v1',fact_id:programFactId,occurred_at:when,payload:{
   ...scope,season_id:args.season_id,program_id:'isolated-plan',status:'DRAFT',crop_code:'CORN',
   targets:{yield_kg_per_ha:12000,yield_target_basis:{product_type:'GRAIN_MAIZE',moisture_pct:15}}}};
  const body={scope,season_id:args.season_id,program_id:'isolated-plan',program_fact_id:programFactId,decision_cutoff:when,
   product_type:'GRAIN_MAIZE',semantics:'MANAGER_DECLARED_INPUT_TRACE_ONLY',test_only:true,action_authority:false};
  const evidence={...body,input_sha256:createHash('sha256').update(stable(body)).digest('hex')};
  const site=fact('site',{region:'NL',reference_applicability:'NL_MAIZE_PK_METHOD_CONFIRMED',source_rights_status:'ADVICE_REUSE_ALLOWED_WITH_ATTRIBUTION'});
  const soil=fact('independent-lab',{representative:true,depth_top_cm:0,depth_bottom_cm:10,sampled_at:when,
   p_al:{method:'P_AL',unit:'mg_P2O5/100g_dry_soil',value:30},p_cacl2:{method:'P_CACL2',unit:'mg_P/kg_dry_soil',value:4}});
  const inputs=fact('independent-input-ledger',{complete:true,broadcast_p2o5_kg_ha:0,row_p2o5_kg_ha:0,total_row_n_kg_ha:0,committed_k2o_kg_ha:0});
  const common={test_only:true,program,evidence,site,soil,inputs};
  const before=evaluate(common,cbgvTable36Pin),after=evaluate({...common,p_fertilizer},cbgvTable36Pin);
  assert.ok(before.phosphorus.candidate?.p2o5_kg_ha>0);
  assert.equal(before.phosphorus.candidate.product_rate_kg_ha,null);
  assert.equal(after.phosphorus.candidate.product_label,label);
  assert.equal(after.phosphorus.candidate.p2o5_kg_ha,before.phosphorus.candidate.p2o5_kg_ha);
  assert.equal(after.phosphorus.candidate.product_rate_kg_ha,after.phosphorus.candidate.p2o5_kg_ha/0.2);
  assert.equal(after.action_authority,false);
  assert.equal(after.potassium.grain_recommended_dose_kg_k2o_ha,null);
  assert.equal(evaluate({...common,p_fertilizer,soil:null},cbgvTable36Pin).phosphorus.candidate,null);
  assert.equal(evaluate({...common,p_fertilizer,inputs:null},cbgvTable36Pin).phosphorus.candidate,null);
  assert.equal(evaluate({...common,p_fertilizer,site:{...site,region:'KH'}},cbgvTable36Pin).status,'NOT_EVALUATED');
 }finally{e.fx.close();}
});
