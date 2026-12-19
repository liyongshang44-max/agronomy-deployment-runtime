// TEST_ONLY acceptance; input verifier must be the same trusted FDW runtime.
import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { AuthorityLedger } from '../../packages/provenance/src/index.mjs';
import { SourceRegistry,sourceContentHash } from '../../packages/source-registry/src/index.mjs';
import { publishRightsPolicy,publishRightsGrant,publishRightsRevocation } from '../../packages/rights-authority/src/index.mjs';
import {openDurableCustomerSourceStateV1} from '../../deploy/adr-pilot-host/customer-source-durable-state.mjs';
import {createGuardedCustomerOriginalPortV1} from '../../deploy/adr-pilot-host/customer-original-guarded-port-v1.mjs';
const field=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const issuer='https://auth.fdw.localhost:18443/realms/fdw-local';
const denied=()=>Error('TEST_ONLY_FDW_EXACT_APPLICANT_REQUIRED');
export async function issueNativeFdWOriginalFixture({statePath,expected,session,verifyCurrentApplicant,originalUtf8}={}){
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
 return Object.freeze({actor,port,revoke,close:()=>state.close(),expiresAt:validUntil});
}