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
  nitrogen:Object.freeze({locator:'section 3.2, table 3-5 and notes',methods:['NMIN_CACL2_0_01M','NMIN_KCL_1M'],method_profiles:[
  {id:'WUR_CBLB_NMIN_0_01M_CACL2',code:'NMIN_CACL2_0_01M',lab:'WUR-CBLB, Wageningen',extractant:'0.01 M CaCl2',sample_condition:'FRESH_SOIL',soil_to_extractant_ratio:'1:10 m/v',analytes:['NO3-N','NH4-N'],measurement:'SFA',output_unit:'NOT_SPECIFIED_IN_SOURCE',demonstrated_depths_cm:[],source_id:'WUR-RIETRA-2024-APPLSCI-4998',source_version:'2024',source_url:'https://edepot.wur.nl/670654#page=12',source_locator:'Appendix A, Table A1 footnote',source_license:'CC BY 4.0',crosswalk_status:'NOT_ESTABLISHED'},
  {id:'EUROFINS_NMIN_1M_KCL',code:'NMIN_KCL_1M',lab:'Eurofins Agro, Wageningen',extractant:'1 M KCl',sample_condition:'NOT_SPECIFIED_IN_SOURCE',soil_to_extractant_ratio:'NOT_SPECIFIED_IN_SOURCE',analytes:['NO3-N','NH4-N'],measurement:'NOT_SPECIFIED_IN_SOURCE',output_unit:'kg_N/ha',demonstrated_depths_cm:[90],source_id:'WUR-RIETRA-2024-APPLSCI-4998',source_version:'2024',source_url:'https://edepot.wur.nl/670654#page=12',source_locator:'Appendix A, Table A1',source_license:'CC BY 4.0',crosswalk_status:'NOT_ESTABLISHED'}
 ],method_crosswalk_status:'NOT_ESTABLISHED',target_method_profile:{id:'CBGV_2024_MAIZE_NMIN',source_id:'CBGV-MAIZE-ADVICE-BASIS',source_version:'2024',source_locator:'section 3.2 table 3-5 and notes',analytes:['NO3-N','NH4-N'],output_unit:'kg_N/ha',required_depths_cm:[30,60],extraction_method:'NOT_SPECIFIED_IN_2024_EDITION',crosswalk_status:'NOT_ESTABLISHED'},historical_method_reference:{id:'CBGV_2013_NMIN_CACL2_1V_SOIL_2V_EXTRACT',source_id:'CBGV-ADVIESBASIS-2013',source_url:'https://edepot.wur.nl/174248',source_locator:'Appendix II, Nmin analysis prescription',extractant:'0.01 M CaCl2',soil_to_extractant_ratio:'1:2 v/v',measurement:'SPECTROPHOTOMETRIC',status:'HISTORICAL_REFERENCE_NOT_CURRENT_2024_EQUIVALENCE'},consumer_scope:{nitrogen:['GRAIN_MAIZE']}}),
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
const CBS_AGRICULTURAL_REGIONS=Object.freeze({
 id:'CBS-AGRICULTURAL-REGIONS-2026',version:'2026',
 publisher:'Statistics Netherlands (CBS) via PDOK',
 url:'https://api.pdok.nl/cbs/gebiedsindelingen/ogc/v1/collections/landbouwgebied_gegeneraliseerd/items',
 metadata_url:'https://api.pdok.nl/cbs/gebiedsindelingen/ogc/v1/collections/landbouwgebied_gegeneraliseerd?f=json',
 source_updated_at:'2026-01-27T10:38:01Z',license:'CC BY 4.0',
 definition:'CBS agricultural regions: 66 groups of adjacent municipalities, classification established in 1991',
 geometry_semantics:'GENERALIZED_STATISTICAL_REGION_NOT_PARCEL_BOUNDARY',
 source_bytes_retained:false
});
const CBS_REGION_HASH=digest(CBS_AGRICULTURAL_REGIONS);
const route=(status,reference,source,domain)=>({
 status,reference,source_id:source?.id??null,source_version:source?.version??null,
 source_url:source?.url??null,source_locator:domain?.locator??null,
 source_rights:source?.rights_status??'NOT_ESTABLISHED',
 source_rights_basis:source?.rights_basis??null,
 source_attribution:source?.attribution??null,
 source_manifest_sha256:source===CBGV?CBGV_HASH:source===KWS?KWS_HASH:source===WUR_HANDBOOK?WUR_HASH:null,
 source_content_sha256:source?.source_content_sha256??null,
 source_bytes_retained:source?.source_bytes_retained??false,
 source_method_profiles:domain?.method_profiles??[],source_method_crosswalk_status:domain?.method_crosswalk_status??'NOT_ESTABLISHED',
 scientific_applicability:'NOT_ESTABLISHED',action_authority:false,
 production_eligible:false
});
export function resolveGeoxProductionKnowledgeV1({country_code=null,agricultural_region_code=null,agricultural_region_name=null,crop_code=null,product_type=null}={}){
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
  catalog_version:GEOX_PRODUCTION_KNOWLEDGE_CATALOG_VERSION,country_code:country,agricultural_region_code,agricultural_region_name,crop_code,product_type,region_source:country==='NL'?{...CBS_AGRICULTURAL_REGIONS,source_manifest_sha256:CBS_REGION_HASH}:null,
  routing_semantics:'COUNTRY_CODE_DERIVED_FROM_EXACT_FIELD_POLYGON_AGRICULTURAL_REGION_OVERLAY_NOT_MANAGER_COORDINATE_ENTRY',
  routes,
  excluded_sources:[{...WUR_HANDBOOK,source_manifest_sha256:WUR_HASH}],
  source_artifact_status:'SOURCE_URL_AND_EDITION_PINNED_RAW_BYTES_NOT_RETAINED',
  scientific_qualification:'NOT_ESTABLISHED',action_authority:false,production_eligible:false
 };
 return {...result,catalog_sha256:digest(result)};
}

export function resolveGeoxNminMethodProfileV1(method_code){
 const profile=CBGV.domains.nitrogen.method_profiles.find(x=>x.code===method_code);
 return profile?{...profile,profile_sha256:digest(profile)}:null;
}
const geometryPolygons=g=>{
 if(!g||!['Polygon','MultiPolygon'].includes(g.type)||!Array.isArray(g.coordinates))return null;
 const polys=g.type==='Polygon'?[g.coordinates]:g.coordinates;
 if(!polys.length)return null;
 for(const poly of polys){
  if(!Array.isArray(poly)||!poly.length)return null;
  for(const ring of poly){
   if(!Array.isArray(ring)||ring.length<4||!ring.every(p=>Array.isArray(p)&&p.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&p[0]>=-180&&p[0]<=180&&p[1]>=-90&&p[1]<=90))return null;
   if(ring[0][0]!==ring[ring.length-1][0]||ring[0][1]!==ring[ring.length-1][1])return null;
  }
 }
 return polys;
};
const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const onSegment=(a,b,p)=>Math.abs(orient(a,b,p))<1e-10&&p[0]>=Math.min(a[0],b[0])-1e-10&&p[0]<=Math.max(a[0],b[0])+1e-10&&p[1]>=Math.min(a[1],b[1])-1e-10&&p[1]<=Math.max(a[1],b[1])+1e-10;
const segmentsIntersect=(a,b,c,d)=>{
 const o1=orient(a,b,c),o2=orient(a,b,d),o3=orient(c,d,a),o4=orient(c,d,b);
 if(Math.abs(o1)<1e-10&&onSegment(a,b,c)||Math.abs(o2)<1e-10&&onSegment(a,b,d)||Math.abs(o3)<1e-10&&onSegment(c,d,a)||Math.abs(o4)<1e-10&&onSegment(c,d,b))return true;
 return (o1>0)!==(o2>0)&&(o3>0)!==(o4>0);
};
const pointInRing=(p,ring)=>{
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const a=ring[j],b=ring[i];if(onSegment(a,b,p))return 0;
  if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;
 }
 return inside?1:-1;
};
const pointInPolygons=(p,polys)=>{
 for(const poly of polys){
  const outer=pointInRing(p,poly[0]);if(outer===0)return 0;if(outer!==1)continue;
  let inHole=false;
  for(const hole of poly.slice(1)){const h=pointInRing(p,hole);if(h===0)return 0;if(h===1){inHole=true;break;}}
  if(!inHole)return 1;
 }
 return -1;
};
const allRings=polys=>polys.flatMap(poly=>poly);
const fullyContained=(fieldPolys,regionPolys)=>{
 const regionRings=allRings(regionPolys);
 for(const poly of fieldPolys)for(const ring of poly)for(let i=0;i<ring.length-1;i++){
  if(pointInPolygons(ring[i],regionPolys)!==1)return false;
  const a=ring[i],b=ring[i+1];
  for(const rr of regionRings)for(let j=0;j<rr.length-1;j++)if(segmentsIntersect(a,b,rr[j],rr[j+1]))return false;
 }
 for(const poly of regionPolys)for(const hole of poly.slice(1))for(const p of hole.slice(0,-1))
  for(const fieldPoly of fieldPolys)if(pointInRing(p,fieldPoly[0])===1)return false;
 return true;
};
export function resolveGeoxAgriculturalRegionV1({field_geometry,boundary_sha256,features,dataset_updated_at,retrieved_at}={}){
 const unresolved=reason=>({status:'NOT_RESOLVED',reason,country_code:null,agricultural_region_code:null,agricultural_region_name:null,source_id:CBS_AGRICULTURAL_REGIONS.id,source_version:CBS_AGRICULTURAL_REGIONS.version,source_url:CBS_AGRICULTURAL_REGIONS.url,source_license:CBS_AGRICULTURAL_REGIONS.license,source_manifest_sha256:CBS_REGION_HASH,source_content_sha256:null,boundary_sha256:boundary_sha256??null,spatial_relation:'NOT_ESTABLISHED',scientific_qualification:'NOT_ESTABLISHED',action_authority:false});
 const field=geometryPolygons(field_geometry);
 if(!field||!/^[a-f0-9]{64}$/.test(boundary_sha256??''))return unresolved('FIELD_BOUNDARY_INVALID_OR_MISSING');
 if(!Array.isArray(features)||!features.length||features.length>1000)return unresolved('CBS_AGRICULTURAL_REGION_FEATURES_UNAVAILABLE');
 if(typeof dataset_updated_at!=='string'||!Number.isFinite(Date.parse(dataset_updated_at))||typeof retrieved_at!=='string'||!Number.isFinite(Date.parse(retrieved_at)))return unresolved('CBS_AGRICULTURAL_REGION_SOURCE_METADATA_INVALID');
 const candidates=features.filter(f=>f?.type==='Feature'&&String(f.properties?.jaarcode)==='2026'&&f.properties?.rubriek==='landbouwgebied'&&/^LB\d{4}$/.test(f.properties?.statcode??'')&&typeof f.properties?.statnaam==='string'&&geometryPolygons(f.geometry));
 if(!candidates.length)return unresolved('CBS_2026_AGRICULTURAL_REGION_NOT_AVAILABLE');
 const matches=candidates.filter(f=>fullyContained(field,geometryPolygons(f.geometry)));
 if(matches.length!==1)return unresolved(matches.length?'FIELD_BOUNDARY_INTERSECTS_MULTIPLE_AGRICULTURAL_REGIONS':'NO_SINGLE_AGRICULTURAL_REGION_CONTAINS_FIELD');
 const f=matches[0],props={statcode:f.properties.statcode,statnaam:f.properties.statnaam,jaarcode:String(f.properties.jaarcode),rubriek:f.properties.rubriek};
 const source_content_sha256=digest({properties:props,geometry:f.geometry});
 const body={status:'MATCHED',country_code:'NL',agricultural_region_code:props.statcode,agricultural_region_name:props.statnaam,source_id:CBS_AGRICULTURAL_REGIONS.id,source_version:CBS_AGRICULTURAL_REGIONS.version,source_url:CBS_AGRICULTURAL_REGIONS.url,source_license:CBS_AGRICULTURAL_REGIONS.license,source_updated_at:dataset_updated_at,retrieved_at,source_manifest_sha256:CBS_REGION_HASH,source_content_sha256,boundary_sha256,spatial_relation:'FIELD_POLYGON_FULLY_CONTAINED_IN_ONE_AGRICULTURAL_REGION',geometry_semantics:CBS_AGRICULTURAL_REGIONS.geometry_semantics,scientific_qualification:'NOT_ESTABLISHED',action_authority:false};
 return {...body,resolution_sha256:digest(body)};
}
