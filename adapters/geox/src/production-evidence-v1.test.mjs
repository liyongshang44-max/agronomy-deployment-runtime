import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { projectGeoxProductionEvidenceV1 as project, matchGeoxProductionKnowledgeV1 as match } from './production-evidence-v1.mjs';
import { resolveGeoxAgriculturalRegionV1, fetchGeoxAgriculturalRegionEditionV1, GEOX_CBS_AGRICULTURAL_REGION_SOURCE_V1 } from './production-knowledge-source-catalog-v1.mjs';

// Isolated inputs in the shape of GEOX@a5a3470d manager_native_commands_v1.fixture.ts.
// Not field observations, not a PG run, and not a new scientific evaluation.
const scope={tenant_id:'p6_native_t',project_id:'p6_native_p',group_id:'p6_native_g',field_id:'asset-w2-independent-fixture'};
const sha=v=>createHash('sha256').update(v).digest('hex');
const fact=(prefix,season,request)=>prefix+sha(JSON.stringify([...Object.values(scope),season,request]));
const cutoff='2026-12-13T14:00:00.000Z';
const program={fact_id:'fixture-program-v1',source:'manager/field-program/v1',occurred_at:'2026-12-13T12:00:00.000Z',payload:{...scope,program_id:'fixture-program',season_id:'w2-isolated-season',crop_code:'CORN',status:'DRAFT',targets:{yield_target_basis:{product_type:'GRAIN_MAIZE'}}}};
const season={season_id:'w2-isolated-season',crop:'CORN',start_date:'2028-04-01',end_date:'2028-10-01',status:'PLANNED'};
const raw=Buffer.from('TEST_ONLY fixture label');
const seed={crop_code:'CORN',variety_name:'TEST_ONLY cultivar',supplier:'TEST_ONLY supplier',lot_code:'fixture-lot',label_version:'fixture-v1',maturity_system:null,maturity_value:null,provenance:{source_kind:'RETAINED_ORIGINAL',source_ref:'TEST_ONLY seed label',source_date:'2026-12-01'},original:{name:'fixture-label.txt',media_type:'text/plain',base64:raw.toString('base64')}};
const v1={fact_id:fact('asset_inputs_',season.season_id,'asset-inputs-first'),occurred_at:'2026-12-13T12:30:00.000Z',intent:{request_id:'asset-inputs-first',seed},original_sha256:sha(raw)};
const seasonal={scope,fact_id:v1.fact_id,item:{field_id:scope.field_id,season,current:v1,versions:[v1],semantics:'MANAGER_DECLARED_SEASONAL_INPUTS_ONLY',scientific_qualification:'NOT_ESTABLISHED',action_authority:false}};
const past={season_id:'fixture-past-season',crop:'SOYBEAN',start_date:'2025-04-01',end_date:'2025-10-01',status:'CLOSED'};
const record={crop_code:'SOYBEAN',variety_code:null,product_label:'grain',planting_date:'2025-04-20',harvest_date:'2025-09-25',planted_area_ha:2,harvested_area_ha:2,harvested_mass:5,mass_unit:'t',moisture_pct:null,source_kind:'MANAGER_TRANSCRIPTION',source_ref:'TEST_ONLY historical record',source_date:'2025-10-01',original_name:null,original_base64:null};
const h1={fact_id:fact('fop_history_',past.season_id,'history-first'),occurred_at:'2026-12-13T12:40:00.000Z',request_id:'history-first',record,original_sha256:null,semantics:'MANAGER_DECLARED_HISTORICAL_PRODUCTION_ONLY'};
const history={scope,fact_id:h1.fact_id,item:{field_id:scope.field_id,season:past,current:h1,versions:[h1],semantics:'MANAGER_DECLARED_HISTORICAL_PRODUCTION_ONLY',scientific_qualification:'NOT_ESTABLISHED',execution_authority:false}};
const input={program,decision_cutoff:cutoff,seasonal,historical:[history]};
const a=project(input);
assert.equal(a.seed.variety_name,seed.variety_name);assert.equal(a.seed.maturity_value,null);assert.equal(a.seed.original_sha256,sha(raw));
assert.equal(a.historical_records[0].moisture_pct,null);assert.equal(a.historical_records[0].mass_unit,'t');assert.equal(a.scientific_qualification,'NOT_ESTABLISHED');
assert.equal(a.action_authority,false);assert.ok(!JSON.stringify(a).includes(raw.toString('base64')));assert.deepEqual(project(input),a);
const v2={...v1,fact_id:fact('asset_inputs_',season.season_id,'asset-inputs-second'),occurred_at:'2026-12-13T13:00:00.000Z',intent:{request_id:'asset-inputs-second',seed:{...seed,maturity_system:'TEST_ONLY system',maturity_value:'TEST_ONLY class'}}};
const revised={...seasonal,item:{...seasonal.item,current:v2,versions:[v1,v2]}};
assert.throws(()=>project({...input,seasonal:revised}),/SOURCE_VERSION_CHANGED/);
assert.deepEqual(project({...input,mode:'REPLAY',seasonal:revised}),a);
const b=project({...input,seasonal:{...revised,fact_id:v2.fact_id}});
assert.notEqual(b.input_sha256,a.input_sha256);assert.equal(b.seed.maturity_value,'TEST_ONLY class');assert.equal(b.scientific_qualification,'NOT_ESTABLISHED');
assert.throws(()=>project({...input,seasonal:{...seasonal,scope:{...scope,field_id:'other'}}}),/SOURCE_SCOPE_MISMATCH/);
assert.throws(()=>project({...input,decision_cutoff:'2026-12-13T12:15:00.000Z'}),/SOURCE_AFTER_CUTOFF/);
assert.throws(()=>project({...input,seasonal:{...seasonal,fact_id:'missing'}}),/EXACT_SOURCE_VERSION_MISSING/);
const bad=structuredClone(input);bad.seasonal.item.versions[0].intent.seed.original.base64=Buffer.from('tampered').toString('base64');
assert.throws(()=>project(bad),/ORIGINAL_HASH_MISMATCH/);
assert.throws(()=>project({...input,historical:[{...history,item:{...history.item,season:{...past,status:'ACTIVE'}}}]}),/HISTORICAL_SEASON_NOT_PRIOR/);
assert.throws(()=>project({...input,historical:[history,history]}),/HISTORICAL_SELECTION_DUPLICATE/);
const absent=project({program,decision_cutoff:cutoff});assert.equal(absent.seed,null);assert.equal(absent.seasonal_ref,null);assert.deepEqual(absent.historical_records,[]);
const withoutSeed=project({...input,seasonal:{...seasonal,fact_id:null,item:{...seasonal.item,current:null,versions:[]}}});assert.equal(withoutSeed.seed,null);assert.equal(withoutSeed.historical_records.length,1);
assert.throws(()=>project({...input,seasonal:{...seasonal,fact_id:null}}),/SOURCE_VERSION_CHANGED/);
console.log(JSON.stringify({node:process.version,test_only:true,fixture_only:true,real_pg_read:false,scientific_evaluation:false,assertions:'PASS',initial:a,revision:b,absent},null,2));

 // The current routing helper does not mutate the old immutable projection.
const fieldGeometry={type:'Polygon',coordinates:[[[4.0,52.0],[4.01,52.0],[4.01,52.01],[4.0,52.01],[4.0,52.0]]]};
const regionFeature={type:'Feature',properties:{jaarcode:2026,rubriek:'landbouwgebied',statcode:'LB3005',statnaam:'Westelijke Zandgronden'},geometry:{type:'Polygon',coordinates:[[[3.9,51.9],[4.1,51.9],[4.1,52.1],[3.9,52.1],[3.9,51.9]]]}};
const regionResolution=resolveGeoxAgriculturalRegionV1({field_geometry:fieldGeometry,boundary_sha256:sha('boundary'),features:[regionFeature],dataset_updated_at:'2026-01-27T10:38:01.000Z',retrieved_at:'2026-12-13T13:30:00.000Z'});
assert.equal(regionResolution.status,'MATCHED');assert.equal(regionResolution.agricultural_region_code,'LB3005');
const br={...scope,boundary_version:'42',boundary_sha256:sha('boundary'),geometry:fieldGeometry,region_resolution:regionResolution};
const cr=(analyte,method,unit,value,depth_bottom_cm,sample_id='sample-1')=>({analyte,method,unit,value,depth_top_cm:0,depth_bottom_cm,sample_id,sampled_on:'2026-12-01'});
const canon=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canon).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';
const report=(candidates,revision=1)=>({scope,report:{metadata:{document_id:'fixture-report',revision,confirmation_fact_id:'confirmation-'+revision,boundary_sha256:br.boundary_sha256,original_sha256:sha('report-'+revision),candidate_sha256:sha(canon(candidates)),confirmed_at:'2026-12-13T13:00:00.000Z',authority_ceiling:'MANAGER_CONFIRMED_REPORT_ASSERTION_ONLY'},candidates}});
const n=cr('nmin_n','NMIN_CACL2_0_01M','kg_N/ha',40,30),pa=cr('p_al','P_AL','mg_P2O5/100g_dry_soil',30,10),pc=cr('p_cacl2','P_CACL2','mg_P/kg_dry_soil',1,10),k=cr('k_cacl2','K_CACL2','mg_K/kg_dry_soil',60,10);
const route=(over={})=>match({program,evidence:a,boundary:br,soil_report:report([n,pa,pc,k]),...over});
const routed=route();
assert.equal(routed.region.source_version,'2026');
const earlierRegion=resolveGeoxAgriculturalRegionV1({field_geometry:fieldGeometry,boundary_sha256:br.boundary_sha256,features:[{...regionFeature,properties:{...regionFeature.properties,jaarcode:2024}}],dataset_updated_at:'2026-01-27T10:38:01.000Z',retrieved_at:'2026-12-13T13:30:00.000Z'});
assert.equal(route({boundary:{...br,region_resolution:earlierRegion}}).region.source_version,'2024');
const reseal=(over)=>{const {resolution_sha256,...body}=regionResolution;const updated={...body,...over};return {...updated,resolution_sha256:sha(canon(updated))};};
for(const version of ['\\dddd','20x6','20260','2015','2027',2026])assert.throws(()=>route({boundary:{...br,region_resolution:reseal({source_version:version})}}),/KNOWLEDGE_REGION_RESOLUTION_INVALID/);
assert.throws(()=>route({boundary:{...br,region_resolution:reseal({source_updated_at:'2026-01-01T00:00:00.000Z'})}}),/KNOWLEDGE_REGION_RESOLUTION_INVALID/);
assert.throws(()=>route({boundary:{...br,region_resolution:reseal({retrieved_at:'2026-12-13T14:01:00.000Z'})}}),/KNOWLEDGE_REGION_RESOLUTION_INVALID/);
assert.equal(routed.source_routes.sowing.reference,'ADR#241/d005531d924278d8358644acf776760cfacdb235');
assert.equal(routed.source_routes.nitrogen.status,'METHOD_CROSSWALK_REQUIRED');
assert.equal(routed.source_routes.nitrogen.method_crosswalk_status,'NOT_ESTABLISHED');
assert.equal(routed.source_routes.nitrogen.method_crosswalk_required,'NMIN_METHOD_PROFILE_TO_CBGV_NMIN');
assert.equal(routed.source_routes.nitrogen.method_profiles.length,2);
assert.equal(routed.source_routes.nitrogen.method_profiles.find(x=>x.code==='NMIN_KCL_1M').extractant,'1 M KCl');
assert.equal(routed.source_routes.nitrogen.method_profiles.find(x=>x.code==='NMIN_CACL2_0_01M').soil_to_extractant_ratio,'1:10 m/v');
assert.equal(routed.source_routes.nitrogen.method_profiles.find(x=>x.code==='NMIN_CACL2_0_01M').source_license,'CC BY 4.0');
assert.ok(routed.missing.nitrogen.includes('NMIN_METHOD_PROFILE_TO_CBGV_NMIN'));
assert.equal(routed.source_routes.nitrogen.source_rights,'ADVICE_REUSE_ALLOWED_WITH_ATTRIBUTION');
assert.equal(routed.source_routes.nitrogen.source_url,'https://edepot.wur.nl/413891');
assert.equal(routed.source_routes.phosphorus_potassium.source_rights,'ADVICE_REUSE_ALLOWED_WITH_ATTRIBUTION');
assert.equal(routed.source_routes.sowing.status,'SOURCE_RIGHTS_NOT_ESTABLISHED');
assert.equal(routed.knowledge_catalog.excluded_sources[0].rights_status,'PRIOR_WRITTEN_PERMISSION_REQUIRED');
assert.equal(routed.knowledge_catalog.source_artifact_status,'SOURCE_URL_AND_EDITION_PINNED_RAW_BYTES_NOT_RETAINED');
assert.equal(routed.soil_methods.nmin_0_30_cm,'DECLARED_METHOD_PROFILE_MATCH_CROSSWALK_REQUIRED');
const kclRouted=route({soil_report:report([{...n,method:'NMIN_KCL_1M'},pa,pc,k])});
assert.equal(kclRouted.soil_methods.nmin_0_30_cm,'DECLARED_METHOD_PROFILE_MATCH_CROSSWALK_REQUIRED');
assert.equal(routed.soil_methods.p_al_p_cacl2_0_10_cm,'DECLARED_METHOD_PAIR_MATCH');
assert.ok(routed.missing.sowing.includes('EXACT_SEED_MATURITY_CLASS'));
assert.ok(routed.missing.nitrogen.includes('REPRESENTATIVE_SAMPLE_TIMING_AND_CURRENT_STAGE'));
assert.equal(routed.action_authority,false);assert.deepEqual(route(),routed);
assert.equal(route({boundary:null,soil_report:null}).source_routes.sowing.status,'REGION_UNRESOLVED');
const outsideResolution=resolveGeoxAgriculturalRegionV1({field_geometry:{type:'Polygon',coordinates:[[[0,0],[0.01,0],[0.01,0.01],[0,0.01],[0,0]]]},boundary_sha256:br.boundary_sha256,features:[regionFeature],dataset_updated_at:'2026-01-27T10:38:01.000Z',retrieved_at:'2026-12-13T13:30:00.000Z'});
assert.equal(outsideResolution.status,'NOT_RESOLVED');
const outside=route({boundary:{...br,region_resolution:outsideResolution}});
assert.equal(outside.region,null);assert.equal(outside.source_routes.sowing.reference,null);assert.equal(outside.source_routes.nitrogen.status,'REGION_UNRESOLVED');
const coarseOnly=route({boundary:{...br,region_resolution:null,region_hint:{country_code:'NL',source_sha256:sha('region-source'),semantics:'COARSE_REGION_ROUTING_HINT_NOT_JURISDICTION_OR_AGRONOMIC_APPLICABILITY',scientific_qualification:'NOT_ESTABLISHED',action_authority:false}}});
assert.equal(coarseOnly.region,null);assert.equal(coarseOnly.source_routes.nitrogen.status,'REGION_UNRESOLVED');
const crossing=resolveGeoxAgriculturalRegionV1({field_geometry:{type:'Polygon',coordinates:[[[4.09,52],[4.11,52],[4.11,52.01],[4.09,52.01],[4.09,52]]]},boundary_sha256:br.boundary_sha256,features:[regionFeature],dataset_updated_at:'2026-01-27T10:38:01.000Z',retrieved_at:'2026-12-13T13:30:00.000Z'});
assert.equal(crossing.status,'NOT_RESOLVED');assert.equal(crossing.reason,'NO_SINGLE_AGRICULTURAL_REGION_CONTAINS_FIELD');
assert.throws(()=>route({boundary:{...br,region_resolution:{...regionResolution,boundary_sha256:sha('other')}}}),/KNOWLEDGE_REGION_RESOLUTION_INVALID/);
const wrong=route({soil_report:report([{...n,method:'KCL_1M'},pa,{...pc,sample_id:'different'},k],2)});
assert.equal(wrong.soil_methods.nmin_0_30_cm,'MISSING_OR_METHOD_UNIT_DEPTH_MISMATCH');assert.equal(wrong.soil_methods.p_al_p_cacl2_0_10_cm,'DIFFERENT_SAMPLE_SUPPORT');
assert.notEqual(wrong.routing_sha256,routed.routing_sha256);assert.equal(wrong.report_ref.revision,2);
assert.equal(route({soil_report:report([n,{...n,sample_id:'duplicate'},pa,pc,k])}).soil_methods.nmin_0_30_cm,'AMBIGUOUS_SUPPORT');
assert.equal(route({soil_report:null}).report_ref,null);
assert.throws(()=>route({boundary:{...br,field_id:'other'}}),/KNOWLEDGE_BOUNDARY_MISMATCH/);
assert.throws(()=>route({soil_report:{...report([n]),scope:{...scope,field_id:'other'}}}),/KNOWLEDGE_REPORT_MISMATCH/);
assert.throws(()=>route({evidence:{...a,seed:null}}),/KNOWLEDGE_EVIDENCE_INVALID/);
assert.deepEqual(project(input),a);
console.log('ADR_CURRENT_KNOWLEDGE_SOURCE_ROUTING_TEST_ONLY=PASS');

const editionSource=GEOX_CBS_AGRICULTURAL_REGION_SOURCE_V1;
const editionFeatures=Array.from({length:66},(_,i)=>({type:'Feature',properties:{jaarcode:2026,rubriek:'landbouwgebied',statcode:'LB'+String(i+1).padStart(4,'0'),statnaam:'TEST_ONLY '+i},geometry:{type:'Polygon',coordinates:[[[4,52],[4.01,52],[4.01,52.01],[4,52.01],[4,52]]]}}));
const editionMetadata={links:[{rel:'license',title:'CC BY 4.0',href:'https://creativecommons.org/licenses/by/4.0/'}],collections:[{id:'landbouwgebied_gegeneraliseerd',itemType:'feature',updated:editionSource.source_updated_at,crs:['http://www.opengis.net/def/crs/OGC/1.3/CRS84'],links:[{rel:'items',type:'application/geo+json',href:editionSource.url+'?f=json'}]}]};
const editionMock=({features=editionFeatures,metadata=editionMetadata,foreign=false,drift=false}={})=>{
 let metaCalls=0;
 return {clock:()=>Date.parse('2026-12-16T00:00:00Z'),fetchImpl:async(url,options)=>{
  const u=new URL(url);assert.equal(u.origin,'https://api.pdok.nl');assert.equal(options.redirect,'error');assert.equal(u.searchParams.has('bbox'),false);
  let data;
  if(u.pathname.endsWith('/collections')){metaCalls++;data=structuredClone(metadata);if(drift&&metaCalls===2)data.collections[0].description='changed';}
  else{assert.equal(u.pathname,new URL(editionSource.url).pathname);assert.equal(u.searchParams.get('jaarcode'),'2026');data={type:'FeatureCollection',features,numberMatched:66,numberReturned:features.length,links:foreign?[{rel:'next',href:'https://example.invalid/items?f=json&jaarcode=2026'}]:[]};}
  return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
 }};
};
const acquired=await fetchGeoxAgriculturalRegionEditionV1(editionMock());
assert.equal(acquired.feature_count,66);assert.equal(acquired.source_license,'CC BY 4.0');assert.equal(acquired.originals.length,3);
for(const original of acquired.originals)assert.equal(original.sha256,createHash('sha256').update(original.bytes).digest('hex'));
await assert.rejects(fetchGeoxAgriculturalRegionEditionV1(editionMock({features:editionFeatures.slice(0,65)})),/CBS_FEATURE_COUNT_MISMATCH/);
await assert.rejects(fetchGeoxAgriculturalRegionEditionV1(editionMock({features:[...editionFeatures.slice(0,65),editionFeatures[0]]})),/CBS_FEATURE_EDITION_OR_GEOMETRY_INVALID/);
await assert.rejects(fetchGeoxAgriculturalRegionEditionV1(editionMock({metadata:{...editionMetadata,links:[]}})),/CBS_COLLECTION_IDENTITY_OR_LICENSE_INVALID/);
await assert.rejects(fetchGeoxAgriculturalRegionEditionV1(editionMock({foreign:true})),/CBS_SOURCE_PAGINATION_INVALID/);
await assert.rejects(fetchGeoxAgriculturalRegionEditionV1(editionMock({drift:true})),/CBS_SOURCE_CHANGED_DURING_FETCH/);
console.log('ADR_CBS_PUBLIC_EDITION_ACQUISITION_TEST_ONLY=PASS');

// Synthetic server releases test applicability, not a claim of commercial rights.
const period={...season,start_date:'2026-04-01',end_date:'2026-10-31'};
const feature=(year,code,x)=>({...regionFeature,properties:{...regionFeature.properties,jaarcode:year,statcode:code,statnaam:code},
 geometry:{type:'Polygon',coordinates:[[[x,51.9],[x+.2,51.9],[x+.2,52.1],[x,52.1],[x,51.9]]]}});
const edition={features:[feature(2025,'LB1001',3.9),feature(2026,'LB1002',3.9),feature(2026,'LB1003',4.9)],
 dataset_updated_at:regionResolution.source_updated_at,retrieved_at:regionResolution.retrieved_at};
const request={program,evidence:a,season:period,boundary:{...br,region_resolution:null},edition,soil_report:report([pa,pc])};
const release={status:'ACTIVE',source_id:'fixture-extension',version:'r2',approval_ref:'fixture-only',content_sha256:sha('v2'),
 rights:'ADVICE_REUSE_ALLOWED_WITH_ATTRIBUTION',attribution:'TEST_ONLY isolated source',issued_at:'2025-01-01T00:00:00.000Z',
 valid_from:'2026-01-01',valid_to:'2026-12-31',country_code:'NL',region_code:'LB1002',crop_code:'CORN',product_type:'GRAIN_MAIZE',
 method:'P_AL+P_CACL2',consumer:routed.source_routes.phosphorus_potassium.reference,
 method_manifest:routed.source_routes.phosphorus_potassium.source_manifest_sha256,variety:null};
const releases=[release,{...release,version:'r1',content_sha256:sha('v1'),region_code:'LB1001',valid_from:'2025-01-01',valid_to:'2025-12-31'},
 {...release,source_id:'second-region',region_code:'LB1003',content_sha256:sha('other')}];
const select=(over={},list=releases)=>match({...request,...over},()=>list).phosphorus_binding;
assert.equal(select().source.version,'r2');
const previous={...period,start_date:'2025-03-01',end_date:'2025-09-30'};
assert.equal(select({season:previous}).source.version,'r1');
const east={...request.boundary,geometry:{type:'Polygon',coordinates:[fieldGeometry.coordinates[0].map(([x,y])=>[x+1,y])]},boundary_sha256:sha('east')};
const eastReport=report([pa,pc]);eastReport.report.metadata.boundary_sha256=east.boundary_sha256;
assert.equal(select({boundary:east,soil_report:eastReport}).source.id,'second-region');
assert.equal(select({season}).source,null);
assert.equal(select({season:{...previous,end_date:period.end_date}}).source,null);
assert.equal(select({},[release,release]).status,'AMBIGUOUS_RELEASE');
for(const patch of [{rights:'UNKNOWN'},{status:'REVOKED'},{valid_to:'2026-07-01'},{method_manifest:sha('wrong')},{variety:'other'},{issued_at:'2027-01-01T00:00:00.000Z'}])
 assert.equal(select({},[{...release,...patch}]).source,null);
for(const patch of [{method:'P_AL'},{unit:'ppm'},{depth_bottom_cm:30},{sample_id:'other'}])
 assert.equal(select({soil_report:report([pa,{...pc,...patch}])}).status,'PAIRED_METHOD_REQUIRED');
assert.equal(select({},[...releases].reverse()).source.release_sha256,select().source.release_sha256);
assert.throws(()=>select({season:{...period,season_id:'other'}}),/KNOWLEDGE_SEASON_MISMATCH/);
console.log('ADR_SEASON_REGION_METHOD_RELEASE_TEST_ONLY=PASS');

// Overlay the exact #244 module beside this test when running the stacked check.
if(process.env.ADR_TEST_WITH_PK==='1'){
 const {evaluateGeoxMatchedPhosphorusV1:evaluate}=await import('./production-evidence-v1.mjs');
 const {evaluateNlMaizePKReferenceV1}=await import('./nl-maize-pk-reference-v1.mjs');
 const ref={scope,season_id:period.season_id,issued_at:cutoff};
 const deps={readApprovedSources:()=>releases,evaluateNlMaizePKReferenceV1,
  site:{...ref,fact_id:'site',content_sha256:sha('site'),region:'NL',boundary_sha256:br.boundary_sha256,
   source_catalog_version:routed.knowledge_catalog.catalog_version,source_rights_status:release.rights,reference_applicability:'NL_MAIZE_PK_METHOD_CONFIRMED'},
  inputs:{...ref,fact_id:'ledger',content_sha256:sha('ledger'),complete:true,broadcast_p2o5_kg_ha:0,row_p2o5_kg_ha:5,total_row_n_kg_ha:0,committed_k2o_kg_ha:0}};
 const support=r=>({...ref,fact_id:r.report.metadata.confirmation_fact_id,content_sha256:r.report.metadata.candidate_sha256,
  sample_id:pa.sample_id,sampled_at:'2026-12-01T09:00:00.000Z',depth_top_cm:0,depth_bottom_cm:10,representative:true});
 const first={...deps,soil:support(request.soil_report)};
 const original=evaluate(request,first);
 const changedRequest={...request,soil_report:report([pa,{...pc,value:3}],2)};
 const revised=evaluate(changedRequest,{...deps,soil:support(changedRequest.soil_report)});
 assert.equal(original.result.phosphorus.candidate.p2o5_kg_ha,20);
 assert.equal(revised.result.phosphorus.candidate.p2o5_kg_ha,13);
 assert.notEqual(original.result_sha256,revised.result_sha256);
 assert.deepEqual(evaluate(request,first),original);
 assert.equal(evaluate(changedRequest,first).result,null);
 assert.equal(evaluate(request,{...first,readApprovedSources:()=>[]}).result,null);
 assert.equal(evaluate(request,{...first,inputs:{...first.inputs,season_id:'other'}}).result,null);
 assert.equal(evaluate(request,{...first,soil:{...first.soil,scope:{...scope,tenant_id:'other'}}}).result,null);
 const otherScope={...scope,tenant_id:'other-tenant',field_id:'other-field'};
 const otherProgram={...program,fact_id:'other-program',payload:{...program.payload,...otherScope,season_id:'other-season'}};
 const otherRequest={...request,program:otherProgram,evidence:project({program:otherProgram,decision_cutoff:cutoff}),
  boundary:{...east,...otherScope},soil_report:{...eastReport,scope:otherScope},season:{...period,season_id:'other-season'}};
 assert.equal(evaluate(otherRequest,first).result,null);
 const moved=x=>({...x,scope:otherScope,season_id:'other-season'});
 const other=evaluate(otherRequest,{...deps,site:{...moved(deps.site),boundary_sha256:east.boundary_sha256},
  inputs:moved(deps.inputs),soil:moved(support(eastReport))});
 assert.equal(other.routing.phosphorus_binding.source.id,'second-region');
 assert.equal(other.result.phosphorus.candidate.p2o5_kg_ha,20);
 assert.notEqual(other.result_sha256,original.result_sha256);
 console.log('ADR_PK_REEVALUATION_TEST_ONLY=PASS',original.result.phosphorus.candidate.p2o5_kg_ha,revised.result.phosphorus.candidate.p2o5_kg_ha);
}
