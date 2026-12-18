// Native TEST_ONLY host composition; integrations use the host, not authority imports.
// Unmounted TEST_ONLY bridge. Reviewed structured originals only, no text/PDF
// interpretation, authority issuance, route registration or bundle publication.
import { createHash } from 'node:crypto';
import { sameAuthorityRef } from '../../packages/contracts/src/authority.mjs';
import { SourceRegistry, sourceContentHash } from '../../packages/source-registry/src/index.mjs';
import { validateQualifiedKnowledgeAuthority } from '../../packages/knowledge-registry/src/qualified-authority.mjs';
import { evaluateRightsReadOnly } from '../../packages/rights-authority/src/index.mjs';

const USAGE='CUSTOMER_INTERNAL_TEST_ONLY_SOWING_REFERENCE';
const fieldKeys=['tenant_id','project_id','group_id','field_id'];
const claimKeys=['schema','region','crop_code','product_type','variety_name','season_start_date','season_end_date','soil_texture','high_drying_and_anchorage_risk','density','depth_cm'];
const scopeEq=(l,r)=>fieldKeys.every(k=>l?.[k]===r?.[k]&&token(l[k]));
const keys=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const token=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
const txt=(v,n)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=n;
const date=(v,len)=>typeof v==='string'&&v.length===len&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,len)===v;
const stable=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
const digest=v=>createHash('sha256').update(stable(v)).digest('hex');
const range=(v,min,max,integer=false)=>Array.isArray(v)&&v.length===2&&v.every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max&&(!integer||Number.isSafeInteger(x)))&&v[0]<=v[1];
const fail=code=>{throw Object.assign(new Error(code),{code});};

export function createReviewedSowingFieldProjectionV1({ledger,artifactStore,authenticateCustomer,resolveFieldSelection,clock=Date.now}={}){
 if(typeof artifactStore?.putForScope!=='function'||typeof artifactStore?.getForScope!=='function'||typeof authenticateCustomer!=='function'||typeof resolveFieldSelection!=='function'||typeof clock!=='function')fail('SOWING_PROJECTION_TRUSTED_PORTS_REQUIRED');
 const registry=new SourceRegistry({ledger,artifactStore});
 return Object.freeze({
  project(session, request){
   if(!keys(request,['scope','season_id'])||!keys(request.scope,fieldKeys)||!scopeEq(request.scope,request.scope)||!token(request.season_id))fail('SOWING_PROJECTION_REQUEST_INVALID');
   const actor=authenticateCustomer(session);
   if(!actor||actor.type!=='USER'||!token(actor.organizationId)||actor.tenantId!==request.scope.tenant_id||!token(actor.principalId))fail('SOWING_PROJECTION_FIELD_SELECTION_DENIED');
   const ms=clock();if(!Number.isSafeInteger(ms)||ms<0||ms>253402300799999)fail('SOWING_PROJECTION_CLOCK_INVALID');
   const now=new Date(ms).toISOString();
   // This trusted port resolves both a live exact field grant and actual saved
   // field/season/seed facts. Neither field applicability nor rights come from upload.
   const a=resolveFieldSelection({actor,scope:request.scope,season_id:request.season_id,usage:USAGE,at:now});
   if(!a||a.status!=='ACTIVE'||a.usage!==USAGE||a.principalId!==actor.principalId||a.organizationId!==actor.organizationId
    ||!scopeEq(a.scope,request.scope)||a.season_id!==request.season_id||!date(a.valid_from,24)||!date(a.valid_until,24)
    ||a.valid_from>now||a.valid_until<=now||!date(a.issued_at,24)||a.issued_at<a.valid_from||a.issued_at>now||!token(a.field_grant_ref)||typeof a.boundary_sha256!=='string'||!/^[a-f0-9]{64}$/.test(a.boundary_sha256)||!token(a.jurisdiction))fail('SOWING_PROJECTION_FIELD_SELECTION_DENIED');
   const q=validateQualifiedKnowledgeAuthority({ledger,qualifiedKnowledgeRef:a.qualifiedKnowledgeRef,requiredUseTarget:{use:USAGE},allowHistorical:false});
   const native=q.decisions.find(x=>x.semanticPayload.qualificationTarget.use===USAGE&&x.semanticPayload.disposition==='QUALIFY_USE');
   if(!native||['limitations','semanticPreconditions','effectModifiers','transportConstraints'].some(k=>!Array.isArray(native.semanticPayload[k])||native.semanticPayload[k].length)
    ||ledger.lineageFor(native.ref).some(x=>x.relation==='supersedes'&&sameAuthorityRef(x.to,native.ref)))fail('SOWING_PROJECTION_UNSUPPORTED_QUALIFICATION');
   const owner=q.source.semanticPayload.ownership;
   if(owner?.organizationId!==actor.organizationId||owner.tenantId!==actor.tenantId)fail('SOWING_PROJECTION_SOURCE_SCOPE_DENIED');
   const c=q.claim.semanticPayload, l=c.sourceLocator;
   const o=registry.resolveArtifact(a.originalRef);
   if(c.claimType!=='PARAMETER'||!sameAuthorityRef(c.sourceArtifactRef,o.ref)||!sameAuthorityRef(q.sourceContext.semanticPayload.sourceArtifactRef,o.ref)
    ||!sameAuthorityRef(o.semanticPayload.sourceRef,q.source.ref)||c.sourceArtifactContentHash!==o.semanticPayload.contentHash
    ||q.sourceContext.semanticPayload.sourceArtifactContentHash!==o.semanticPayload.contentHash
    ||l?.kind!=='BYTE_RANGE'||!Number.isSafeInteger(l.start)||!Number.isSafeInteger(l.endExclusive)||l.start<0||l.endExclusive<=l.start||l.endExclusive-l.start>8192)fail('SOWING_PROJECTION_EXACT_ORIGINAL_REQUIRED');
   // Rights are independent of native scientific qualification and rechecked
   // before reading retained bytes. No implicit source-level fallback.
   for(const operation of ['READ_FOR_EXTRACTION','EXTRACT_CLAIM','RETAIN_DERIVED']){
    evaluateRightsReadOnly({ledger,rightsPolicyRef:a.rightsPolicyRef,subjectRef:o.ref,actor,evaluatorPrincipal:a.rightsEvaluator,
     operation,purpose:USAGE,jurisdiction:a.jurisdiction,evaluatedAt:now,enforceableObligations:[]});
   }
   const b=registry.readArtifactBytes(o.ref), row=b.subarray(l.start,l.endExclusive);
   if(l.endExclusive>b.length||l.byteLength!==row.length||sourceContentHash(row)!==l.evidenceHash||!row.equals(Buffer.from(c.assertion,'utf8')))fail('SOWING_PROJECTION_EXACT_ORIGINAL_REQUIRED');
   let p;try{p=JSON.parse(c.assertion);}catch{fail('SOWING_PROJECTION_UNSUPPORTED_CLAIM');}
   if(!keys(p,claimKeys)||p.schema!=='GEOX_SOWING_PARAMETER_ROW_V1'||p.region!=='NL'||p.crop_code!=='CORN'||p.product_type!=='GRAIN_MAIZE'
    ||!txt(p.variety_name,256)||!date(p.season_start_date,10)||!date(p.season_end_date,10)||p.season_start_date>p.season_end_date
    ||!['HEAVY_CLAY_LOAM','LIGHT_SAND_LOESS'].includes(p.soil_texture)
    ||(p.soil_texture==='HEAVY_CLAY_LOAM'?p.high_drying_and_anchorage_risk!==null:typeof p.high_drying_and_anchorage_risk!=='boolean')
    ||!keys(p.density,['basis','range'])||!['SOWN_SEEDS_PER_HA','ESTABLISHED_PLANTS_PER_HA'].includes(p.density.basis)
    ||!range(p.density.range,1,1000000,true)||!range(p.depth_cm,.1,30)
    ||!txt(q.source.ref.logicalId,128)||!txt(q.source.ref.version,128))fail('SOWING_PROJECTION_UNSUPPORTED_CLAIM');
   const {schema,...parameters}=p;
   if(!keys(a.saved, Object.keys(parameters).filter(k=>!['density','depth_cm'].includes(k)))||Object.entries(parameters).some(([k,v])=>!['density','depth_cm'].includes(k)&&a.saved[k]!==v))fail('SOWING_PROJECTION_FIELD_CONTEXT_MISMATCH');
   const common={originalRef:o.ref,qualifiedKnowledgeRef:q.knowledge.ref,reviewRef:q.review.ref};
   const review_ref='adr-k03:'+digest(q.review.ref);
   const scope=Object.fromEntries(fieldKeys.map(k=>[k,a.scope[k]]));
   const raw={schema:'GEOX_REVIEWED_CUSTOMER_SOWING_V1',scope,season_id:a.season_id,
    fact_id:'k04-sowing-'+digest({common,scope,season:a.season_id,grant:a.field_grant_ref,boundary:a.boundary_sha256}),issued_at:a.issued_at,
    review_ref,original_sha256:o.semanticPayload.contentHash.slice(7),source_id:q.source.ref.logicalId,
    source_version:q.source.ref.version,source_locator:'byte-range:'+l.start+':'+l.endExclusive,...parameters};
   const reviewed_reference={...raw,content_sha256:digest(raw)};
   // A point-in-time Rights check cannot mint a reusable active Owner grant.
   // Provide exact references for its independent issuance/validation only.
   return {reviewed_reference,reviewed_reference_pin:{role:'sowing.reviewed_reference',ref:raw.fact_id,sha256:reviewed_reference.content_sha256},common,field_grant_ref:a.field_grant_ref,boundary_sha256:a.boundary_sha256};
  }
 });
}
