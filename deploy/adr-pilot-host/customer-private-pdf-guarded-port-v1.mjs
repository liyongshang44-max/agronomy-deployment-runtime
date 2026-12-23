// Host composition seam only. No HTTP route, no browser authority, no
// source qualification and no raw-byte response.
import {createCustomerPrivateOriginalIntakeV1} from './customer-private-original-intake-v1.mjs';

const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(x);
const denied=()=>Object.assign(Error('PRIVATE_PDF_GUARDED_ADMISSION_DENIED'),{code:'PRIVATE_PDF_GUARDED_ADMISSION_DENIED'});
const malformed=()=>Object.assign(Error('PRIVATE_PDF_GUARDED_REQUEST_INVALID'),{code:'PRIVATE_PDF_GUARDED_REQUEST_INVALID'});

export function createCustomerPrivatePdfGuardedPortV1({testOnly,state,fieldId,pdfSlots,resolveOriginalAdmission,clock=Date.now}={}){
 if(testOnly!==true||typeof state?.withTransaction!=='function'||!label(fieldId)||!Array.isArray(pdfSlots)||
    pdfSlots.length<1||pdfSlots.length>16||!pdfSlots.every(label)||new Set(pdfSlots).size!==pdfSlots.length||
    typeof resolveOriginalAdmission!=='function'||typeof clock!=='function')throw malformed();
 const slots=new Set(pdfSlots);
 async function perform(input,write){
  if(!input||!label(input.slotId)||typeof input.assertCurrent!=='function')throw malformed();
  const {slotId,assertCurrent}=input;
  if(!slots.has(slotId))throw denied();
  const bytes=write?(input.bytes instanceof Uint8Array&&input.bytes.byteLength>0&&input.bytes.byteLength<=2*1024*1024?Buffer.from(input.bytes):null):null;
  if(write&&!bytes)throw malformed();
  // The actor is supplied only by the existing trusted GEOX port; it is
  // correlation, not proof of an ADR original grant.
  const actor=structuredClone(input.actor??null);
  if(actor?.type!=='USER'||!label(actor.principalId)||!label(actor.organizationId)||!label(actor.tenantId))throw denied();
  await assertCurrent();
  const receipt=state.withTransaction({write,run:({ledger,artifactStore})=>{
   if(write&&typeof artifactStore?.putPrivatePdfForScope!=='function')throw denied();
   const session={};
   const adapter=createCustomerPrivateOriginalIntakeV1({ledger,artifactStore,clock,
    authenticateCustomer:key=>key===session?actor:null,
    resolveOriginalAdmission:details=>{
     const allowed=resolveOriginalAdmission({...details,fieldId});
     return allowed?.fieldId===fieldId&&allowed.mediaType==='application/pdf'?allowed:null;
    }});
   const r=write?adapter.intakeOriginal(session,{slotId,bytes}):adapter.readbackOriginal(session,{slotId});
   return Object.freeze({originalHash:r.originalHash,byteLength:r.byteLength,mediaType:r.mediaType,scientificUse:r.scientificUse});
  }});
  // A later revocation suppresses even the acknowledgement. Native admission
  // and rights have already been rechecked synchronously before commit above.
  await assertCurrent();
  return receipt;
 }
 return Object.freeze({mode:'TEST_ONLY',intakeOriginal:input=>perform(input,true),readbackOriginal:input=>perform(input,false)});
}
