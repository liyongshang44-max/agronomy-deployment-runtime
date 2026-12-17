import { createHash } from 'node:crypto';
import {resolveGeoxAgriculturalRegionV1,resolveGeoxProductionKnowledgeV1,GEOX_CBS_AGRICULTURAL_REGION_SOURCE_V1} from './production-knowledge-source-catalog-v1.mjs';
import {resolveGeoxNminMethodProfileV1} from './nl-maize-n-method-profiles-v1.mjs';

// Consume only server-resolved records from the existing authorized Manager readers.
// This projection is not an authorizer, an ADR evaluation, or a new persistence layer.
// Caller must check both source read grants (including the historical season selection),
// source-reader integrity, and current authority before capture and again before replay.
const keys = ['tenant_id','project_id','group_id','field_id'];
const id = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const sha = v => createHash('sha256').update(v).digest('hex');
const canonical = v => v === null || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? '['+v.map(canonical).join(',')+']' : '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
const digest = v => sha(canonical(v)); // GEOX soil_csv_p2_v1.ts canonical digest.
const instant = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const day = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
const label = v => typeof v === 'string' && v.length>0 && v.trim()===v;
const nullableLabel = v => v===null || label(v);
const number = v => v===null || typeof v==='number' && Number.isFinite(v) && v>=0;
function need(ok, code){ if(!ok) throw new Error(code); }
function pickVersion(src, scope, cutoff, mode, prefix, seasonId){
  const item=src?.item;
  need(keys.every(k=>src?.scope?.[k]===scope[k]) && item?.field_id===scope.field_id && item.season?.season_id===seasonId,'SOURCE_SCOPE_MISMATCH');
  need(Array.isArray(item.versions) && id(src.fact_id),'SOURCE_SELECTION_REQUIRED');
  const matches=item.versions.filter(v=>v.fact_id===src.fact_id);
  need(matches.length===1,'EXACT_SOURCE_VERSION_MISSING');
  const v=matches[0], requestId=prefix==='asset_inputs_'?v.intent?.request_id:v.request_id;
  need(id(requestId) && v.fact_id===prefix+digest([...keys.map(k=>scope[k]),seasonId,requestId]),'SOURCE_FACT_ID_MISMATCH');
  need(instant(v.occurred_at) && v.occurred_at<=cutoff,'SOURCE_AFTER_CUTOFF');
  if(mode==='CAPTURE')need(item.current?.fact_id===v.fact_id,'SOURCE_VERSION_CHANGED');
  return v;
}
function checkOriginal(base64, hash){
  if(base64===null){need(hash===null,'ORIGINAL_HASH_MISMATCH');return;}
  need(typeof base64==='string' && base64.length<=87384,'ORIGINAL_INVALID');
  const raw=Buffer.from(base64,'base64');
  need(raw.length>0 && raw.length<=65536 && raw.toString('base64')===base64 && sha(raw)===hash,'ORIGINAL_HASH_MISMATCH');
}
export function projectGeoxProductionEvidenceV1({program, decision_cutoff, mode='CAPTURE', seasonal=null, historical=[]}={}){
  const p=program?.payload;
  need(p && keys.every(k=>id(p[k])) && id(p.season_id) && id(p.program_id) && id(program.fact_id) && id(p.crop_code) && program.source==='manager/field-program/v1' && p.status==='DRAFT','PROGRAM_SCOPE_INVALID');
  need(instant(decision_cutoff) && instant(program.occurred_at) && program.occurred_at<=decision_cutoff && ['CAPTURE','REPLAY'].includes(mode),'DECISION_TIME_INVALID');
  const scope=Object.fromEntries(keys.map(k=>[k,p[k]]));
  let seed=null, seasonal_ref=null;
  if(seasonal!==null){
    const item=seasonal.item;
    need(keys.every(k=>seasonal.scope?.[k]===scope[k]) && item?.field_id===scope.field_id && item.season?.season_id===p.season_id,'SOURCE_SCOPE_MISMATCH');
    need(item.semantics==='MANAGER_DECLARED_SEASONAL_INPUTS_ONLY' && item.scientific_qualification==='NOT_ESTABLISHED' && item.action_authority===false && item.season.crop===p.crop_code,'SEASONAL_SOURCE_MISMATCH');
    if(seasonal.fact_id===null){
      need(Array.isArray(item.versions) && item.versions.every(v=>instant(v.occurred_at) && v.occurred_at>decision_cutoff) && (mode==='REPLAY'||item.current===null),'SOURCE_VERSION_CHANGED');
    }else{
      const v=pickVersion(seasonal,scope,decision_cutoff,mode,'asset_inputs_',p.season_id);
      const s=v.intent?.seed;
      need(s===null || s && s.crop_code===p.crop_code && label(s.variety_name) && ['supplier','lot_code','label_version','maturity_system','maturity_value'].every(k=>nullableLabel(s[k])) && (s.maturity_system===null)===(s.maturity_value===null),'SEED_INPUT_INVALID');
      const base64=s?.original?.base64??null;
      checkOriginal(base64,v.original_sha256);
      if(s){
        const q=s.provenance;
        need(q && ['MANAGER_DECLARATION','MANAGER_TRANSCRIPTION','RETAINED_ORIGINAL'].includes(q.source_kind) && label(q.source_ref) && day(q.source_date) && q.source_date<=decision_cutoff.slice(0,10) && (base64!==null)===(q.source_kind==='RETAINED_ORIGINAL'),'SEED_PROVENANCE_INVALID');
        seed={crop_code:s.crop_code,variety_name:s.variety_name,supplier:s.supplier,lot_code:s.lot_code,label_version:s.label_version,maturity_system:s.maturity_system,maturity_value:s.maturity_value,source_kind:q.source_kind,source_ref:q.source_ref,source_date:q.source_date,original_sha256:v.original_sha256};
      }
      seasonal_ref={fact_id:v.fact_id,occurred_at:v.occurred_at,season_id:p.season_id,original_sha256:v.original_sha256};
    }
  }
  need(Array.isArray(historical),'HISTORICAL_SELECTION_INVALID');
  // No inferred predecessor or conversion to nutrient/phenology parameters.
  // Only explicit, authorized records from a CLOSED, earlier season.
  const records=historical.map(src=>{
    const s=src?.item?.season, plan=seasonal?.item?.season;
    need(s && id(s.season_id) && s.season_id!==p.season_id && s.status==='CLOSED' && day(s.end_date) && plan && day(plan.start_date) && s.end_date<plan.start_date,'HISTORICAL_SEASON_NOT_PRIOR');
    const v=pickVersion(src,scope,decision_cutoff,mode,'fop_history_',s.season_id), r=v.record;
    need(src.item.semantics==='MANAGER_DECLARED_HISTORICAL_PRODUCTION_ONLY' && src.item.scientific_qualification==='NOT_ESTABLISHED' && src.item.execution_authority===false && v.semantics==='MANAGER_DECLARED_HISTORICAL_PRODUCTION_ONLY' && r?.crop_code===s.crop,'HISTORICAL_SOURCE_MISMATCH');
    need(['MANAGER_TRANSCRIPTION','RETAINED_ORIGINAL'].includes(r.source_kind) && label(r.source_ref) && day(r.source_date) && r.source_date<=decision_cutoff.slice(0,10),'HISTORICAL_PROVENANCE_INVALID');
    checkOriginal(r.original_base64,v.original_sha256);
    need((r.original_base64!==null)===(r.source_kind==='RETAINED_ORIGINAL') && ['planted_area_ha','harvested_area_ha','harvested_mass','moisture_pct'].every(k=>number(r[k])) && (r.harvested_mass===null?r.mass_unit===null:['kg','t'].includes(r.mass_unit)),'HISTORICAL_RECORD_INVALID');
    return {fact_id:v.fact_id,occurred_at:v.occurred_at,season_id:s.season_id,crop_code:r.crop_code,variety_code:r.variety_code,product_label:r.product_label,planting_date:r.planting_date,harvest_date:r.harvest_date,planted_area_ha:r.planted_area_ha,harvested_area_ha:r.harvested_area_ha,harvested_mass:r.harvested_mass,mass_unit:r.mass_unit,moisture_pct:r.moisture_pct,source_kind:r.source_kind,source_ref:r.source_ref,source_date:r.source_date,original_sha256:v.original_sha256};
  }).sort((a,b)=>a.season_id<b.season_id?-1:a.season_id>b.season_id?1:0);
  need(new Set(records.map(r=>r.season_id)).size===records.length,'HISTORICAL_SELECTION_DUPLICATE');
  const result={scope,program_id:p.program_id,program_fact_id:program.fact_id,season_id:p.season_id,decision_cutoff,crop_code:p.crop_code,product_type:p.targets?.yield_target_basis?.product_type??null,seasonal_ref,seed,historical_records:records,semantics:'MANAGER_DECLARED_INPUT_TRACE_ONLY',scientific_qualification:'NOT_ESTABLISHED',action_authority:false,test_only:true};
  return {...result,input_sha256:digest(result)};
}

// Current source-discovery routing over the existing #240 projection and the
// already implemented #241/#243/#244 method domains. No new knowledge release,
// source-use grant, method equivalence, site applicability or measure authority.
// The caller supplies the independently authorized PG boundary and confirmed
// report read; neither a coarse country hint nor a confirmed report qualifies it.
// Keep this separate from the immutable production evidence digest and old Basis replay.
export function matchGeoxProductionKnowledgeV1({program,evidence,boundary=null,soil_report=null,season=null,edition=null}={},readApprovedSources){
 const p=program?.payload,cutoff=evidence?.decision_cutoff;
 need(p&&program.source==='manager/field-program/v1'&&p.status==='DRAFT'&&keys.every(k=>id(p[k])&&evidence?.scope?.[k]===p[k])&&id(program.fact_id)&&id(p.program_id)&&id(p.season_id)&&id(p.crop_code)&&instant(cutoff)&&instant(program.occurred_at)&&program.occurred_at<=cutoff&&evidence.program_fact_id===program.fact_id&&evidence.program_id===p.program_id&&evidence.season_id===p.season_id&&evidence.crop_code===p.crop_code&&evidence.product_type===(p.targets?.yield_target_basis?.product_type??null),'KNOWLEDGE_PROGRAM_EVIDENCE_MISMATCH');
 const {input_sha256,...body}=evidence;
 need(digest(body)===input_sha256&&evidence.semantics==='MANAGER_DECLARED_INPUT_TRACE_ONLY'&&evidence.test_only===true&&evidence.action_authority===false,'KNOWLEDGE_EVIDENCE_INVALID');
 const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 // The season is resolved by the Manager reader. Do not infer dates from a season ID.
 if(season!==null)need(season.season_id===p.season_id&&season.crop===p.crop_code&&day(season.start_date)&&day(season.end_date)&&season.start_date<=season.end_date,'KNOWLEDGE_SEASON_MISMATCH');
 if(edition!==null){
  need(season&&boundary&&!boundary.region_resolution,'KNOWLEDGE_EDITION_CONTEXT_INVALID');
  boundary={...boundary,region_resolution:resolveGeoxAgriculturalRegionV1({
   field_geometry:boundary.geometry,boundary_sha256:boundary.boundary_sha256,features:edition.features,
   dataset_updated_at:edition.dataset_updated_at,retrieved_at:edition.retrieved_at,
   season_start_date:season.start_date,season_end_date:season.end_date
  })};
 }
 let region=null,boundary_ref=null;
 if(boundary!==null){
  need(keys.every(k=>boundary[k]===p[k])&&hex(boundary.boundary_sha256)&&typeof boundary.boundary_version==='string'&&/^\d+$/.test(boundary.boundary_version),'KNOWLEDGE_BOUNDARY_MISMATCH');
  boundary_ref={ref:'boundary:'+boundary.boundary_version,sha256:boundary.boundary_sha256};
  const rr=boundary.region_resolution;
  if(rr?.status==='MATCHED'){
   const {resolution_sha256,...resolutionBody}=rr;
   need(rr.country_code==='NL'&&/^LB[A-Z0-9]{2,8}$/.test(rr.agricultural_region_code??'')&&label(rr.agricultural_region_name)&&
    rr.source_id===GEOX_CBS_AGRICULTURAL_REGION_SOURCE_V1.id&&typeof rr.source_version==='string'&&/^\d{4}$/.test(rr.source_version)&&Number(rr.source_version)>=2016&&Number(rr.source_version)<=2026&&
    rr.source_url===GEOX_CBS_AGRICULTURAL_REGION_SOURCE_V1.url&&rr.source_license===GEOX_CBS_AGRICULTURAL_REGION_SOURCE_V1.license&&
    rr.source_manifest_sha256===GEOX_CBS_AGRICULTURAL_REGION_SOURCE_V1.source_manifest_sha256&&
    rr.source_updated_at===GEOX_CBS_AGRICULTURAL_REGION_SOURCE_V1.source_updated_at&&instant(rr.retrieved_at)&&rr.source_updated_at<=rr.retrieved_at&&rr.retrieved_at<=cutoff&&
    rr.boundary_sha256===boundary.boundary_sha256&&hex(rr.source_content_sha256)&&
    rr.spatial_relation==='FIELD_POLYGON_FULLY_CONTAINED_IN_ONE_AGRICULTURAL_REGION'&&
    rr.scientific_qualification==='NOT_ESTABLISHED'&&rr.action_authority===false&&
    digest(resolutionBody)===resolution_sha256,'KNOWLEDGE_REGION_RESOLUTION_INVALID');
   if(season)need([season.start_date,season.end_date].every(d=>d.slice(0,4)===rr.source_version),'KNOWLEDGE_REGION_EDITION_MISMATCH');
   region={country_code:'NL',agricultural_region_code:rr.agricultural_region_code,agricultural_region_name:rr.agricultural_region_name,
    source_id:rr.source_id,source_version:rr.source_version,source_url:rr.source_url,source_license:rr.source_license,
    source_sha256:rr.source_content_sha256,source_manifest_sha256:rr.source_manifest_sha256,boundary_sha256:rr.boundary_sha256};
  }else if(rr!==null&&rr!==undefined){
   need(rr.status==='NOT_RESOLVED'&&rr.scientific_qualification==='NOT_ESTABLISHED'&&rr.action_authority===false,'KNOWLEDGE_REGION_RESOLUTION_INVALID');
  }
 }
 let rows=[],report_ref=null;
 if(soil_report!==null){
  const m=soil_report.report?.metadata,c=soil_report.report?.candidates;
  need(boundary_ref&&keys.every(k=>soil_report.scope?.[k]===p[k])&&m?.boundary_sha256===boundary_ref.sha256&&m.authority_ceiling==='MANAGER_CONFIRMED_REPORT_ASSERTION_ONLY'&&id(m.confirmation_fact_id)&&id(m.document_id)&&Number.isSafeInteger(m.revision)&&m.revision>0&&hex(m.original_sha256)&&hex(m.candidate_sha256)&&instant(m.confirmed_at)&&m.confirmed_at<=cutoff&&Array.isArray(c)&&c.length>0&&c.length<=100&&digest(c)===m.candidate_sha256,'KNOWLEDGE_REPORT_MISMATCH');
  rows=c;report_ref={ref:m.confirmation_fact_id,sha256:m.candidate_sha256,document_id:m.document_id,revision:m.revision,original_sha256:m.original_sha256};
 }
 // Method identities are routing keys already used by the existing P2
 // declaration reader; they do not establish laboratory or sample validity.
 const support=r=>id(r.sample_id)&&day(r.sampled_on)&&r.sampled_on<=cutoff.slice(0,10)&&Number.isFinite(r.value)&&r.value>=0;
 const matching=(analyte,method,unit,depth)=>rows.filter(r=>support(r)&&r.analyte===analyte&&(Array.isArray(method)?method.includes(r.method):r.method===method)&&r.unit===unit&&r.depth_top_cm===0&&r.depth_bottom_cm===depth);
 const nminMethods=['NMIN_CACL2_0_01M','NMIN_KCL_1M'];
 const n30=matching('nmin_n',nminMethods,'kg_N/ha',30),n60=matching('nmin_n',nminMethods,'kg_N/ha',60);
 const pa=matching('p_al','P_AL','mg_P2O5/100g_dry_soil',10),pc=matching('p_cacl2','P_CACL2','mg_P/kg_dry_soil',10),kc=matching('k_cacl2','K_CACL2','mg_K/kg_dry_soil',10);
 const sameSupport=(a,b)=>a.sample_id===b.sample_id&&a.sampled_on===b.sampled_on&&a.depth_top_cm===b.depth_top_cm&&a.depth_bottom_cm===b.depth_bottom_cm;
 const state=r=>r.length===1?'DECLARED_METHOD_MATCH':r.length>1?'AMBIGUOUS_SUPPORT':'MISSING_OR_METHOD_UNIT_DEPTH_MISMATCH';
 const nminState=r=>r.length!==1?(r.length>1?'AMBIGUOUS_SUPPORT':'MISSING_OR_METHOD_UNIT_DEPTH_MISMATCH'):
  resolveGeoxNminMethodProfileV1(r[0].method)?'DECLARED_METHOD_PROFILE_MATCH_CROSSWALK_REQUIRED':'UNRECOGNIZED_METHOD_PROFILE';
 const pkPair=pa.length===1&&pc.length===1&&sameSupport(pa[0],pc[0]);
 const nmin_method_profiles=[...new Map([...n30,...n60].map(r=>[r.method,resolveGeoxNminMethodProfileV1(r.method)]).filter(([,v])=>v).map(([k,v])=>[k,v])).values()];
 const soil_methods={nmin_0_30_cm:nminState(n30),nmin_0_60_cm:nminState(n60),nmin_method_profiles,p_al_p_cacl2_0_10_cm:pkPair?'DECLARED_METHOD_PAIR_MATCH':pa.length>1||pc.length>1?'AMBIGUOUS_SUPPORT':pa.length===1&&pc.length===1?'DIFFERENT_SAMPLE_SUPPORT':'MISSING_OR_METHOD_UNIT_DEPTH_MISMATCH',k_cacl2_0_10_cm:state(kc)};
 const product=evidence.product_type,maize=p.crop_code==='CORN',grain=maize&&product==='GRAIN_MAIZE',silage=maize&&product==='SILAGE_MAIZE',nl=region?.country_code==='NL';
 const seed=evidence.seed,seedLabel=seed?.source_kind==='RETAINED_ORIGINAL'&&hex(seed.original_sha256)&&seed.original_sha256===evidence.seasonal_ref?.original_sha256&&id(evidence.seasonal_ref?.fact_id)&&label(seed.variety_name)&&label(seed.supplier)&&label(seed.lot_code);
 const maturity=seedLabel&&seed.maturity_system==='FAO'&&/^[0-9]{3}$/.test(seed.maturity_value??'');
 const knowledgeCatalog=resolveGeoxProductionKnowledgeV1({country_code:region?.country_code??null,agricultural_region_code:region?.agricultural_region_code??null,agricultural_region_name:region?.agricultural_region_name??null,crop_code:p.crop_code,product_type:product});
 const source_routes=knowledgeCatalog.routes;
 // Report independent missing facts rather than asking the manager to compute
 // rates or to prepare a source package. No assumed zero credit or sample instant.
 const missing={
  system:[...(!region?['SAVED_BOUNDARY_AGRICULTURAL_REGION']:[]),...(!nl||!grain?['LOCAL_CROP_AND_PRODUCT_KNOWLEDGE']:[]),'INDEPENDENT_SOURCE_RIGHTS_AND_EXACT_VERSION','LOCAL_METHOD_AND_SITE_APPLICABILITY'],
  sowing:[...(!seedLabel?['RETAINED_SEED_LABEL_VARIETY_LOT_SUPPLIER']:[]),...(!maturity?['EXACT_SEED_MATURITY_CLASS']:[]),'FIELD_TEXTURE_AND_SEEDBED_CONDITIONS','SEED_DEPTH_TEMPERATURE_AND_FORECAST_WINDOW'],
  nitrogen:[...(n30.length===1||n60.length===1?[]:['MATCHING_NMIN_METHOD_UNIT_DEPTH']),'REPRESENTATIVE_SAMPLE_TIMING_AND_CURRENT_STAGE','NMIN_METHOD_PROFILE_TO_CBGV_NMIN','EFFECTIVE_N_CREDITS_AND_MANURE_HISTORY'],
  phosphorus_potassium:[...(!pkPair?['PAIRED_P_AL_AND_P_CACL2_SAME_SUPPORT']:[]),...(kc.length===1?[]:['K_CACL2_METHOD_UNIT_DEPTH']),'REPRESENTATIVE_SAMPLE_AND_PLACEMENT_SPECIFIC_LEDGER',...(grain?['GRAIN_SPECIFIC_K_DOSE_CALIBRATION']:[])],
  irrigation:['EXACT_MCFT_STATE_FORECAST_HYDRAULIC_AND_DAILY_SUPPORT']
 };
 const dated=season?{season_period:{start_date:season.start_date,end_date:season.end_date},
  region_reason:region?null:boundary?.region_resolution?.reason??'REGION_UNRESOLVED'}:{};
 // Server-only dependency. The request cannot supply a release or an evaluator.
 // An extension may bind new evidence to an existing method, never change its formula.
 if(readApprovedSources!==undefined){
  need(season&&typeof readApprovedSources==='function','KNOWLEDGE_APPROVED_READER_INVALID');
  const source=source_routes.phosphorus_potassium;
  const query={country_code:region?.country_code,region_code:region?.agricultural_region_code,
   crop_code:p.crop_code,product_type:product,season_start:season.start_date,season_end:season.end_date,
   method:'P_AL+P_CACL2',consumer:source.reference,method_manifest:source.source_manifest_sha256,
   variety:seedLabel?seed.variety_name:null,decision_cutoff:cutoff};
  const blocked=(!region||!grain&&!silage)?'OUTSIDE_REFERENCE_DOMAIN':!pkPair?'PAIRED_METHOD_REQUIRED':
   source.source_rights!=='ADVICE_REUSE_ALLOWED_WITH_ATTRIBUTION'?'SOURCE_RIGHTS_NOT_ESTABLISHED':null;
  const releases=blocked?[]:readApprovedSources(Object.freeze(query));
  need(Array.isArray(releases),'KNOWLEDGE_APPROVED_READER_INVALID');
  const matches=releases.filter(r=>r&&r.status==='ACTIVE'&&r.rights===source.source_rights&&label(r.attribution)&&
   id(r.source_id)&&id(r.version)&&hex(r.content_sha256)&&id(r.approval_ref)&&instant(r.issued_at)&&r.issued_at<=cutoff&&
   day(r.valid_from)&&day(r.valid_to)&&r.valid_from<=query.season_start&&r.valid_to>=query.season_end&&
   r.country_code===query.country_code&&r.region_code===query.region_code&&r.crop_code===query.crop_code&&
   r.product_type===query.product_type&&r.method===query.method&&r.consumer===query.consumer&&
   r.method_manifest===query.method_manifest&&(r.variety===null||query.variety!==null&&r.variety===query.variety));
  const selected=matches.length===1?matches[0]:null;
  dated.phosphorus_binding={status:blocked??(selected?'METHOD_REFERENCE_MATCH':matches.length?'AMBIGUOUS_RELEASE':'NO_APPLICABLE_RELEASE'),
   source:selected?{id:selected.source_id,version:selected.version,sha256:selected.content_sha256,
    attribution:selected.attribution,approval_ref:selected.approval_ref,release_sha256:digest(selected)}:null,
   sample:selected?{sample_id:pa[0].sample_id,sampled_on:pa[0].sampled_on,p_al:pa[0],p_cacl2:pc[0]}:null};
 }
 const result={...dated,semantics:'CURRENT_KNOWLEDGE_SOURCE_ROUTING_ONLY',program_fact_id:program.fact_id,season_id:p.season_id,production_evidence_sha256:input_sha256,boundary_ref,region,report_ref,seed_fact_id:evidence.seasonal_ref?.fact_id??null,soil_methods,knowledge_catalog:knowledgeCatalog,source_routes,missing,scientific_qualification:'NOT_ESTABLISHED',action_authority:false,test_only:true};
 return {...result,routing_sha256:digest(result)};
}

// Compose the existing #244 consumer with independently verified site, sampling
// support and ledger records. No sample instant or representativeness is inferred.
export function evaluateGeoxMatchedPhosphorusV1(request,{readApprovedSources,evaluateNlMaizePKReferenceV1,site,soil,inputs}){
 const routing=matchGeoxProductionKnowledgeV1(request,readApprovedSources);
 const binding=routing.phosphorus_binding;
 const finish=(reason,result=null)=>{
  const body={routing,reason,result,test_only:true,action_authority:false,scientific_qualification:'NOT_ESTABLISHED'};
  return {...body,result_sha256:digest(body)};
 };
 if(!binding?.source)return finish(binding?.status??'NO_APPROVED_SOURCE');
 const {program,evidence}=request;
 const bound=x=>x&&keys.every(k=>x.scope?.[k]===evidence.scope[k])&&x.season_id===routing.season_id&&
  instant(x.issued_at)&&x.issued_at<=evidence.decision_cutoff&&id(x.fact_id)&&/^[a-f0-9]{64}$/.test(x.content_sha256);
 if(!bound(site)||site.boundary_sha256!==routing.boundary_ref.sha256||site.region!=='NL'||
    site.source_catalog_version!==routing.knowledge_catalog.catalog_version||
    site.source_rights_status!==routing.source_routes.phosphorus_potassium.source_rights||
    site.reference_applicability!=='NL_MAIZE_PK_METHOD_CONFIRMED')return finish('SITE_NOT_CONFIRMED');
 if(!bound(soil)||soil.fact_id!==routing.report_ref.ref||soil.content_sha256!==routing.report_ref.sha256||
    soil.sample_id!==binding.sample.sample_id||!instant(soil.sampled_at)||soil.sampled_at.slice(0,10)!==binding.sample.sampled_on||
    soil.representative!==true||soil.depth_top_cm!==0||soil.depth_bottom_cm!==10)return finish('SAMPLE_SUPPORT_NOT_CONFIRMED');
 if(!bound(inputs))return finish('NUTRIENT_LEDGER_REQUIRED');
 const reading=({method,unit,value})=>({method,unit,value});
 const result=evaluateNlMaizePKReferenceV1({test_only:true,program,evidence,site,inputs,
  soil:{...soil,p_al:reading(binding.sample.p_al),p_cacl2:reading(binding.sample.p_cacl2),k_cacl2:null}});
 need(result?.test_only===true&&result.action_authority===false&&result.production_eligible===false,'KNOWLEDGE_CONSUMER_INVALID');
 return finish(result.phosphorus?.candidate?null:result.reason??'NO_PHOSPHORUS_CANDIDATE',result);
}
