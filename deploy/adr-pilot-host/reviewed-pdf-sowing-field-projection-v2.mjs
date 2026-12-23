// Narrow native TEST_ONLY bridge for separately qualified, source-faithful PDF
// parameters. Does not modify the structured BYTE_RANGE bridge or qualify data.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {sameAuthorityRef} from '../../packages/contracts/src/authority.mjs';
import {SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {validateQualifiedKnowledgeAuthority} from '../../packages/knowledge-registry/src/qualified-authority.mjs';
import {evaluateRightsReadOnly} from '../../packages/rights-authority/src/index.mjs';

const USE='CUSTOMER_INTERNAL_TEST_ONLY_SOWING_REFERENCE';
export const PDF_SOWING_FIELD_USES_V2=Object.freeze({
 density:'CUSTOMER_INTERNAL_TEST_ONLY_SOWING_PDF_DENSITY',depth_cm:'CUSTOMER_INTERNAL_TEST_ONLY_SOWING_PDF_DEPTH'
});
const scopeKeys=['tenant_id','project_id','group_id','field_id'];
const context={
 'document.region.country':['Region','JURISDICTION_ECONOMIC','region'],
 'crop.code':['Crop','BIOLOGICAL','crop_code'],
 'document.product.type':['Product','BIOLOGICAL','product_type'],
 'document.variety.name':['Variety','BIOLOGICAL','variety_name'],
 'document.season.start':['Season start','MANAGEMENT','season_start_date'],
 'document.season.end':['Season end','MANAGEMENT','season_end_date'],
 'document.sowing.method':['Sowing method','OPERATIONAL','sowing_method'],
 'document.soil.texture':['Soil texture','ENVIRONMENTAL','soil_texture'],
 'document.soil.drying.anchorage.risk':['High drying and anchorage risk','ENVIRONMENTAL','high_drying_and_anchorage_risk']
};
const token=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
const keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const scopeEq=(a,b)=>scopeKeys.every(k=>token(a?.[k])&&a[k]===b?.[k]);
const date=(v,len)=>typeof v==='string'&&v.length===len&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,len)===v;
const stable=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
const digest=v=>createHash('sha256').update(stable(v)).digest('hex');
const fail=code=>{throw Object.assign(Error(code),{code});};
const range=(pair,min,max)=>pair.every(x=>Number.isFinite(x)&&x>=min&&x<=max)&&pair[0]<=pair[1];
const textHash=t=>sourceContentHash(Buffer.from(t,'utf8'));
const agreed=v=>v?.region==='NL'&&v.crop_code==='CORN'&&v.product_type==='GRAIN_MAIZE'&&
 typeof v.variety_name==='string'&&v.variety_name.trim()===v.variety_name&&v.variety_name.length>0&&v.variety_name.length<=256&&
 date(v.season_start_date,10)&&date(v.season_end_date,10)&&v.season_start_date<=v.season_end_date&&
 ['HEAVY_CLAY_LOAM','LIGHT_SAND_LOESS'].includes(v.soil_texture)&&
 (v.soil_texture==='HEAVY_CLAY_LOAM'?v.high_drying_and_anchorage_risk===null:typeof v.high_drying_and_anchorage_risk==='boolean');
function pdfPages(bytes){
 const pages=new Map();
 return page=>{
  if(!pages.has(page)){
   if(pages.size>=3)fail('PDF_SOWING_LOCATOR_PAGE_LIMIT');
   let out;
   try{out=execFileSync('/usr/bin/pdftotext',['-enc','UTF-8','-raw','-f',String(page),'-l',String(page),'-','-'],{
    input:bytes,timeout:4000,maxBuffer:32000,encoding:'utf8',env:{LANG:'C.UTF-8'}});}
   catch{fail('PDF_SOWING_LOCATOR_UNVERIFIED');}
   const frames=out.split('\f');
   if(frames.length!==2||frames[1].trim())fail('PDF_SOWING_LOCATOR_UNVERIFIED');
   const lines=frames[0].split(/\r?\n/).map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean);
   pages.set(page,{lines,text:lines.join(' ')});
  }
  return pages.get(page);
 };
}
function evidence(locator,readPage){
 const c=locator?.coordinates;
 if(locator?.kind!=='DOCUMENT_COORDINATE'||locator.scheme!=='PDF_PAGE_TEXT_V1'||!Number.isSafeInteger(c?.page)||c.page<1||c.page>80||
    c.normalizer!=='PDFTOTEXT_RAW_UTF8_NORM_SPACE_V1'||c.offsetUnit!=='UTF16_CODE_UNIT'||!Number.isSafeInteger(c.start)||c.start<0||
    typeof c.evidenceText!=='string'||!c.evidenceText.length||c.evidenceText.length>300||c.endExclusive!==c.start+c.evidenceText.length)
  fail('PDF_SOWING_LOCATOR_UNVERIFIED');
 const {lines,text}=readPage(c.page);
 // Whole matching source line only; partial/sliced assertions cannot erase qualifiers.
 let offset=0,exactLine=false;
 for(const line of lines){if(offset===c.start&&line===c.evidenceText)exactLine=true;offset+=line.length+1;}
 if(!exactLine||c.pageTextHash!==textHash(text)||locator.evidenceHash!==textHash(c.evidenceText))fail('PDF_SOWING_LOCATOR_UNVERIFIED');
 return c.evidenceText;
}
function reviewedContext(families,readPage){
 const out={};
 for(const [family,record] of Object.entries(families??{})){
  if(record.status==='NOT_REPORTED'&&record.dimensions?.length===0)continue;
  if(record.status!=='REPORTED'||!Array.isArray(record.dimensions))fail('PDF_SOWING_CONTEXT_INCOMPLETE');
  for(const d of record.dimensions){
   const rule=Object.hasOwn(context,d.semanticId)?context[d.semanticId]:null;
   if(!rule||rule[1]!==family||Object.hasOwn(out,rule[2])||d.value?.type!=='CATEGORY')fail('PDF_SOWING_CONTEXT_INCOMPLETE');
   const line=evidence(d.sourceLocator,readPage),value=d.value.category;
   if(line!==rule[0]+': '+value)fail('PDF_SOWING_CONTEXT_INCOMPLETE');
   out[rule[2]]=rule[2]!=='high_drying_and_anchorage_risk'?value:value==='NOT_APPLICABLE'?null:value==='YES'?true:value==='NO'?false:undefined;
  }
 }
 if(!keys(out,Object.values(context).map(x=>x[2]))||!agreed(out)||out.sowing_method!=='PRECISION_PLANTING')fail('PDF_SOWING_CONTEXT_INCOMPLETE');
 return out;
}
function parameter(field,line){
 if(field==='density'){
  const m=/^(Sown seeds|Established plants) per hectare: ([1-9][0-9]{0,6}) to ([1-9][0-9]{0,6})$/.exec(line);
  const pair=m?[Number(m[2]),Number(m[3])]:[];
  if(!m||!range(pair,1,1000000))fail('PDF_SOWING_PARAMETER_NOT_SUPPORTED');
  return {basis:m[1]==='Sown seeds'?'SOWN_SEEDS_PER_HA':'ESTABLISHED_PLANTS_PER_HA',range:pair};
 }
 const m=/^Planting depth: ([0-9]{1,2}(?:\.[0-9]{1,2})?) to ([0-9]{1,2}(?:\.[0-9]{1,2})?) cm$/.exec(line);
 const pair=m?[Number(m[1]),Number(m[2])]:[];
 if(!m||!range(pair,.1,30))fail('PDF_SOWING_PARAMETER_NOT_SUPPORTED');
 return pair;
}

export function createReviewedPdfSowingFieldProjectionV2({testOnly,ledger,artifactStore,authenticateCustomer,resolveFieldSelection,dynamicReadback,clock=Date.now}={}){
 if(testOnly!==true||typeof authenticateCustomer!=='function'||typeof resolveFieldSelection!=='function'||typeof clock!=='function'||
    typeof artifactStore?.getForScope!=='function'||typeof artifactStore?.putForScope!=='function')fail('PDF_SOWING_TRUSTED_PORTS_REQUIRED');
 const registry=new SourceRegistry({ledger,artifactStore});
 return Object.freeze({project(session,request){
  if(!keys(request,['scope','season_id'])||!keys(request.scope,scopeKeys)||!scopeEq(request.scope,request.scope)||!token(request.season_id))
    fail('PDF_SOWING_REQUEST_INVALID');
  function selection(){
   const actor=authenticateCustomer(session),ms=clock();
   if(actor?.type!=='USER'||!token(actor.principalId)||!token(actor.organizationId)||actor.tenantId!==request.scope.tenant_id||
      !Number.isSafeInteger(ms)||ms<0||ms>253402300799999)fail('PDF_SOWING_FIELD_SELECTION_DENIED');
   const now=new Date(ms).toISOString();
   const a=resolveFieldSelection({actor,scope:request.scope,season_id:request.season_id,usage:USE,at:now});
   if(a?.status!=='ACTIVE'||a.usage!==USE||a.principalId!==actor.principalId||a.organizationId!==actor.organizationId||
    !scopeEq(a.scope,request.scope)||a.season_id!==request.season_id||!date(a.valid_from,24)||!date(a.valid_until,24)||
    !date(a.issued_at,24)||a.valid_from>now||a.valid_until<=now||a.issued_at<a.valid_from||a.issued_at>now||
    !token(a.field_grant_ref)||!token(a.field_version_ref)||!token(a.season_version_ref)||!/^[a-f0-9]{64}$/.test(a.boundary_sha256??'')||a.jurisdiction!=='NL'||
    !keys(a.fields,['density','depth_cm'])||a.sowing_method!=='PRECISION_PLANTING'||
    !keys(a.saved,Object.values(context).map(x=>x[2]).filter(x=>x!=='sowing_method')))fail('PDF_SOWING_FIELD_SELECTION_DENIED');
   return {actor,a:structuredClone(a),now};
  }
  const {actor,a,now}=selection();
  const original=registry.resolveArtifact(a.originalRef),o=original.semanticPayload;
  if(o.mediaType!=='application/pdf'||o.byteLength<5||o.byteLength>2*1024*1024)fail('PDF_SOWING_EXACT_ORIGINAL_REQUIRED');
  const checkOrigin=at=>{
   if(typeof o.materializationIdentity==='string'&&/^private-pdf-[a-f0-9]{64}$/.test(o.materializationIdentity)){
    const g=dynamicReadback?.mode==='TEST_ONLY'&&typeof dynamicReadback.resolveOriginalAdmission==='function'?dynamicReadback.resolveOriginalAdmission({ledger,artifactStore,actor,slotId:o.materializationIdentity,fieldId:a.scope.field_id,operation:'READBACK_ORIGINAL',at}):null;
    if(!g||g.originalHash!==o.contentHash||!sameAuthorityRef(g.sourceRef,o.sourceRef)||g.artifactId!==original.ref.logicalId||g.artifactVersion!==original.ref.version)fail('PDF_SOWING_DYNAMIC_ORIGIN_NOT_CURRENT');
   }
  };
  checkOrigin(now);

  const fieldRefs={},values={},pages={};
  const quantities={};
  for(const [field,use] of Object.entries(PDF_SOWING_FIELD_USES_V2)){
   if(!keys(a.fields[field],['qualifiedKnowledgeRef']))fail('PDF_SOWING_CONTEXT_INCOMPLETE');
   const q=validateQualifiedKnowledgeAuthority({ledger,qualifiedKnowledgeRef:a.fields[field].qualifiedKnowledgeRef,requiredUseTarget:{use},allowHistorical:false});
   const native=q.decisions.find(d=>d.semanticPayload.qualificationTarget.use===use&&d.semanticPayload.disposition==='QUALIFY_USE');
   if(!native||!isDeepStrictEqual(native.semanticPayload.qualificationTarget,{use})||
     ['limitations','semanticPreconditions','effectModifiers','transportConstraints'].some(k=>!Array.isArray(native.semanticPayload[k])||native.semanticPayload[k].length)||
     ledger.lineageFor(native.ref).some(x=>x.relation==='supersedes'&&sameAuthorityRef(x.to,native.ref)))fail('PDF_SOWING_UNSUPPORTED_QUALIFICATION');
   const owner=q.source.semanticPayload.ownership,c=q.claim.semanticPayload,s=q.sourceContext.semanticPayload;
   if(owner?.organizationId!==actor.organizationId||owner.tenantId!==actor.tenantId||!sameAuthorityRef(q.source.ref,o.sourceRef)||
     c.claimType!=='PARAMETER'||!sameAuthorityRef(c.sourceArtifactRef,original.ref)||!sameAuthorityRef(s.sourceArtifactRef,original.ref)||
     c.sourceArtifactContentHash!==o.contentHash||s.sourceArtifactContentHash!==o.contentHash)fail('PDF_SOWING_EXACT_ORIGINAL_REQUIRED');
   fieldRefs[field]={qualifiedKnowledgeRef:q.knowledge.ref,reviewRef:q.review.ref,claimRef:q.claim.ref,locator_sha256:digest(c.sourceLocator)};
   quantities[field]={c,s};
  }
  if(sameAuthorityRef(fieldRefs.density.claimRef,fieldRefs.depth_cm.claimRef))fail('PDF_SOWING_DISTINCT_PARAMETER_REQUIRED');
  const checkRights=at=>{
   for(const operation of ['READ_FOR_EXTRACTION','EXTRACT_CLAIM','RETAIN_DERIVED'])evaluateRightsReadOnly({
    ledger,rightsPolicyRef:a.rightsPolicyRef,subjectRef:original.ref,actor,evaluatorPrincipal:a.rightsEvaluator,
    operation,purpose:USE,jurisdiction:a.jurisdiction,evaluatedAt:at,enforceableObligations:[]});
  };
  checkRights(now);
  const bytes=registry.readArtifactBytes(original.ref);
  if(sourceContentHash(bytes)!==o.contentHash||!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))fail('PDF_SOWING_EXACT_ORIGINAL_REQUIRED');
  const readPage=pdfPages(bytes);
  for(const [field,{c,s}] of Object.entries(quantities)){
   const line=evidence(c.sourceLocator,readPage);
   if(line!==c.assertion)fail('PDF_SOWING_LOCATOR_UNVERIFIED');
   if(!isDeepStrictEqual(reviewedContext(s.contextFamilies,readPage),{...a.saved,sowing_method:a.sowing_method}))fail('PDF_SOWING_FIELD_CONTEXT_MISMATCH');
   values[field]=parameter(field,line);
   pages[field]=c.sourceLocator.coordinates.page;
  }
  const after=selection();
  if(!isDeepStrictEqual(after.a,a)||!isDeepStrictEqual(after.actor,actor))fail('PDF_SOWING_FIELD_SELECTION_DENIED');
  checkOrigin(after.now);checkRights(after.now);
  const common={schema:'GEOX_REVIEWED_PDF_SOWING_CHAIN_V2',originalRef:original.ref,fields:fieldRefs};
  const raw={schema:'GEOX_REVIEWED_CUSTOMER_SOWING_V1',scope:{...a.scope},season_id:a.season_id,issued_at:a.issued_at,
   fact_id:'k04-pdf-sowing-'+digest({common,scope:a.scope,season:a.season_id,grant:a.field_grant_ref,boundary:a.boundary_sha256,fieldVersion:a.field_version_ref,seasonVersion:a.season_version_ref,sowingMethod:a.sowing_method}),
   review_ref:'adr-k03-pdf-pair:'+digest(common.fields),original_sha256:o.contentHash.slice(7),source_id:o.sourceRef.logicalId,
   source_version:o.sourceRef.version,source_locator:'pdf-page:'+pages.density+':'+pages.depth_cm,...a.saved,density:values.density,depth_cm:values.depth_cm};
  const reviewed_reference={...raw,content_sha256:digest(raw)};
  return {reviewed_reference,reviewed_reference_pin:{role:'sowing.reviewed_reference',ref:raw.fact_id,sha256:reviewed_reference.content_sha256},
   common,field_grant_ref:a.field_grant_ref,boundary_sha256:a.boundary_sha256};
 }});
}

// Shared bounded PDF-byte/page verification; does not transfer sowing applicability.
export {pdfPages as readReviewedPdfPagesV1,evidence as verifyReviewedPdfWholeLineV1};
