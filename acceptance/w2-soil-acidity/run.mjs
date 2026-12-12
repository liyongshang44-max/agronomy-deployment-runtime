import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {evaluatePreseasonSoilAcidityV1 as evaluate} from '../../adapters/geox/src/preseason-soil-acidity-v1.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const stable=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
const scope={tenant_id:'fixture-tenant',project_id:'fixture-project',group_id:'fixture-group',field_id:'fixture-de-corn'};
const target={test_only:true,evidence_mode:'ISOLATED_FIXTURE',region:'US-DE',soil_class:'MINERAL',crop_code:'CORN',product_type:'GRAIN_MAIZE',scope};
function input(value,revision=1,overrides={}){
  const row={row_number:2,sample_id:'fixture-sample',sampled_on:'2026-12-01',latitude_deg:39,longitude_deg:-75.5,depth_top_cm:0,depth_bottom_cm:20,analyte:'ph_water',value,unit:'pH',method:'water_1_1',epistemic_class:'ASSERTION',provenance_class:'USER',scientific_qualification:'NOT_ESTABLISHED',laboratory_identity_verified:false,...overrides};
  const keys=['sample_id','sampled_on','latitude_deg','longitude_deg','depth_top_cm','depth_bottom_cm','analyte','value','unit','method'];
  const original_bytes=Buffer.from(keys.join(',')+'\n'+keys.map(k=>row[k]??'').join(',')+'\n');
  const candidates=[row],metadata={document_id:'fixture-ph-report',revision,original_sha256:sha(original_bytes),candidate_sha256:sha(stable(candidates)),boundary_sha256:sha('fixture-boundary'),upload_fact_id:'fixture-upload-'+revision,confirmation_fact_id:'fixture-confirm-'+revision,authority_ceiling:'MANAGER_CONFIRMED_REPORT_ASSERTION_ONLY'};
  return {target,report_scope:scope,expected_report:{...metadata},report:{metadata,original_bytes,candidates}};
}
const low=evaluate(input(5.2)),high=evaluate(input(6.2,2));
assert.equal(low.status,'REFERENCE_EVALUATED');assert.equal(low.assessments[0].diagnosis,'LOW_PH_RISK');assert.equal(low.candidate_work.length,1);
assert.equal(high.status,'REFERENCE_EVALUATED');assert.equal(high.assessments[0].low_ph_risk,false);assert.equal(high.candidate_work.length,0);
assert.equal(evaluate(input(5.5)).assessments[0].diagnosis,'AT_CRITICAL_PH');assert.equal(evaluate(input(5.8)).candidate_work.length,1);assert.equal(evaluate(input(6)).candidate_work.length,0);
assert.equal(evaluate(input(5.2,1,{method:null})).reason_code,'PH_METHOD_MISSING');
assert.equal(evaluate(input(5.2,1,{method:'CaCl2'})).reason_code,'PH_METHOD_OR_UNIT_MISMATCH');
assert.equal(evaluate(input(5.2,1,{depth_bottom_cm:30})).reason_code,'PH_SAMPLE_SUPPORT_NOT_APPLICABLE');
assert.equal(evaluate(input(5.2,1,{analyte:'organic_matter'})).reason_code,'WATER_PH_MISSING');
assert.equal(evaluate({...input(5.2),target:{...target,region:'NL'}}).reason_code,'REFERENCE_SCOPE_NOT_APPLICABLE');
assert.equal(evaluate({...input(5.2),target:{...target,test_only:false}}).reason_code,'TEST_ONLY_FIXTURE_REQUIRED');
assert.equal(evaluate({...input(5.2),report_scope:{...scope,field_id:'other'}}).reason_code,'REPORT_SCOPE_MISMATCH');
const mismatch=input(5.2);mismatch.expected_report.revision=2;assert.equal(evaluate(mismatch).reason_code,'REPORT_IDENTITY_MISMATCH');
const tampered=input(5.2);tampered.report.candidates[0].value=6.2;assert.equal(evaluate(tampered).reason_code,'REPORT_INTEGRITY_MISMATCH');
assert.equal(low.lime_rate,null);assert.equal(high.yield_prediction,null);assert.equal(low.action_authority,false);assert.notEqual(low.result_sha256,high.result_sha256);
assert.deepEqual(evaluate(input(5.2)),low);
console.log(JSON.stringify({fixture_only:true,pg_report_readback:false,node:process.version,assertions:'PASS',results:[low,high]},null,2));

// Optional replay of the actual Asset PG fixture stdout, without new PG writes.
// Provenance of the log must be verified by the caller against its workflow/job.
if(process.argv[2]==='--asset-log'){
  assert.ok(process.argv[3],'Asset PG log path required');
  const marker='ASSET_W2_EXACT_P2_REPORT_TEST_ONLY ';
  const pair=readFileSync(process.argv[3],'utf8').split(/\r?\n/).filter(l=>l.includes(marker)).map(l=>JSON.parse(l.slice(l.indexOf(marker)+marker.length).trim())).sort((a,b)=>a.revision-b.revision);
  assert.equal(pair.length,2);const [a,b]=pair;
  assert.deepEqual(a.scope,b.scope);assert.equal(a.scope.field_id,'asset-w2-independent-fixture');
  assert.equal(a.document_id,'asset-w2-corn-ph-correction');assert.equal(b.document_id,a.document_id);
  assert.equal(a.revision,1);assert.equal(b.revision,2);assert.equal(b.previous_original_sha256,a.original_sha256);
  assert.equal(a.boundary_sha256,b.boundary_sha256);assert.notEqual(a.confirmation_fact_id,b.confirmation_fact_id);
  assert.ok(pair.every(x=>x.source_label?.startsWith('TEST_ONLY')&&x.candidates.length===1));
  assert.equal(a.candidates[0].value,5.2);assert.equal(b.candidates[0].value,6.2);
  assert.deepEqual({...a.candidates[0],value:6.2},b.candidates[0]);
  assert.equal(a.candidates[0].sample_id,'asset-w2-s1');
  const results=pair.map(x=>{
    const original_bytes=Buffer.from(x.original_base64,'base64');assert.equal(original_bytes.toString('base64'),x.original_base64);
    const metadata=Object.fromEntries(['document_id','revision','original_sha256','candidate_sha256','boundary_sha256','upload_fact_id','confirmation_fact_id','authority_ceiling'].map(k=>[k,x[k]]));
    return evaluate({target:{...target,scope:x.scope},report_scope:x.scope,expected_report:metadata,report:{metadata,original_bytes,candidates:x.candidates}});
  });
  assert.equal(results[0].assessments[0].diagnosis,'LOW_PH_RISK');assert.equal(results[0].candidate_work.length,1);
  assert.equal(results[1].assessments[0].diagnosis,'AT_OR_ABOVE_TARGET_PH');assert.equal(results[1].candidate_work.length,0);
  console.log('ADR_W2_ASSET_LOG_REPLAY '+JSON.stringify({test_only:true,input_mode:'ASSET_PG_FIXTURE_LOG_REPLAY',node:process.version,assertions:'PASS',results}));
}
