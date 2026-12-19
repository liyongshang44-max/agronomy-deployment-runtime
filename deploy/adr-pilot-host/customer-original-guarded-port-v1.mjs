// Trusted in-process composition for the isolated native ADR acceptance only.
// This module has no HTTP registration, identity issuance, or production mode.
import {sameAuthorityRef} from '../../packages/contracts/src/authority.mjs';
import {createCustomerPrivateOriginalIntakeV1} from './customer-private-original-intake-v1.mjs';
import {createIsolatedCustomerOriginalAdmissionV1} from './customer-original-acceptance-scope-v1.mjs';
import {createNativeOriginalAcceptanceApprovalV1} from './customer-original-native-approval-v1.mjs';

const denied=()=>Object.assign(Error('PRIVATE_ORIGINAL_ADMISSION_DENIED'),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
const same=(a,b)=>a?.organizationId===b.organizationId&&a?.tenantId===b.tenantId&&a?.principalId===b.principalId;

export function createGuardedCustomerOriginalPortV1({state,binding,resolveOriginalAdmission,clock=Date.now}={}){
 if(binding?.mode!=='TEST_ONLY'||binding.syntheticOnly!==true||
   typeof state?.withGuardedWrite!=='function'||typeof state?.withTransaction!=='function'||
   typeof resolveOriginalAdmission!=='function'||typeof clock!=='function')
   throw TypeError('CUSTOMER_ORIGINAL_GUARDED_PORT_CONFIGURATION_REQUIRED');
 const b=structuredClone(binding);

 function exactRequest({actor,slotId,assertCurrent}={},operation){
  if(actor?.type!=='USER'||!same(actor,b)||typeof slotId!=='string'||slotId!==b.slotId||
   typeof assertCurrent!=='function')throw denied();
  const subject=Object.freeze({type:'USER',principalId:actor.principalId,organizationId:actor.organizationId,tenantId:actor.tenantId});
  const check=()=>assertCurrent(Object.freeze({actor:subject,slotId,operation,acceptanceId:b.acceptanceId}));
  return {subject,slotId,check};
 }

 function transaction({ledger,artifactStore},subject,onAdmission=()=>{}){
  const session=Object.freeze({});
  const readCurrentApproval=createNativeOriginalAcceptanceApprovalV1({ledger,binding:b});
  const admission=createIsolatedCustomerOriginalAdmissionV1({...b,readCurrentApproval,resolveNativeAdmission:query=>{
   const grant=resolveOriginalAdmission(query);
   return grant&&sameAuthorityRef(grant.sourceRef,b.sourceRef)?grant:null;
  }});
  const api=createCustomerPrivateOriginalIntakeV1({ledger,artifactStore,clock,
   authenticateCustomer:current=>current===session?subject:null,resolveOriginalAdmission:query=>{
    const grant=admission(query);
    onAdmission(grant);
    return grant;
   }});
  return {api,session,admission};
 }

 return Object.freeze({
  async intakeOriginal(request){
   const {subject,slotId,check}=exactRequest(request,'INTAKE_ORIGINAL');
   if(!(request.bytes instanceof Uint8Array))throw denied();
   const bytes=Buffer.from(request.bytes);
   let verifyApproval;
   return state.withGuardedWrite({
    run:ctx=>{
     // Snapshot the exact admission actually used by native intake, not a preview.
     let first;
     const key=grant=>grant&&JSON.stringify([grant.admissionId,grant.artifactId,grant.artifactVersion,
      grant.originalHash,grant.mediaType,grant.rightsPolicyRef,grant.sourceRef,grant.validFrom,grant.validUntil,
      grant.rightsEvaluator,grant.purpose,grant.jurisdiction]);
     const {api,session,admission}=transaction(ctx,subject,grant=>{first=key(grant);});
     const receipt=api.intakeOriginal(session,{slotId,bytes});
     verifyApproval=()=>!!first&&key(admission({actor:subject,slotId,operation:'INTAKE_ORIGINAL',
      at:new Date(clock()).toISOString()}))===first;
     return receipt;
    },
    assertBeforeCommit:async()=>await check()===true && !!verifyApproval?.()
   });
  },
  async readbackOriginal(request){
   const {subject,slotId,check}=exactRequest(request,'READBACK_ORIGINAL');
   if(await check()!==true)throw denied();
   return state.withTransaction({write:false,run:ctx=>{
    const {api,session}=transaction(ctx,subject);
    return api.readbackOriginal(session,{slotId});
   }});
  }
 });
}
