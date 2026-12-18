import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {evaluateNlMaizeNReferenceV1 as run} from './nl-maize-n-reference-v1.mjs';
import {resolveGeoxNminMethodProfileV1} from './nl-maize-n-method-profiles-v1.mjs';
const canon=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canon).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';
const digest=v=>createHash('sha256').update(canon(v)).digest('hex');
const scope={tenant_id:'test-t',project_id:'test-p',group_id:'test-g',field_id:'test-f'},season_id='test-season',t='2026-12-14T00:00:00.000Z';
const program={source:'manager/field-program/v1',fact_id:'test-program-v1',occurred_at:t,payload:{...scope,program_id:'test-program',season_id,crop_code:'CORN',status:'DRAFT'}};
const e={scope,program_id:'test-program',program_fact_id:program.fact_id,season_id,decision_cutoff:t,product_type:'GRAIN_MAIZE',test_only:true,action_authority:false,semantics:'MANAGER_DECLARED_INPUT_TRACE_ONLY'};const evidence={...e,input_sha256:digest(e)};
const mk=(id,{scope:_scope,season_id:_season,fact_id:_fact,issued_at:_issued,content_sha256:_hash,...body})=>({scope,season_id,fact_id:id,issued_at:t,content_sha256:digest(body),...body});
const input={test_only:true,program,evidence,site:mk('site',{region:'NL',reference_applicability:'MAIZE_BROADCAST_REFERENCE_CONFIRMED'}),stage:mk('stage',{phase:'PRE_SOWING'}),history:mk('history',{prior_slurry_m3_ha_year:50,representative_history:true}),soil:mk('soil',{analyte:'NMIN_N',unit:'kg_N/ha',depth_top_cm:0,depth_bottom_cm:30,value:40,sampled_at:t,timing_support:'SHORTLY_BEFORE_SOWING',representative:true}),credits:mk('credits',{basis:'BROADCAST_EQUIVALENT_EFFECTIVE_N_KG_HA',excludes_sampled_n:true,complete:true,residual_n_kg_ha:10,other_committed_effective_n_kg_ha:20}),fertilizer:mk('fertilizer',{form:'MINERAL_SINGLE_N',n_mass_pct:27,p2o5_mass_pct:0,k2o_mass_pct:0,effective_n_fraction:1})};
const catalogProfiles=['NMIN_CACL2_0_01M','NMIN_KCL_1M'].map(resolveGeoxNminMethodProfileV1);
const catalogSite={...input.site,source_catalog_version:'GEOX_PRODUCTION_KNOWLEDGE_CATALOG_V1',source_rights_status:'ADVICE_REUSE_ALLOWED_WITH_ATTRIBUTION',source_id:'CBGV-MAIZE-ADVICE-BASIS',source_version:'2024',source_url:'https://edepot.wur.nl/413891',source_method_profiles:catalogProfiles};
const cacl2Profile=resolveGeoxNminMethodProfileV1('NMIN_CACL2_0_01M');
const catalogInput={...input,site:catalogSite,soil:{...input.soil,method:'NMIN_CACL2_0_01M',method_profile_id:cacl2Profile.id,method_profile_sha256:cacl2Profile.profile_sha256}};
const catalogResult=run(catalogInput);
assert.equal(catalogResult.source.rights_status,'ADVICE_REUSE_ALLOWED_WITH_ATTRIBUTION');
assert.equal(catalogResult.status,'NOT_EVALUATED');
assert.equal(catalogResult.reason,'NMIN_METHOD_CROSSWALK_NOT_ESTABLISHED');
const verifiedSite={...catalogSite,source_method_crosswalk_status:'VERIFIED',source_nmin_method_code:'NMIN_CACL2_0_01M'};
const verifiedInput={...catalogInput,site:verifiedSite};
assert.equal(run(verifiedInput).reason,'NMIN_METHOD_CROSSWALK_NOT_ESTABLISHED');
assert.equal(run({...catalogInput,site:{...catalogSite,source_rights_status:'REUSE_RIGHTS_NOT_ESTABLISHED'}}).reason,'SOURCE_RIGHTS_NOT_ESTABLISHED');
assert.equal(run({...verifiedInput,soil:{...verifiedInput.soil,method:'KCL_1M'}}).reason,'NMIN_METHOD_PROFILE_UNRECOGNIZED');
const kclProfile=resolveGeoxNminMethodProfileV1('NMIN_KCL_1M');
assert.equal(run({...verifiedInput,soil:{...verifiedInput.soil,method:'NMIN_KCL_1M',method_profile_id:kclProfile.id,method_profile_sha256:kclProfile.profile_sha256}}).reason,'NMIN_METHOD_CROSSWALK_NOT_ESTABLISHED');
assert.equal(run({...verifiedInput,soil:{...verifiedInput.soil,method_profile_sha256:'0'.repeat(64)}}).reason,'NMIN_METHOD_PROFILE_NOT_BOUND_TO_REPORT');
assert.equal(run({...verifiedInput,site:{...verifiedSite,source_method_profiles:catalogProfiles.map(x=>x.code==='NMIN_CACL2_0_01M'?{...x,profile_sha256:'0'.repeat(64)}:x)}}).reason,'NMIN_METHOD_PROFILE_NOT_BOUND_TO_CATALOG');
assert.equal(run(input).source.rights_status,undefined); // exact legacy replay shape remains stable.
const a=run(input);assert.deepEqual(a.remaining_effective_n_kg_ha,[110,110]);assert.equal(a.candidate.product_rate_kg_ha,407.407407);assert.deepEqual(a,run(input));
const b=run({...input,soil:mk('soil-v2',{...input.soil,value:60})});assert.deepEqual(b.remaining_effective_n_kg_ha,[90,90]);assert.notEqual(a.result_sha256,b.result_sha256);assert.equal(b.refs.soil.fact_id,'soil-v2');assert.notEqual(a.refs.soil.content_sha256,b.refs.soil.content_sha256);
const c=run({...input,history:mk('history-v2',{...input.history,prior_slurry_m3_ha_year:25})});assert.deepEqual(c.remaining_effective_n_kg_ha,[110,135]);assert.equal(c.candidate.product_rate_kg_ha,null);
const late={...input,stage:mk('stage-late',{phase:'V3_V4',exceptionally_cold_wet_spring:true,low_mineralization_concern:true}),soil:mk('soil-late',{...input.soil,depth_bottom_cm:60,value:160,timing_support:'V3_V4_15_20_CM_FROM_ROW'}),credits:mk('credits-late',{...input.credits,residual_n_kg_ha:0,other_committed_effective_n_kg_ha:0})};
const d=run(late);assert.deepEqual(d.remaining_effective_n_kg_ha,[50,50]);assert.equal(d.candidate.kind,'TOPDRESSING');assert.equal(run({...late,soil:{...late.soil,value:175}}).candidate,null);
assert.equal(run({...late,stage:{...late.stage,exceptionally_cold_wet_spring:false}}).status,'NOT_EVALUATED');assert.equal(run({...input,soil:{...input.soil,unit:'mg/kg'}}).status,'NOT_EVALUATED');assert.equal(run({...input,credits:null}).status,'NOT_EVALUATED');assert.equal(run({...input,site:{...input.site,region:'US'}}).status,'NOT_EVALUATED');assert.equal(run({...input,evidence:{...evidence,product_type:'SILAGE_MAIZE'}}).status,'NOT_EVALUATED');assert.equal(run({...input,fertilizer:{...input.fertilizer,p2o5_mass_pct:5}}).candidate.product_rate_kg_ha,null);assert.equal(run({...input,test_only:false}).status,'NOT_EVALUATED');assert.equal(a.phosphorus,null);assert.equal(a.potassium,null);assert.equal(a.action_authority,false);
console.log(JSON.stringify({node:process.version,fixture_only:true,assertions:'PASS',base:a,corrected:b,range:c,late:d},null,2));

const v2={...catalogSite,source_catalog_version:'GEOX_PRODUCTION_KNOWLEDGE_CATALOG_V2'};
const refused=(site,soil,reason,stage=input.stage)=>{
 const out=run({...catalogInput,site,soil,stage});
 assert.equal(out.status,'NOT_EVALUATED');
 assert.equal(out.reason,reason);
 assert.equal(out.candidate,undefined);
 assert.deepEqual(out.measures,[]);
};
for(const version of ['UNKNOWN',null,'',undefined])
 refused({...v2,source_catalog_version:version},catalogInput.soil,'NMIN_CATALOG_VERSION_REQUIRED');
refused(input.site,catalogInput.soil,'NMIN_CATALOG_VERSION_REQUIRED');
for(const change of [{source_version:'2013'},{source_id:'other'},{source_url:'https://example.invalid'}])
 refused({...v2,...change},catalogInput.soil,'NMIN_ADVICE_SOURCE_MISMATCH');
refused({...v2,region:'US'},catalogInput.soil,'REFERENCE_SCOPE_NOT_ESTABLISHED');
refused({...v2,source_method_profiles:[...catalogProfiles,cacl2Profile]},catalogInput.soil,'NMIN_METHOD_PROFILE_NOT_BOUND_TO_CATALOG');
refused({...v2,source_method_profiles:[{...cacl2Profile,soil_to_extractant_ratio:'1:2 v/v'}]},catalogInput.soil,'NMIN_METHOD_PROFILE_NOT_BOUND_TO_CATALOG');
for(const change of [{scope:{...scope,field_id:'other'}},{season_id:'other'},{issued_at:'2027-01-01T00:00:00.000Z'}])
 refused(v2,{...catalogInput.soil,...change},'NMIN_REPORT_SCOPE_OR_TIME_INVALID');
for(const profile of catalogProfiles){
 const soil={...catalogInput.soil,method:profile.code,method_profile_id:profile.id,method_profile_sha256:profile.profile_sha256};
 refused(v2,soil,'NMIN_METHOD_CROSSWALK_NOT_ESTABLISHED');
 refused(v2,{...soil,depth_bottom_cm:90},'NMIN_INPUT_NOT_APPLICABLE');
 refused(v2,{...soil,unit:'mg/kg'},'NMIN_INPUT_NOT_APPLICABLE');
 refused(v2,soil,'NMIN_INPUT_NOT_APPLICABLE',late.stage);
 refused(v2,{...soil,depth_bottom_cm:60,timing_support:late.soil.timing_support},'NMIN_METHOD_CROSSWALK_NOT_ESTABLISHED',late.stage);
}
console.log('ADR_NMIN_VERSION_SCOPE_METHOD_AND_STAGE=PASS');
