// Optional TEST_ONLY host seam for an independently approved existing Source.
// Caller chooses a configured source selection, never a license/SourceRef/hash.
import {isDeepStrictEqual} from 'node:util';
import {createCustomerPrivateOriginalIntakeV1} from './customer-private-original-intake-v1.mjs';
import {SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {evaluateRightsReadOnly} from '../../packages/rights-authority/src/index.mjs';
import {applyApprovedArtifactExcerptV1} from './customer-private-pdf-approved-excerpt-v1.mjs';

const PURPOSE='CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL';
const ORIGIN_MODES=new Set(['TRUSTED_SOURCE_PROVENANCE','AUTHORIZED_CUSTOMER_OWNER']);
const OPERATION='REGISTER_APPROVED_SOURCE_PDF_ORIGINAL';
const LABEL=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const label=x=>typeof x==='string'&&LABEL.test(x);
const denied=()=>Object.assign(Error('PRIVATE_PDF_REGISTRATION_DENIED'),{code:'PRIVATE_PDF_REGISTRATION_DENIED'});
const malformed=()=>Object.assign(Error('PRIVATE_PDF_REGISTRATION_REQUEST_INVALID'),{code:'PRIVATE_PDF_REGISTRATION_REQUEST_INVALID'});
const isTime=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x;
const digest=x=>sourceContentHash(Buffer.from(JSON.stringify(x),'utf8')).slice(7);
export const deriveRegisteredPdfIdentityV1=({organizationId,tenantId,fieldId,sourceRef,originalHash})=>{
 const identity=digest([organizationId,tenantId,fieldId,sourceRef.kind,sourceRef.logicalId,sourceRef.version,sourceRef.semanticHash,originalHash]);
 return {slotId:'private-pdf-'+identity,artifactId:'private-pdf-artifact-'+identity};
};

export function createCustomerPrivatePdfRegistrationPortV1({testOnly,state,fieldId,resolveRegistration,verifySourceOriginal,isSourceProofCurrent,resolveApprovedArtifactExcerpt,clock=Date.now}={}){
 if(testOnly!==true||typeof state?.withTransaction!=='function'||!label(fieldId)||
  typeof resolveRegistration!=='function'||typeof verifySourceOriginal!=='function'||typeof isSourceProofCurrent!=='function'||(resolveApprovedArtifactExcerpt!==undefined&&typeof resolveApprovedArtifactExcerpt!=='function')||typeof clock!=='function')throw malformed();

 function currentRegistration({ledger,artifactStore},actor,sourceSelection){
  const now=clock();
  if(!Number.isSafeInteger(now)||now<0||now>8640000000000000)throw denied();
  const at=new Date(now).toISOString();
  const allowed=resolveRegistration({actor:structuredClone(actor),fieldId,sourceSelection,operation:OPERATION,at});
  if(allowed?.status!=='ACTIVE'||allowed.operation!==OPERATION||allowed.purpose!==PURPOSE||allowed.mediaType!=='application/pdf'||
     allowed.hashAtIntake!==true||!ORIGIN_MODES.has(allowed.originMode)||allowed.fieldId!==fieldId||allowed.sourceSelection!==sourceSelection||
     allowed.principalId!==actor.principalId||allowed.organizationId!==actor.organizationId||allowed.tenantId!==actor.tenantId||
     !label(allowed.admissionId)||!label(allowed.jurisdiction)||!isTime(allowed.validFrom)||!isTime(allowed.validUntil)||
     Date.parse(allowed.validFrom)>now||Date.parse(allowed.validUntil)<=now)throw denied();
  const grant=structuredClone(allowed);
  const source=new SourceRegistry({ledger,artifactStore}).resolveSource(grant.sourceRef);
  const ownership=source.semanticPayload.ownership;
  if(ownership?.organizationId!==actor.organizationId||ownership?.tenantId!==actor.tenantId)throw denied();
  for(const operation of ['ACQUIRE','RETAIN_FULLTEXT'])evaluateRightsReadOnly({ledger,rightsPolicyRef:grant.rightsPolicyRef,
   subjectRef:source.ref,actor,evaluatorPrincipal:grant.rightsEvaluator,operation,purpose:PURPOSE,jurisdiction:grant.jurisdiction,
   evaluatedAt:at,enforceableObligations:[]});
  return grant;
 }

 function parse(input,withBytes){
  const keys=['actor','sourceSelection','assertCurrent',...(withBytes?['readBytes']:[])];
  if(!input||Object.keys(input).length!==keys.length||!keys.every(k=>Object.hasOwn(input,k))||
   !label(input.sourceSelection)||typeof input.assertCurrent!=='function'||withBytes&&typeof input.readBytes!=='function')throw malformed();
  const actor=structuredClone(input.actor);
  if(actor?.type!=='USER'||![actor.principalId,actor.organizationId,actor.tenantId].every(label))throw denied();
  return {actor,sourceSelection:input.sourceSelection,assertCurrent:input.assertCurrent,readBytes:input.readBytes};
 }
 async function preflight(input){
  const {actor,sourceSelection,assertCurrent}=parse(input,false);
  await assertCurrent();
  state.withTransaction({write:false,run:runtime=>currentRegistration(runtime,actor,sourceSelection)});
  await assertCurrent();
  return Object.freeze({status:'APPROVED_SOURCE_CAN_SUBMIT_ORIGINAL_TEST_ONLY',scientificUse:'NOT_GRANTED_BY_INTAKE'});
 }
 async function registerOriginal(input){
  const {actor,sourceSelection,assertCurrent,readBytes}=parse(input,true);
  await assertCurrent();
  const before=state.withTransaction({write:false,run:runtime=>currentRegistration(runtime,actor,sourceSelection)});
  // Host supplies a bounded local-byte reader; it is never invoked for a denied selection.
  const supplied=await readBytes();
  if(!(supplied instanceof Uint8Array)||supplied.byteLength<5||supplied.byteLength>2*1024*1024)throw malformed();
  const bytes=Buffer.from(supplied);
  if(!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))throw malformed();
  await assertCurrent();
  const afterRead=state.withTransaction({write:false,run:runtime=>currentRegistration(runtime,actor,sourceSelection)});
  if(!isDeepStrictEqual(before,afterRead))throw denied();
  const originalHash=sourceContentHash(bytes);
  // Independently validate document identity for the already approved Source.
  // The verifier is a trusted local host dependency; no default or caller-supplied provenance.
  const binding={actor:structuredClone(actor),fieldId,sourceSelection,sourceRef:before.sourceRef,originalHash,mode:before.originMode};
  const proof=structuredClone(await verifySourceOriginal({...structuredClone(binding),bytes:Buffer.from(bytes)}));
  function requireCurrentProof(){
   const now=clock();
   if(proof?.status!=='VERIFIED'||proof.mode!==binding.mode||proof.originalHash!==originalHash||
      !isDeepStrictEqual(proof.sourceRef,binding.sourceRef)||proof.fieldId!==fieldId||proof.sourceSelection!==sourceSelection||
      proof.tenantId!==actor.tenantId||proof.organizationId!==actor.organizationId||proof.principalId!==actor.principalId||
      !label(proof.authorityId)||proof.authorityId===actor.principalId||!label(proof.evidenceId)||
      !isTime(proof.validUntil)||Date.parse(proof.validUntil)<=now||
      isSourceProofCurrent({...structuredClone(binding),proof:structuredClone(proof),at:new Date(now).toISOString()})!==true)throw denied();
  }
  requireCurrentProof();
  const {slotId,artifactId}=deriveRegisteredPdfIdentityV1({...actor,fieldId,sourceRef:before.sourceRef,originalHash});
  await assertCurrent();
  const receipt=state.withTransaction({write:true,run:runtime=>{
   if(typeof runtime.artifactStore?.putPrivatePdfForScope!=='function')throw denied();
   const session={};
   const native=createCustomerPrivateOriginalIntakeV1({...runtime,clock,authenticateCustomer:key=>key===session?actor:null,
    resolveOriginalAdmission:({slotId:requested,operation})=>{
     const confirmed=currentRegistration(runtime,actor,sourceSelection);
     if(requested!==slotId||operation!=='INTAKE_ORIGINAL'||!isDeepStrictEqual(confirmed,before))throw denied();
     requireCurrentProof();
     return {...confirmed,operation,slotId,artifactId,artifactVersion:'1',originalHash,
      registrationOriginProof:{mode:proof.mode,authorityId:proof.authorityId,evidenceId:proof.evidenceId}};
    }});
   const result=native.intakeOriginal(session,{slotId,bytes});
   requireCurrentProof();
   applyApprovedArtifactExcerptV1({ledger:runtime.ledger,actor,registration:before,fieldId,sourceSelection,slotId,result,resolveApprovedArtifactExcerpt,clock});
   requireCurrentProof();
   return Object.freeze({slotId,originalRef:result.originalRef,sourceRef:result.sourceRef,originalHash:result.originalHash,
    byteLength:result.byteLength,mediaType:result.mediaType,scientificUse:result.scientificUse});
  }});
  await assertCurrent();
  return receipt;
 }
 return Object.freeze({mode:'TEST_ONLY',preflight,registerOriginal});
}
