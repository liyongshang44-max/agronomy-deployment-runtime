// Trusted host assembly only. No configuration loader, HTTP listener, bootstrap,
// identity issuance, K04 grant creation, or additional state writer.
import {accessSync,constants} from 'node:fs';
import {openDurableCustomerSourceStateV1} from './customer-source-durable-state.mjs';
import {createCustomerPrivateOriginalIntakeV1} from './customer-private-original-intake-v1.mjs';
import {createCustomerPrivatePdfGuardedPortV1} from './customer-private-pdf-guarded-port-v1.mjs';
import {createCustomerPrivatePdfRegistrationPortV1} from './customer-private-pdf-registration-port-v1.mjs';
import {createCustomerPrivatePdfDynamicReadbackV1} from './customer-private-pdf-dynamic-readback-v1.mjs';
import {createCustomerPrivatePdfK02DraftPortV1} from './customer-private-pdf-k02-draft-port-v1.mjs';
import {createCustomerPrivatePdfK03ReviewPortV1} from './customer-private-pdf-k03-review-port-v1.mjs';
import {createReviewedPdfSowingFieldProjectionV2} from './reviewed-pdf-sowing-field-projection-v2.mjs';
import {createReviewedPdfPhosphorusLabelProjectionV1} from './reviewed-pdf-phosphorus-label-projection-v1.mjs';

const fail=code=>Object.assign(Error(code),{code});
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const validIds=x=>Array.isArray(x)&&x.length<=16&&x.every(label)&&new Set(x).size===x.length;
const required=['assertRouteAdmission','authenticateCustomer','resolveOriginalAdmission','resolveRegistration','verifySourceOriginal',
 'isSourceProofCurrent','resolveReadAdmission','resolveReviewSelection','resolveSowingSelection','resolvePhosphorusSelection'];

export function openCustomerPrivatePdfRuntimeV1({testOnly,statePath,route,authority,clock=Date.now}={}){
 if(testOnly!==true||typeof clock!=='function'||required.some(k=>typeof authority?.[k]!=='function'))
  throw fail('CUSTOMER_PDF_RUNTIME_TRUSTED_AUTHORITIES_REQUIRED');
 if(!route||route.mode!=='TEST_ONLY'||!label(route.fieldId)||!label(route.approvalRef)||!validIds(route.sourceSelections)||!route.sourceSelections.length||
    !validIds(route.pdfSlots)||!validIds(route.structuredSlots??[])||route.pdfSlots.some(s=>route.structuredSlots?.includes(s))||typeof route.validUntil!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(route.validUntil)||
    !Number.isFinite(Date.parse(route.validUntil)))
  throw fail('CUSTOMER_PDF_RUNTIME_ROUTE_REQUIRED');
 if(authority.resolveApprovedArtifactExcerpt!==undefined&&typeof authority.resolveApprovedArtifactExcerpt!=='function')throw fail('CUSTOMER_PDF_RUNTIME_TRUSTED_AUTHORITIES_REQUIRED');
 const trusted=Object.freeze({...Object.fromEntries(required.map(k=>[k,authority[k]])),...(authority.resolveApprovedArtifactExcerpt?{resolveApprovedArtifactExcerpt:authority.resolveApprovedArtifactExcerpt}:{})});
 const {fieldId,pdfSlots,sourceSelections}=route;
 const binding=Object.freeze({mode:'TEST_ONLY',fieldId,approvalRef:route.approvalRef,validUntil:route.validUntil,
  structuredSlots:Object.freeze([...(route.structuredSlots??[])]),pdfSlots:Object.freeze([...pdfSlots]),sourceSelections:Object.freeze([...sourceSelections])});
 const sources=new Set(sourceSelections),until=Date.parse(binding.validUntil);
 let closed=false,reviewerClose=null;
 function ensureRoute(){
  const now=clock();
  if(closed||!Number.isFinite(now)||now>=until||trusted.assertRouteAdmission(binding)!==true)
   throw fail('CUSTOMER_PDF_RUNTIME_ROUTE_NOT_CURRENT');
 }
 ensureRoute();
 try{if(process.platform==='win32')throw Error();accessSync('/usr/bin/pdftotext',constants.X_OK);}catch{throw fail('CUSTOMER_PDF_RUNTIME_LOCAL_EXTRACTOR_REQUIRED');}
 // Native reopen never bootstraps a missing or corrupt private checkpoint.
 let durable;
 try{durable=openDurableCustomerSourceStateV1({statePath});}
 catch(e){if(e instanceof SyntaxError)throw fail("CUSTOMER_SOURCE_STATE_INTEGRITY_REJECTED");throw e;}
 const state=Object.freeze({withTransaction(options){
  ensureRoute();
  return durable.withTransaction({...options,run(runtime){
   ensureRoute();
   const result=options.run(runtime);
   ensureRoute();
   return result;
  }});
 }});
 try{
  const ports={testOnly:true,state,fieldId,clock,pdfSlots:binding.pdfSlots,sourceSelections:binding.sourceSelections};
  const scopedOriginal=details=>trusted.resolveOriginalAdmission({...details,fieldId});
  const dyn=createCustomerPrivatePdfDynamicReadbackV1({...ports,resolveReadAdmission:trusted.resolveReadAdmission,isSourceProofCurrent:trusted.isSourceProofCurrent});
  const registration=createCustomerPrivatePdfRegistrationPortV1({...ports,resolveRegistration:trusted.resolveRegistration,
   verifySourceOriginal:trusted.verifySourceOriginal,isSourceProofCurrent:trusted.isSourceProofCurrent,resolveApprovedArtifactExcerpt:trusted.resolveApprovedArtifactExcerpt});
  const draft=createCustomerPrivatePdfK02DraftPortV1({...ports,resolveOriginalAdmission:scopedOriginal,dynamicReadback:dyn});
  const reviewer=createCustomerPrivatePdfK03ReviewPortV1({...ports,resolveReviewSelection:trusted.resolveReviewSelection,dynamicReadback:dyn});
  const fixed=pdfSlots.length?createCustomerPrivatePdfGuardedPortV1({...ports,resolveOriginalAdmission:scopedOriginal}):null;
  function wrap(port,method,assertAllowed){
   return async input=>{
    ensureRoute();
    if(typeof input?.assertCurrent!=='function'||assertAllowed&&!assertAllowed(input))throw fail('CUSTOMER_PDF_RUNTIME_REQUEST_DENIED');
    const assertCurrent=async()=>{ensureRoute();await input.assertCurrent();ensureRoute();};
    return port[method]({...input,assertCurrent});
   };
  }
  function project(construct,resolveSelection,session,request){
   ensureRoute();
   if(request?.scope?.field_id!==fieldId)throw fail('CUSTOMER_PDF_RUNTIME_REQUEST_DENIED');
   // The native projector re-evaluates existing exact K03 and K04 records; this
   // assembly never grants qualification and does not substitute PDF for facts.
   return state.withTransaction({write:false,run:({ledger,artifactStore})=>construct({testOnly:true,ledger,artifactStore,
    authenticateCustomer:trusted.authenticateCustomer,resolveFieldSelection:resolveSelection,dynamicReadback:dyn,clock}).project(session,request)});
  }
  async function original(write,{actor,slotId,bytes,assertCurrent}={}){
   if(actor?.type!=='USER'||![actor.principalId,actor.organizationId,actor.tenantId].every(label)||
      !binding.structuredSlots.includes(slotId)||typeof assertCurrent!=='function'||
      write&&(!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>128*1024))
    throw fail('CUSTOMER_PDF_RUNTIME_REQUEST_DENIED');
   const admittedActor=structuredClone(actor),originalBytes=write?Buffer.from(bytes):null,session={};
   ensureRoute();
   await assertCurrent();
   const result=state.withTransaction({write,run:({ledger,artifactStore})=>{
    const p=createCustomerPrivateOriginalIntakeV1({ledger,artifactStore,clock,authenticateCustomer:key=>key===session?admittedActor:null,
     resolveOriginalAdmission:details=>{const g=scopedOriginal(details);return g?.fieldId===fieldId&&g.mediaType==='text/plain'?g:null;}});
    return write?p.intakeOriginal(session,{slotId,bytes:originalBytes}):p.readbackOriginal(session,{slotId});
   }});
   await assertCurrent();
   ensureRoute();
   return result;
  }
  return Object.freeze({mode:'TEST_ONLY',binding,
   // One independently authenticated reviewer listener may share this
   // runtime. Closing custody first stops admission and the listener.
   registerReviewerClose(close){
    ensureRoute();
    if(typeof close!=='function'||reviewerClose)throw fail('CUSTOMER_PDF_RUNTIME_REVIEWER_LISTENER_ALREADY_BOUND');
    reviewerClose=close;
    return ()=>{if(reviewerClose===close)reviewerClose=null;};
   },
   originalPort:Object.freeze({intakeOriginal:input=>original(true,input),readbackOriginal:input=>original(false,input)}),
   pdfOriginalPort:fixed?Object.freeze({mode:'TEST_ONLY',intakeOriginal:wrap(fixed,'intakeOriginal'),readbackOriginal:wrap(fixed,'readbackOriginal')}):undefined,
   registrationPort:Object.freeze({mode:'TEST_ONLY',preflight:wrap(registration,'preflight',i=>sources.has(i.sourceSelection)),
    registerOriginal:wrap(registration,'registerOriginal',i=>sources.has(i.sourceSelection))}),
   dynamicReadback:Object.freeze({mode:'TEST_ONLY',listOriginals:wrap(dyn,'listOriginals'),listOriginalsWithReviewStatus:wrap(dyn,'listOriginalsWithReviewStatus'),
    readOriginal:wrap(dyn,'readOriginal')}),
   draftPort:Object.freeze({mode:'TEST_ONLY',draftClaims:wrap(draft,'draftClaims')}),
   reviewerPort:Object.freeze({mode:'TEST_ONLY',listOriginals:wrap(reviewer,'listOriginals'),listCompilations:wrap(reviewer,'listCompilations'),
    listCandidates:wrap(reviewer,'listCandidates'),reviewCandidate:wrap(reviewer,'reviewCandidate')}),
   projectSowing:(session,req)=>project(createReviewedPdfSowingFieldProjectionV2,trusted.resolveSowingSelection,session,req),
   projectPhosphorus:(session,req)=>project(createReviewedPdfPhosphorusLabelProjectionV1,trusted.resolvePhosphorusSelection,session,req),
   close(){closed=true;const fn=reviewerClose;reviewerClose=null;try{fn?.();}finally{durable.close();}}
  });
 }catch(e){durable.close();throw e;}
}
