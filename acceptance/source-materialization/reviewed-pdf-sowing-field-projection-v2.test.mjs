import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createReviewedPdfSowingProjectionFixtureV2 as fixture,original,values} from './reviewed-pdf-sowing-field-projection-v2.fixture.mjs';

test('strict authored PDF explicitly states sown seeds and yields TEST_ONLY V1-compatible range/depth proofs',async()=>{
 const e=await fixture(original);
 try{
  const fields=e.publishTestChains(),patch={fields};
  assert.throws(()=>e.project(patch),{code:'RIGHTS_DENIED'});
  e.grantRights();
  const p=e.project(patch);
  assert.equal(p.reviewed_reference.schema,'GEOX_REVIEWED_CUSTOMER_SOWING_V1');
  assert.match(p.reviewed_reference.review_ref,/^adr-k03-pdf-pair:[a-f0-9]{64}$/);
  assert.equal(p.reviewed_reference.source_locator,'pdf-page:1:1');
  assert.deepEqual(p.reviewed_reference.density,{basis:'SOWN_SEEDS_PER_HA',range:[80000,84000]});
  assert.deepEqual(p.reviewed_reference.depth_cm,[3,5]);
  assert.equal(p.common.schema,'GEOX_REVIEWED_PDF_SOWING_CHAIN_V2');
  assert.notDeepEqual(p.common.fields.density.claimRef,p.common.fields.depth_cm.claimRef);
  e.fx.reopen();assert.deepEqual(e.project(patch),p);
  e.fx.revokeSourceProof();assert.throws(()=>e.project(patch),{code:'PDF_SOWING_DYNAMIC_ORIGIN_NOT_CURRENT'});e.fx.grantSourceProof();
  e.fx.revokeRead();assert.throws(()=>e.project(patch),{code:'PDF_SOWING_DYNAMIC_ORIGIN_NOT_CURRENT'});e.fx.grantRead();assert.deepEqual(e.project(patch),p);
  assert.notEqual(e.project({...patch,season_version_ref:'revised-season'}).reviewed_reference.fact_id,p.reviewed_reference.fact_id);
  for(const override of [{saved:{...values,variety_name:'WRONG'}},{saved:{...values,soil_texture:'LIGHT_SAND_LOESS'}},{saved:{...values,season_end_date:'2041-10-02'}}])
   assert.throws(()=>e.project({...patch,...override}),{code:'PDF_SOWING_FIELD_CONTEXT_MISMATCH'});
  assert.throws(()=>e.project({fields:{density:fields.density}}),{code:'PDF_SOWING_FIELD_SELECTION_DENIED'});
  assert.throws(()=>e.project({fields:{density:fields.depth_cm,depth_cm:fields.density}})); // no cross-use K04
  assert.throws(()=>e.project({...patch,jurisdiction:'KH'}),{code:'PDF_SOWING_FIELD_SELECTION_DENIED'});
  assert.throws(()=>e.project({...patch,field_version_ref:null}),{code:'PDF_SOWING_FIELD_SELECTION_DENIED'});
  assert.throws(()=>e.project({...patch,sowing_method:'OTHER'}),{code:'PDF_SOWING_FIELD_SELECTION_DENIED'});
 }finally{e.fx.close();}
});
test('reviewed established plants stay established plants, never relabelled as sown seeds',async()=>{
 const e=await fixture(undefined,{densityKind:'ESTABLISHED_PLANTS_PER_HA'});
 try{
  const fields=e.publishTestChains();e.grantRights();
  const p=e.project({fields});
  assert.deepEqual(p.reviewed_reference.density,{basis:'ESTABLISHED_PLANTS_PER_HA',range:[80000,84000]});
  assert.notEqual(p.reviewed_reference.density.basis,'SOWN_SEEDS_PER_HA');
 }finally{e.fx.close();}
});
for(const flag of ['omitContext','wrongLocation'])test('PDF projection fails closed for '+flag,async()=>{
 const e=await fixture(original,{[flag]:true});
 try{
  const fields=e.publishTestChains();
  e.grantRights();
  assert.throws(()=>e.project({fields}),{code:flag==='omitContext'?'PDF_SOWING_CONTEXT_INCOMPLETE':'PDF_SOWING_LOCATOR_UNVERIFIED'});
 }finally{e.fx.close();}
});
const aciar=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
test('actual ACIAR PDF retained as source never inherits any NL fixture sowing authority',{skip:!aciar},async()=>{
 const valid=await fixture(original), real=await fixture(readFileSync(aciar),{real:true});
 try{
  const unrelated=valid.publishTestChains();
  real.grantRights();
  assert.throws(()=>real.project({fields:unrelated})); // K04 refs are absent from the real native ledger
  assert.equal(real.fx.state.counts().records.QualifiedKnowledge,undefined);
 }finally{valid.fx.close();real.fx.close();}
});

test('authored explicit source PDF passes actual dynamic K02, independent K03, separate test K04 and exact projection; not hand-materialized',async()=>{
 const e=await fixture(undefined,{automatic:true});try{const fields=await e.publishAutomaticTestChains();e.grantRights();const p=e.project({fields});assert.deepEqual(p.reviewed_reference.density,{basis:'SOWN_SEEDS_PER_HA',range:[80000,84000]});assert.deepEqual(p.reviewed_reference.depth_cm,[3,5]);assert.equal(e.fx.state.counts().records.ClaimCandidate,2);assert.equal(e.fx.state.counts().records.SourceFaithfulReviewDecision,2);e.fx.reopen();assert.deepEqual(e.project({fields}),p);console.log('PASS EXPLICIT_AUTHORED_PDF_DYNAMIC_K02_K03_K04_TO_EXACT_SOWING_REFERENCE_TEST_ONLY');}finally{e.fx.close();}
});
