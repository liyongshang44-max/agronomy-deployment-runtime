// TEST_ONLY acceptance; input verifier must be the same trusted FDW runtime.
import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { AuthorityLedger } from '../../packages/provenance/src/index.mjs';
import { SourceRegistry,sourceContentHash } from '../../packages/source-registry/src/index.mjs';
import { publishRightsPolicy,publishRightsGrant,publishRightsRevocation } from '../../packages/rights-authority/src/index.mjs';
import {openDurableCustomerSourceStateV1} from '../../deploy/adr-pilot-host/customer-source-durable-state.mjs';
import {createGuardedCustomerOriginalPortV1} from '../../deploy/adr-pilot-host/customer-original-guarded-port-v1.mjs';
import { createReviewedSowingFieldProjectionV1 } from '../../deploy/adr-pilot-host/reviewed-sowing-field-projection-v1.mjs';
import { qualifyCustomerOriginalFixture, decideCustomerOriginalFixture } from './customer-original-to-basis.fixture.mjs';
const USE='CUSTOMER_INTERNAL_TEST_ONLY_SOWING_REFERENCE';
const field=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const issuer='https://auth.fdw.localhost:18443/realms/fdw-local';
const denied=()=>Error('TEST_ONLY_FDW_EXACT_APPLICANT_REQUIRED');
export async function issueNativeFdWOriginalFixture({statePath,expected,session,verifyCurrentApplicant,originalUtf8,reviewAuthority}={}){
 if(typeof statePath!=='string'||!isAbsolute(statePath)||expected?.issuer!==issuer||
    !uuid.test(expected?.subject)||![expected.organizationId,expected.tenantId,expected.slotId].every(x=>typeof x==='string'&&field.test(x))||
    typeof verifyCurrentApplicant!=='function'||session==null||typeof originalUtf8!=='string'||
    !originalUtf8.length||Buffer.byteLength(originalUtf8)>4096)throw denied();
 const e=Object.freeze({...expected});
 const a=await verifyCurrentApplicant(session);
 if(!a||!['issuer','subject','organizationId','tenantId'].every(k=>a[k]===e[k]))throw denied();
 const org={organizationId:e.organizationId,tenantId:e.tenantId};
 const actor=Object.freeze({...org,type:'USER',principalId:e.subject});
 const owner=Object.freeze({...org,type:'USER',principalId:'synthetic-fixture-issuer-'+randomUUID()});
 const t=Date.now(),validFrom=new Date(t).toISOString(),validUntil=new Date(t+30*60_000).toISOString();
 const audit=(eventId,occurredAt=validFrom)=>({eventId,occurredAt,actor:{type:'USER',id:owner.principalId}});
 const ledger=new AuthorityLedger();
 const source=new SourceRegistry({ledger}).registerSource({sourceType:'PROTOCOL',title:'synthetic FDW acceptance',ownership:org,
  logicalId:'fdw-synthetic-source',version:'1',audit:audit('fdw-source')});
 const policy=publishRightsPolicy({ledger,logicalId:'fdw-policy',version:'1',ownerPrincipal:owner,ownership:org,
  basis:{class:'INTERNAL_POLICY',evidenceRefs:[]},audit:audit('fdw-policy')});
 const purpose='CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL';
 const grant=(id,grantPurpose)=>publishRightsGrant({ledger,logicalId:id,version:'1',rightsPolicyRef:policy.ref,
  subjectRef:source.ref,grantee:{...org,principalId:e.subject},validFrom,validUntil,
  rules:['ACQUIRE','RETAIN_FULLTEXT'].map(operation=>({operation,purposes:[grantPurpose],jurisdictions:['NL'],obligations:[]})),
  grantorPrincipal:owner,audit:audit(id)});
 const intake=grant('fdw-business-test-grant',purpose);
 const isolated=grant('fdw-isolated-test-grant','CUSTOMER_PRIVATE_ORIGINAL_ISOLATED_ACCEPTANCE_TEST_ONLY');
 const state=openDurableCustomerSourceStateV1({statePath,bootstrapLedger:ledger});
 const binding={...org,principalId:e.subject,mode:'TEST_ONLY',syntheticOnly:true,slotId:e.slotId,acceptanceId:'fdw-native-fixture',
  issuer:owner,rightsGrantRef:isolated.ref,rightsPolicyRef:policy.ref,sourceRef:source.ref,jurisdiction:'NL'};
 const port=createGuardedCustomerOriginalPortV1({state,binding,resolveOriginalAdmission:({operation})=>({
  ...org,principalId:e.subject,status:'ACTIVE',operation,slotId:e.slotId,admissionId:'fdw-original-admission',
  artifactId:'fdw-upload-original',artifactVersion:'1',originalHash:sourceContentHash(Buffer.from(originalUtf8)),
  mediaType:'text/plain',sourceRef:source.ref,rightsPolicyRef:policy.ref,rightsEvaluator:owner,purpose,jurisdiction:'NL',validFrom,validUntil
 })});
 let revoked=false;
 const revoke=()=>{
  if(revoked)return;
  const at=new Date().toISOString();
  state.withTransaction({write:true,run:({ledger})=>{
   for(const [id,ref] of [['fdw-intake-revoke',intake.ref],['fdw-isolated-revoke',isolated.ref]])
    publishRightsRevocation({ledger,logicalId:id,version:'1',rightsGrantRef:ref,effectiveAt:at,recordedAt:at,
     reasonCodes:['TEST_COMPLETE'],revokerPrincipal:owner,audit:audit(id,at)});
  }});
  revoked=true;
 };
 const exact=claims=>claims?.issuer===issuer&&claims.organizationId===org.organizationId&&claims.tenantId===org.tenantId;
 async function reviewUploadedOriginal({reviewerSession,approverSession}={}){
  const {reviewerSubject,approverSubject,managerSubject,verifyReviewer,verifyApprover}=reviewAuthority??{};
  if(![reviewerSubject,approverSubject,managerSubject].every(x=>uuid.test(x))||
     new Set([e.subject,reviewerSubject,approverSubject,managerSubject]).size!==4||
     typeof verifyReviewer!=='function'||typeof verifyApprover!=='function')throw denied();
  return state.withGuardedWrite({run:({ledger,artifactStore})=>{
   const registry=new SourceRegistry({ledger,artifactStore});
   const ref=ledger.listVersions('SourceArtifact','fdw-upload-original').find(x=>x.version==='1');
   const artifact=registry.resolveArtifact(ref);
   if(artifact.semanticPayload.contentHash!==sourceContentHash(Buffer.from(originalUtf8)))throw denied();
   const row=JSON.parse(registry.readArtifactBytes(ref).toString('utf8'));
   if(row.schema!=='GEOX_SOWING_PARAMETER_ROW_V1'||row.region!=='NL'||row.crop_code!=='CORN')throw denied();
   const n=qualifyCustomerOriginalFixture({ledger,artifactStore,source,artifact,reviewerPrincipalId:reviewerSubject,approverPrincipalId:approverSubject});
   const allow=decideCustomerOriginalFixture(n,{logicalId:'fdw-native-qualification',disposition:'QUALIFY_USE'});
   const qualified=n.service.publishQualifiedKnowledge({qualifiedKnowledgeLogicalId:'fdw-native-reviewed-knowledge',qualifiedKnowledgeVersion:'1',
     qualificationDecisionRefs:[allow.ref],audit:audit('fdw-native-reviewed-knowledge')});
   publishRightsGrant({ledger,logicalId:'fdw-manager-science-use',version:'1',rightsPolicyRef:policy.ref,subjectRef:ref,
      grantee:{...org,principalId:managerSubject},validFrom,validUntil,
      rules:['READ_FOR_EXTRACTION','EXTRACT_CLAIM','RETAIN_DERIVED'].map(operation=>({operation,purposes:[USE],jurisdictions:['NL'],obligations:[]})),
      grantorPrincipal:owner,audit:audit('fdw-manager-science-use')});
   return {originalRef:ref,qualifiedKnowledgeRef:qualified.ref};
  },assertBeforeCommit:async()=>{
    const r=await verifyReviewer(reviewerSession),q=await verifyApprover(approverSession);
    return exact(r)&&exact(q)&&r.subject===reviewerSubject&&q.subject===approverSubject&&Date.now()<Date.parse(validUntil);
  }});
 }
 function revokeManagerScientificUse(){
  const at=new Date().toISOString();
  return state.withTransaction({write:true,run:({ledger})=>{
   const ref=ledger.listVersions('RightsGrant','fdw-manager-science-use').find(x=>x.version==='1');
   if(!ref)throw denied();
   return publishRightsRevocation({ledger,logicalId:'fdw-manager-science-revoke',version:'1',rightsGrantRef:ref,effectiveAt:at,recordedAt:at,
    reasonCodes:['TEST_COMPLETE'],revokerPrincipal:owner,audit:audit('fdw-manager-science-revoke',at)});
  }});
 }
 function projectReviewedOriginal({manager,scope,season_id,resolveFieldSelection,expectedPin}={}){
  if(!exact(manager)||manager.subject!==reviewAuthority?.managerSubject||
     typeof resolveFieldSelection!=='function')throw denied();
  return state.withTransaction({write:false,run:({ledger,artifactStore})=>{
   const originalRef=ledger.listVersions('SourceArtifact','fdw-upload-original').find(x=>x.version==='1');
   const qualifiedKnowledgeRef=ledger.listVersions('QualifiedKnowledge','fdw-native-reviewed-knowledge').find(x=>x.version==='1');
   if(!originalRef||!qualifiedKnowledgeRef)throw denied();
   const session=Object.freeze({});
   const projection=createReviewedSowingFieldProjectionV1({ledger,artifactStore,authenticateCustomer:s=>s===session?
    {...org,type:'USER',principalId:manager.subject}:null,resolveFieldSelection:q=>{
     const selection=resolveFieldSelection(q);
     return selection&&{...selection,originalRef,qualifiedKnowledgeRef,rightsPolicyRef:policy.ref,rightsEvaluator:owner};
    }}).project(session,{scope,season_id});
   if(expectedPin&&['role','ref','sha256'].some(k=>expectedPin[k]!==projection.reviewed_reference_pin[k]))throw denied();
   return projection;
  }});
 }
 return Object.freeze({actor,port,revoke,close:()=>state.close(),expiresAt:validUntil,reviewUploadedOriginal,projectReviewedOriginal,revokeManagerScientificUse});
}