// Distribution label only. This bridge cannot provide soil observations,
// nutrient demand, stock/committed inputs, an actual use, or field advice.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {sameAuthorityRef} from '../../packages/contracts/src/authority.mjs';
import {SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {validateQualifiedKnowledgeAuthority} from '../../packages/knowledge-registry/src/qualified-authority.mjs';
import {evaluateRightsReadOnly} from '../../packages/rights-authority/src/index.mjs';
import {readReviewedPdfPagesV1,verifyReviewedPdfWholeLineV1} from './reviewed-pdf-sowing-field-projection-v2.mjs';

export const REVIEWED_PDF_PHOSPHORUS_LABEL_USE_V1='CUSTOMER_INTERNAL_TEST_ONLY_P_FERTILIZER_LABEL';
const use=REVIEWED_PDF_PHOSPHORUS_LABEL_USE_V1;
const fieldKeys=['tenant_id','project_id','group_id','field_id'];
const token=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
const time=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const keys=(v,list)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===list.length&&list.every(x=>Object.hasOwn(v,x));
const matchScope=(a,b)=>fieldKeys.every(k=>token(a?.[k])&&a[k]===b?.[k]);
const stable=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
const digest=v=>createHash('sha256').update(stable(v)).digest('hex');
const fail=code=>{throw Object.assign(Error(code),{code});};
const assertProduct=p=>keys(p,['product_label','label_version','product_fact_id'])&&
 typeof p.product_label==='string'&&p.product_label===p.product_label.trim()&&p.product_label.length>=1&&p.product_label.length<=96&&
 token(p.label_version)&&token(p.product_fact_id);
function readLabel(line){
 // This narrow admitted label form is an ingredient identity, not a dose or
 // field method statement. Other wording/combinations remain unsupported.
 const m=/^Mineral single phosphorus fertilizer label: ([^;]+); label version: ([A-Za-z0-9][A-Za-z0-9._:-]{0,127}); market: NL; N: 0%; P2O5: ([0-9]{1,3}(?:\.[0-9]{1,2})?)%; K2O: 0%$/.exec(line);
 if(!m||!(Number(m[3])>0&&Number(m[3])<=100))fail('PDF_P_LABEL_UNSUPPORTED_DECLARATION');
 return {product_label:m[1],label_version:m[2],n_mass_pct:0,p2o5_mass_pct:Number(m[3]),k2o_mass_pct:0};
}

export function createReviewedPdfPhosphorusLabelProjectionV1({testOnly,ledger,artifactStore,authenticateCustomer,resolveFieldSelection,dynamicReadback,clock=Date.now}={}){
 if(testOnly!==true||typeof authenticateCustomer!=='function'||typeof resolveFieldSelection!=='function'||typeof clock!=='function'||
   typeof artifactStore?.getForScope!=='function'||typeof artifactStore?.putForScope!=='function')fail('PDF_P_LABEL_TRUSTED_PORTS_REQUIRED');
 const registry=new SourceRegistry({ledger,artifactStore});
 return Object.freeze({project(session,request){
  if(!keys(request,['scope','season_id','program_fact_id'])||!keys(request.scope,fieldKeys)||!matchScope(request.scope,request.scope)||
     !token(request.season_id)||!token(request.program_fact_id))fail('PDF_P_LABEL_REQUEST_INVALID');
  function selection(){
   const actor=authenticateCustomer(session),ms=clock();
   if(actor?.type!=='USER'||!token(actor.principalId)||!token(actor.organizationId)||actor.tenantId!==request.scope.tenant_id||
      !Number.isSafeInteger(ms)||ms<0||ms>253402300799999)fail('PDF_P_LABEL_SELECTION_DENIED');
   const now=new Date(ms).toISOString();
   const grant=resolveFieldSelection({actor,scope:request.scope,season_id:request.season_id,program_fact_id:request.program_fact_id,usage:use,at:now});
   if(grant?.status!=='ACTIVE'||grant.usage!==use||grant.principalId!==actor.principalId||grant.organizationId!==actor.organizationId||
      !matchScope(grant.scope,request.scope)||grant.season_id!==request.season_id||grant.program_fact_id!==request.program_fact_id||
      !time(grant.valid_from)||!time(grant.valid_until)||!time(grant.issued_at)||grant.valid_from>now||grant.valid_until<=now||
      grant.issued_at<grant.valid_from||grant.issued_at>now||grant.jurisdiction!=='NL'||!token(grant.field_grant_ref)||
      !token(grant.field_version_ref)||!token(grant.season_version_ref)||!/^[a-f0-9]{64}$/.test(grant.boundary_sha256??'')||
      !assertProduct(grant.selected_product))fail('PDF_P_LABEL_SELECTION_DENIED');
   return {actor,grant:structuredClone(grant),now};
  }
  const {actor,grant:g,now}=selection();
  const original=registry.resolveArtifact(g.originalRef),o=original.semanticPayload;
  const q=validateQualifiedKnowledgeAuthority({ledger,qualifiedKnowledgeRef:g.qualifiedKnowledgeRef,requiredUseTarget:{use},allowHistorical:false});
  const d=q.decisions.find(x=>x.semanticPayload.qualificationTarget.use===use&&x.semanticPayload.disposition==='QUALIFY_USE');
  if(!d||!isDeepStrictEqual(d.semanticPayload.qualificationTarget,{use})||
     ['limitations','semanticPreconditions','effectModifiers','transportConstraints'].some(k=>!Array.isArray(d.semanticPayload[k])||d.semanticPayload[k].length)||
     ledger.lineageFor(d.ref).some(x=>x.relation==='supersedes'&&sameAuthorityRef(x.to,d.ref)))fail('PDF_P_LABEL_QUALIFICATION_UNSUPPORTED');
  const owner=q.source.semanticPayload.ownership,c=q.claim.semanticPayload,s=q.sourceContext.semanticPayload;
  if(owner?.organizationId!==actor.organizationId||owner.tenantId!==actor.tenantId||o.mediaType!=='application/pdf'||
    o.byteLength<5||o.byteLength>2*1024*1024||c.claimType!=='PARAMETER'||!sameAuthorityRef(q.source.ref,o.sourceRef)||
    !sameAuthorityRef(c.sourceArtifactRef,original.ref)||!sameAuthorityRef(s.sourceArtifactRef,original.ref)||
    c.sourceArtifactContentHash!==o.contentHash||s.sourceArtifactContentHash!==o.contentHash)fail('PDF_P_LABEL_ORIGINAL_UNVERIFIED');
  const checkOrigin=at=>{
   if(typeof o.materializationIdentity==='string'&&/^private-pdf-[a-f0-9]{64}$/.test(o.materializationIdentity)){
    const r=dynamicReadback?.mode==='TEST_ONLY'&&typeof dynamicReadback.resolveOriginalAdmission==='function'?dynamicReadback.resolveOriginalAdmission({ledger,artifactStore,actor,slotId:o.materializationIdentity,fieldId:g.scope.field_id,operation:'READBACK_ORIGINAL',at}):null;
    if(!r||r.originalHash!==o.contentHash||!sameAuthorityRef(r.sourceRef,o.sourceRef)||r.artifactId!==original.ref.logicalId||r.artifactVersion!==original.ref.version)fail('PDF_P_LABEL_DYNAMIC_ORIGIN_NOT_CURRENT');
   }
  };
  const checkRights=at=>{
   for(const operation of ['READ_FOR_EXTRACTION','EXTRACT_CLAIM','RETAIN_DERIVED'])evaluateRightsReadOnly({ledger,
    rightsPolicyRef:g.rightsPolicyRef,subjectRef:original.ref,actor,evaluatorPrincipal:g.rightsEvaluator,
    operation,purpose:use,jurisdiction:g.jurisdiction,evaluatedAt:at,enforceableObligations:[]});
  };
  checkOrigin(now);checkRights(now);
  const bytes=registry.readArtifactBytes(original.ref);
  if(sourceContentHash(bytes)!==o.contentHash||!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))fail('PDF_P_LABEL_ORIGINAL_UNVERIFIED');
  let line;
  try{line=verifyReviewedPdfWholeLineV1(c.sourceLocator,readReviewedPdfPagesV1(bytes));}catch{fail('PDF_P_LABEL_ORIGINAL_UNVERIFIED');}
  if(line!==c.assertion)fail('PDF_P_LABEL_ORIGINAL_UNVERIFIED');
  const p=readLabel(line);
  if(!assertProduct({...g.selected_product,product_label:p.product_label,label_version:p.label_version})||
      p.product_label!==g.selected_product.product_label||p.label_version!==g.selected_product.label_version)
   fail('PDF_P_LABEL_PRODUCT_MISMATCH');
  const after=selection();
  if(!isDeepStrictEqual(after.grant,g)||!isDeepStrictEqual(after.actor,actor))fail('PDF_P_LABEL_SELECTION_DENIED');
  checkOrigin(after.now);checkRights(after.now);
  const common={schema:'GEOX_REVIEWED_PDF_PHOSPHORUS_LABEL_CHAIN_V1',originalRef:original.ref,claimRef:q.claim.ref,
   qualifiedKnowledgeRef:q.knowledge.ref,reviewRef:q.review.ref,locator_sha256:digest(c.sourceLocator)};
  const raw={scope:{...g.scope},season_id:g.season_id,issued_at:g.issued_at,
   fact_id:'k04-pdf-phosphorus-label-'+digest({common,scope:g.scope,season:g.season_id,program:g.program_fact_id,
    field:g.field_version_ref,fieldGrant:g.field_grant_ref,boundary:g.boundary_sha256,seasonVersion:g.season_version_ref,product:g.selected_product}),
   product_label:p.product_label,p2o5_mass_pct:p.p2o5_mass_pct,n_mass_pct:0,k2o_mass_pct:0};
  const p_fertilizer={...raw,content_sha256:digest(raw)};
  return {p_fertilizer,pin:{role:'phosphorus_potassium.p_fertilizer',ref:raw.fact_id,sha256:p_fertilizer.content_sha256},common,
   program_fact_id:g.program_fact_id,field_grant_ref:g.field_grant_ref,boundary_sha256:g.boundary_sha256,
   product_fact_id:g.selected_product.product_fact_id,label_version:p.label_version,science_use:'LABEL_IDENTITY_ONLY_NOT_APPLICATION_AUTHORITY'};
 }});
}
