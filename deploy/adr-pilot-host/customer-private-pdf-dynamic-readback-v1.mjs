// Replays any dynamically registered private PDF only through the original
// SourceArtifact, trusted read admission, and current independent origin proof.
import {createCustomerPrivateOriginalIntakeV1} from './customer-private-original-intake-v1.mjs';
import {sameAuthorityRef} from '../../packages/contracts/src/authority.mjs';
import {SourceRegistry} from '../../packages/source-registry/src/index.mjs';
import {evaluateRightsReadOnly} from '../../packages/rights-authority/src/index.mjs';
import {deriveRegisteredPdfIdentityV1} from './customer-private-pdf-registration-port-v1.mjs';

const PURPOSE='CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL',READ='READ_REGISTERED_SOURCE_PDF_ORIGINAL';
const DYNAMIC=/^private-pdf-([0-9a-f]{64})$/;
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const sameScope=(a,b)=>a?.organizationId===b?.organizationId&&a?.tenantId===b?.tenantId;
const fail=code=>Object.assign(Error(code),{code});
const validActor=a=>a?.type==='USER'&&[a.principalId,a.organizationId,a.tenantId].every(label);

export function createCustomerPrivatePdfDynamicReadbackV1({testOnly,state,fieldId,sourceSelections,resolveReadAdmission,isSourceProofCurrent,clock=Date.now}={}){
 if(testOnly!==true||typeof state?.withTransaction!=='function'||!label(fieldId)||!Array.isArray(sourceSelections)||
  sourceSelections.length===0||sourceSelections.length>16||!sourceSelections.every(label)||new Set(sourceSelections).size!==sourceSelections.length||
  typeof resolveReadAdmission!=='function'||typeof isSourceProofCurrent!=='function'||typeof clock!=='function')
  throw fail('PRIVATE_PDF_DYNAMIC_READ_CONFIGURATION_INVALID');
 const sources=new Set(sourceSelections);

 function currentSource({ledger,artifactStore},actor,sourceSelection,at){
  if(!validActor(actor)||!sources.has(sourceSelection))return null;
  const approval=resolveReadAdmission({actor:structuredClone(actor),fieldId,sourceSelection,operation:READ,at});
  if(approval?.status!=='ACTIVE'||approval.operation!==READ||approval.fieldId!==fieldId||approval.sourceSelection!==sourceSelection||
     approval.purpose!==PURPOSE||approval.principalId!==actor.principalId||!sameScope(approval,actor)||
     !label(approval.admissionId)||!label(approval.jurisdiction)||
     !(Date.parse(approval.validFrom)<=Date.parse(at)&&Date.parse(approval.validUntil)>Date.parse(at)))return null;
  const source=new SourceRegistry({ledger,artifactStore}).resolveSource(approval.sourceRef);
  if(!sameScope(source.semanticPayload.ownership,actor))return null;
  try{
   evaluateRightsReadOnly({ledger,rightsPolicyRef:approval.rightsPolicyRef,subjectRef:source.ref,actor,
    evaluatorPrincipal:approval.rightsEvaluator,operation:'RETAIN_FULLTEXT',purpose:PURPOSE,jurisdiction:approval.jurisdiction,
    evaluatedAt:at,enforceableObligations:[]});
  }catch(e){if(e?.code==='RIGHTS_DENIED')return null;throw e;}
  return {approval:structuredClone(approval),source};
 }

 function matchArtifact(runtime,record,actor,sourceSelection,current,at){
  const {approval,source}=current,p=record?.semanticPayload;
  if(!p||record.ref.kind!=='SourceArtifact'||p.mediaType!=='application/pdf'||!sameAuthorityRef(p.sourceRef,source.ref)||
     !/^sha256:[0-9a-f]{64}$/.test(p.contentHash)||!Number.isSafeInteger(p.byteLength)||p.byteLength<5||p.byteLength>2*1024*1024||
     p.acquisition?.method!=='CUSTOMER_PRIVATE_UPLOAD')return null;
  const {slotId,artifactId}=deriveRegisteredPdfIdentityV1({...actor,fieldId,sourceRef:source.ref,originalHash:p.contentHash});
  if(record.ref.logicalId!==artifactId||record.ref.version!=='1'||p.materializationIdentity!==slotId)return null;
  const audit=runtime.ledger.auditFor(record.ref).find(a=>a.eventId?.startsWith('private-original:')&&
   a.details?.usage==='ORIGINAL_INTAKE_ONLY'&&a.details?.registrationOriginProof);
  const proof=audit?.details.registrationOriginProof;
  if(!proof||!['TRUSTED_SOURCE_PROVENANCE','AUTHORIZED_CUSTOMER_OWNER'].includes(proof.mode)||
   !label(proof.authorityId)||proof.authorityId===audit.actor?.id||audit.actor?.type!=='USER'||!label(audit.actor.id)||!label(proof.evidenceId))return null;
  if(isSourceProofCurrent({proof:structuredClone(proof),fieldId,sourceSelection,sourceRef:source.ref,originalHash:p.contentHash,
   uploader:{type:'USER',principalId:audit.actor.id,organizationId:actor.organizationId,tenantId:actor.tenantId},requestingActor:structuredClone(actor),at})!==true)return null;
  return {slotId,originalHash:p.contentHash,byteLength:p.byteLength,originalRef:record.ref,mediaType:'application/pdf',scientificUse:'NOT_GRANTED_BY_INTAKE',
   grant:{...approval,operation:'READBACK_ORIGINAL',slotId,artifactId,artifactVersion:record.ref.version,mediaType:'application/pdf',originalHash:p.contentHash}};
 }

 // Internal synchronous resolver for the existing native readback/K02 traction.
 // The caller already owns a scoped transaction; this method does not start one.
 function resolveOriginalAdmission({ledger,artifactStore,actor,slotId,fieldId:requested,operation,at}){
  const m=typeof slotId==='string'?DYNAMIC.exec(slotId):null;
  if(!m||operation!=='READBACK_ORIGINAL'||requested!==fieldId||!validActor(actor))return null;
  const ref=ledger.listVersions('SourceArtifact','private-pdf-artifact-'+m[1]).find(r=>r.version==='1');
  if(!ref)return null;
  const artifact=ledger.resolve(ref),runtime={ledger,artifactStore},matches=[];
  for(const sourceSelection of sources){
   const current=currentSource(runtime,actor,sourceSelection,at);
   if(!current)continue;
   const found=matchArtifact(runtime,artifact,actor,sourceSelection,current,at);
   if(found)matches.push(found.grant);
  }
  return matches.length===1?matches[0]:null;
 }

 // Manager-facing business status only: exact retained original, no reviewer
 // identity/reason/excerpts, no auto-select of latest and no science authority.
 function reviewStatus(ledger,originalRef,originalHash){
  const records=ledger.exportSnapshot().records,versions=records.filter(x=>x.ref.kind==='ScientificCompilationResult'&&x.semanticPayload?.outputAuthority==='PROPOSAL_ONLY'&&sameAuthorityRef(x.semanticPayload.sourceArtifactRef,originalRef)&&x.semanticPayload.sourceArtifactContentHash===originalHash);
  if(versions.length>32)throw fail('PRIVATE_PDF_DYNAMIC_LIST_LIMIT');
  let pending=0,accepted=0,rejected=0;const seen=[];
  for(const v of versions){const refs=v.semanticPayload.claimCandidateRefs;
   if(!Array.isArray(refs)||refs.length>2)throw fail('PRIVATE_PDF_DYNAMIC_REVIEW_STATUS_UNCONFIRMED');
   for(const ref of refs){if(seen.some(x=>sameAuthorityRef(x,ref)))throw fail('PRIVATE_PDF_DYNAMIC_REVIEW_STATUS_UNCONFIRMED');seen.push(ref);
    const c=ledger.resolve(ref);if(c.ref.kind!=='ClaimCandidate'||!sameAuthorityRef(c.semanticPayload.sourceArtifactRef,originalRef)||c.semanticPayload.sourceArtifactContentHash!==originalHash)throw fail('PRIVATE_PDF_DYNAMIC_REVIEW_STATUS_UNCONFIRMED');
    const decisions=records.filter(x=>x.ref.kind==='SourceFaithfulReviewDecision'&&sameAuthorityRef(x.semanticPayload.claimCandidateRef,ref));
    if(decisions.length>1)throw fail('PRIVATE_PDF_DYNAMIC_REVIEW_STATUS_UNCONFIRMED');
    if(!decisions.length)pending++;else if(decisions[0].semanticPayload.disposition==='ACCEPT_SOURCE_FAITHFUL')accepted++;else if(decisions[0].semanticPayload.disposition==='REJECT_SOURCE_FAITHFUL')rejected++;else throw fail('PRIVATE_PDF_DYNAMIC_REVIEW_STATUS_UNCONFIRMED');
   }
  }
  return {candidate_versions:versions.length,pending_count:pending,source_faithful_accepted_count:accepted,source_faithful_rejected_count:rejected,scientificUse:'NOT_GRANTED_BY_REVIEW_STATUS'};
 }
 async function listOriginals(input,includeReviewStatus=false){
  if(!input||Object.keys(input).length!==3||!Object.hasOwn(input,'actor')||!Object.hasOwn(input,'sourceSelection')||
     typeof input.assertCurrent!=='function'||!sources.has(input.sourceSelection)||!validActor(input.actor))
   throw fail('PRIVATE_PDF_DYNAMIC_READ_DENIED');
  const {assertCurrent,sourceSelection}=input,actor=structuredClone(input.actor);
  await assertCurrent();
  const items=state.withTransaction({write:false,run:runtime=>{
   const at=new Date(clock()).toISOString(),current=currentSource(runtime,actor,sourceSelection,at);
   if(!current)throw fail('PRIVATE_PDF_DYNAMIC_READ_DENIED');
   const result=[];
   for(const record of runtime.ledger.exportSnapshot().records){
    const found=matchArtifact(runtime,record,actor,sourceSelection,current,at);
    if(found){const {grant,originalRef,...meta}=found;result.push(includeReviewStatus?{...meta,reviewStatus:reviewStatus(runtime.ledger,originalRef,meta.originalHash)}:meta);}
    if(result.length>64)throw fail('PRIVATE_PDF_DYNAMIC_LIST_LIMIT');
   }
   return result.sort((a,b)=>a.slotId.localeCompare(b.slotId));
  }});
  await assertCurrent();
  return Object.freeze(items);
 }
 async function readOriginal(input){
  if(!input||Object.keys(input).length!==3||!Object.hasOwn(input,'actor')||!Object.hasOwn(input,'slotId')||
     typeof input.assertCurrent!=='function'||typeof input.slotId!=='string'||!DYNAMIC.test(input.slotId)||!validActor(input.actor))
   throw fail('PRIVATE_PDF_DYNAMIC_READ_DENIED');
  const {assertCurrent,slotId}=input,actor=structuredClone(input.actor);
  await assertCurrent();
  const metadata=state.withTransaction({write:false,run:({ledger,artifactStore})=>{
   const session={};
   const native=createCustomerPrivateOriginalIntakeV1({ledger,artifactStore,clock,authenticateCustomer:key=>key===session?actor:null,
    resolveOriginalAdmission:details=>resolveOriginalAdmission({...details,ledger,artifactStore,fieldId})});
   const r=native.readbackOriginal(session,{slotId});
   return {slotId,originalHash:r.originalHash,byteLength:r.byteLength,mediaType:r.mediaType,scientificUse:r.scientificUse};
  }});
  await assertCurrent();
  return Object.freeze(metadata);
 }
 return Object.freeze({mode:'TEST_ONLY',resolveOriginalAdmission,listOriginals,listOriginalsWithReviewStatus:input=>listOriginals(input,true),readOriginal});
}
