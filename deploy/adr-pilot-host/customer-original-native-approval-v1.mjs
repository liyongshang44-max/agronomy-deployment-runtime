// Read-only projection of an existing independently scoped native RightsGrant.
// The exact test binding comes from trusted server configuration, never the request.
import {evaluateRightsReadOnly,validateRightsGrant} from '../../packages/rights-authority/src/index.mjs';
import {sameAuthorityRef} from '../../packages/contracts/src/authority.mjs';

const PURPOSE='CUSTOMER_PRIVATE_ORIGINAL_ISOLATED_ACCEPTANCE_TEST_ONLY';
const OPS=['INTAKE_ORIGINAL','READBACK_ORIGINAL'];
const same=(a,b)=>a?.organizationId===b.organizationId&&a?.tenantId===b.tenantId&&a?.principalId===b.principalId;
const exactRule=(r,op,j)=>r.operation===op&&r.purposes.length===1&&r.purposes[0]===PURPOSE&&
  r.jurisdictions.length===1&&r.jurisdictions[0]===j&&r.obligations.length===0;

export function createNativeOriginalAcceptanceApprovalV1({ledger,binding}={}){
 if(!ledger||binding?.mode!=='TEST_ONLY'||binding.syntheticOnly!==true||
  !binding.issuer||!binding.sourceRef||!binding.rightsGrantRef||!binding.rightsPolicyRef||
  !binding.acceptanceId||!binding.slotId||!binding.jurisdiction) {
  throw new TypeError('CUSTOMER_ORIGINAL_NATIVE_APPROVAL_CONFIGURATION_REQUIRED');
 }
 const b=structuredClone(binding);
 return selector=>{
  if(!same(selector,b)||selector.acceptanceId!==b.acceptanceId||selector.slotId!==b.slotId||
   !OPS.includes(selector.operation)||!Number.isFinite(Date.parse(selector.at)))return null;
  try{
   const g=validateRightsGrant({ledger,rightsGrantRef:b.rightsGrantRef});
   if(!same(g.grantee,b)||!same(g.grantorPrincipal,b.issuer)||g.grantorPrincipal.type!==b.issuer.type||
    !sameAuthorityRef(g.payload.subjectRef,b.sourceRef)||
    !sameAuthorityRef(g.payload.rightsPolicyRef,b.rightsPolicyRef)||
    !g.validUntil||Date.parse(g.validUntil)-Date.parse(g.validFrom)>7200000||
    !g.rules.every(r=>['ACQUIRE','RETAIN_FULLTEXT'].some(op=>exactRule(r,op,b.jurisdiction))))return null;
   const actor={type:'USER',organizationId:b.organizationId,tenantId:b.tenantId,principalId:b.principalId};
   const covered=op=>{
    if(!g.rules.some(r=>exactRule(r,op,b.jurisdiction)))return false;
    const result=evaluateRightsReadOnly({ledger,rightsPolicyRef:b.rightsPolicyRef,subjectRef:b.sourceRef,
     actor,evaluatorPrincipal:b.issuer,operation:op,purpose:PURPOSE,jurisdiction:b.jurisdiction,
     evaluatedAt:selector.at,enforceableObligations:[]});
    return result.grantRefs.some(ref=>sameAuthorityRef(ref,b.rightsGrantRef));
   };
   if(!covered('RETAIN_FULLTEXT'))return null;
   const operations=covered('ACQUIRE')?OPS.slice():['READBACK_ORIGINAL'];
   if(!operations.includes(selector.operation))return null;
   return {mode:'TEST_ONLY',syntheticOnly:true,status:'ACTIVE',principalId:b.principalId,
    tenantId:b.tenantId,organizationId:b.organizationId,slotId:b.slotId,acceptanceId:b.acceptanceId,
    version:g.record.ref.semanticHash.replace(/^sha256:/,''),validFrom:g.validFrom,validUntil:g.validUntil,operations};
  }catch{return null;}
 };
}
