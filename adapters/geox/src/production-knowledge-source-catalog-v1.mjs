import {createHash} from 'node:crypto';

const stable=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
const digest=v=>createHash('sha256').update(stable(v)).digest('hex');
export const GEOX_PRODUCTION_KNOWLEDGE_CATALOG_VERSION='GEOX_PRODUCTION_KNOWLEDGE_CATALOG_V1';

const CBGV=Object.freeze({
 id:'CBGV-MAIZE-ADVICE-BASIS',version:'2024',publisher:'Commissie Bemesting Grasland en Voedergewassen',
 url:'https://edepot.wur.nl/413891',last_modified:'2024-04',last_reviewed:'2024-04',
 rights_status:'ADVICE_REUSE_ALLOWED_WITH_ATTRIBUTION',
 rights_basis:'CBGV 2024 colophon: reuse of the advice is permitted when the source is explicitly cited.',rights_locator:'Colophon, page 4',
 attribution:'Commissie Bemesting Grasland en Voedergewassen, Adviesbasis bemesting grasland en voedergewassen, version 2024 (last modified April 2024).',
 source_content_sha256:null,source_bytes_retained:false,
 domains:Object.freeze({
  nitrogen:Object.freeze({locator:'section 3.2, table 3-5 and notes',methods:[],method_profiles:method_profiles:[
  {id:'EUROFINS_NMIN_1M_KCL',lab:'Eurofins Agro, Wageningen',extractant:'1 M KCl',analytes:'NO3-N + NH4-N',output:'kg_N/ha',source_id:'WUR-RIETRA-2024-APPLSCI-4998',source_url:'https://edepot.wur.nl/670654#page=12',source_locator:'Appendix A, Table A1',license:'CC BY 4.0',evidence_scope:'NL_LAB_METHOD_REPORTED_NOT_CBGV_EQUIVALENCE'},
  {id:'WUR_CBLB_NMIN_0_01M_CACL2',lab:'WUR-CBLB, Wageningen',extractant:'0.01 M CaCl2',sample_condition:'FRESH_SOIL',soil_solution_ratio:'1:10 m/v',analytes:'NO3-N + NH4-N',measurement:'SFA',output:'kg_N/ha',source_id:'WUR-RIETRA-2024-APPLSCI-4998',source_url:'https://edepot.wur.nl/670654#page=12',source_locator:'Appendix A, Table A1 footnote',license:'CC BY 4.0',evidence_scope:'NL_RESEARCH_METHOD_REPORTED_NOT_CBGV_EQUIVALENCE'}
 ],method_crosswalk_status:'NOT_ESTABLISHED',method_crosswalk_required:'NMIN_METHOD_PROFILE_TO_CBGV_NMIN',consumer_scope:{nitrogen:['GRAIN_MAIZE']}}),
  phosphorus_potassium:Object.freeze({locator:'section 3.3.1, table 3-6 (row P, no broadcast); table 3-7 (60 kg P2O5/ha broadcast, not consumed); section 3.4, table 3-10 (K)',methods:['P_AL','P_CACL2','K_CACL2'],consumer_scope:{phosphorus:['GRAIN_MAIZE','SILAGE_MAIZE'],potassium:['SILAGE_MAIZE'],grain_potassium:'GRAIN_SPECIFIC_K_DOSE_CALIBRATION_REQUIRED'}})
 })
});
const KWS=Object.freeze({
 id:'KWS-NL-MAIZE-SOWING-REFERENCE',version:'2026-12-14.v1',
 url:'https://www.kws.com/nl/nl/verhalen-evenementen/verhalen/nieuws-mais/controleer-de-juiste-zaaidiepte-en-zaaiafstand-tijdens-de-zaai-van-uw-maiszaad/',
 rights_status:'REUSE_RIGHTS_NOT_ESTABLISHED_FOR_COMMERCIAL_USE',
 rights_basis:'Public page located; no explicit commercial reuse permission verified for the extracted recommendation parameters.',
 source_content_sha256:null,source_bytes_retained:false
});
const WUR_HANDBOOK=Object.freeze({
 id:'WUR-HANDBOOK-MELKVEEHOUDERIJ-2023-2024',
 url:'https://backend.wur.nl/sites/default/files/2025-10/Handboek_Melkveehouderij-H2-NL-2023.pdf',
 rights_status:'PRIOR_WRITTEN_PERMISSION_REQUIRED',
 rights_basis:'Publisher notice requires prior written permission for reuse; excluded from the commercial source path.',
 source_content_sha256:null,source_bytes_retained:false
});
const CBGV_HASH=digest(CBGV),KWS_HASH=digest(KWS),WUR_HASH=digest(WUR_HANDBOOK);
const route=(status,reference,source,domain)=>({
 status,reference,source_id:source?.id??null,source_version:source?.version??null,
 source_url:source?.url??null,source_locator:domain?.locator??null,
 source_rights:source?.rights_status??'NOT_ESTABLISHED',
 source_rights_basis:source?.rights_basis??null,
 source_attribution:source?.attribution??null,
 source_manifest_sha256:source===CBGV?CBGV_HASH:source===KWS?KWS_HASH:source===WUR_HANDBOOK?WUR_HASH:null,
 source_content_sha256:source?.source_content_sha256??null,
 source_bytes_retained:source?.source_bytes_retained??false,
 scientific_applicability:'NOT_ESTABLISHED',action_authority:false,
 production_eligible:false
});
export function resolveGeoxProductionKnowledgeV1({country_code=null,crop_code=null,product_type=null}={}){
 const country=typeof country_code==='string'&&/^[A-Z]{2}$/.test(country_code)?country_code:null;
 const maize=crop_code==='CORN'&&['GRAIN_MAIZE','SILAGE_MAIZE'].includes(product_type);
 const nl=country==='NL'&&maize;
 const grain=nl&&product_type==='GRAIN_MAIZE';
 const silage=nl&&product_type==='SILAGE_MAIZE';
 const regionStatus=!country?'REGION_UNRESOLVED':!nl?'LOCAL_SOURCE_DISCOVERY_REQUIRED':'EXISTING_NL_MAIZE_REFERENCE_DOMAIN';
 const routes={
  sowing:route(nl?'SOURCE_RIGHTS_NOT_ESTABLISHED':regionStatus,nl?'ADR#241/d005531d924278d8358644acf776760cfacdb235':null,nl?KWS:null,null),
  nitrogen:route(grain?'METHOD_CROSSWALK_REQUIRED':!country?'REGION_UNRESOLVED':nl?'PRODUCT_SCOPE_NOT_SUPPORTED':'LOCAL_SOURCE_DISCOVERY_REQUIRED',grain?'ADR#243/525a5228d53ce33f34300e4fc5c7855326162298':null,grain?CBGV:null,CBGV.domains.nitrogen),
  phosphorus_potassium:route(nl?'EXISTING_METHOD_DOMAIN_CANDIDATE_ONLY':regionStatus,nl?'ADR#244/5c3dd09526a0c7ac74784a819241c64892e0fa8f':null,nl?CBGV:null,CBGV.domains.phosphorus_potassium),
  irrigation:{status:'EXACT_MCFT_STATE_FORECAST_HYDRAULIC_AND_DAILY_SUPPORT_REQUIRED',reference:'ADR#242/e143403b49929b3e2f97dfc862bc35a74b183edd',source_id:null,source_url:null,source_locator:null,source_rights:'NOT_APPLICABLE_TO_MCFT_SOURCE_PAIR',source_rights_basis:null,source_rights_locator:null,source_attribution:null,source_manifest_sha256:null,source_content_sha256:null,source_bytes_retained:false,consumer_scope:null,scientific_applicability:'NOT_ESTABLISHED',action_authority:false,production_eligible:false}
 };
 const result={
  catalog_version:GEOX_PRODUCTION_KNOWLEDGE_CATALOG_VERSION,country_code:country,crop_code,product_type,
  routing_semantics:'COARSE_COUNTRY_HINT_SELECTS_A_NATIONAL_REFERENCE_CANDIDATE_NOT_JURISDICTION_OR_FIELD_APPLICABILITY',
  routes,
  excluded_sources:[{...WUR_HANDBOOK,source_manifest_sha256:WUR_HASH}],
  source_artifact_status:'SOURCE_URL_AND_EDITION_PINNED_RAW_BYTES_NOT_RETAINED',
  scientific_qualification:'NOT_ESTABLISHED',action_authority:false,production_eligible:false
 };
 return {...result,catalog_sha256:digest(result)};
}
