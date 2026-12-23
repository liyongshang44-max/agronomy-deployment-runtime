import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {AuthorityLedger} from '../../packages/provenance/src/index.mjs';
import {SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {publishRightsPolicy,publishRightsGrant,publishRightsRevocation} from '../../packages/rights-authority/src/index.mjs';
import {createCustomerPrivateOriginalIntakeV1} from '../../deploy/adr-pilot-host/customer-private-original-intake-v1.mjs';
import {openDurableCustomerSourceStateV1} from '../../deploy/adr-pilot-host/customer-source-durable-state.mjs';


import {createCustomerPrivatePdfK02DraftPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-k02-draft-port-v1.mjs';
import {createCustomerPrivatePdfGuardedPortV1} from '../../deploy/adr-pilot-host/customer-private-pdf-guarded-port-v1.mjs';
export const aciarPdfSha256='sha256:5e9e64e89b304bd2a6311f148172352652870e1d860febcbf8b656606f1ee512';
export function makeSowingPreviewPdf({titleLines=[],includeDefaultClaims=true,width=612}={}){
 const lines=[...titleLines,...(includeDefaultClaims?['Planting depth of 2 to 5 cm.','Plant population ranges from 53,000 to 66,000 plants/ha.']:[])];
 const literal=line=>line.replace(/[()\\]/g,'\\$&');
 const stream='BT /F1 14 Tf 50 740 Td '+lines.map((line,i)=>(i?'0 -24 Td ':'')+'('+literal(line)+') Tj').join(' ')+' ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+width+' 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  '<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream'];
 let pdf='%PDF-1.4\n';const offsets=[];
 for(const [i,item] of objects.entries()){
  offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+item+'\nendobj\n';
 }
 const xref=Buffer.byteLength(pdf);
 pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+
  'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return Buffer.from(pdf);
}
// Isolated authority fixture only. Inputs are exact bytes, not a JSON surrogate.
export function createDurableCustomerPdfFixtureV1({original,real=false,fieldId='test-pdf-field',
 slotId:requestedSlotId='test-aciar-original-pdf',actor:callerActor=null,readerActor=null,
 organizationId=callerActor?.organizationId??'test-pdf-organization',tenantId=callerActor?.tenantId??'test-pdf-tenant',
 sourceCountryHint=real?'KH':null,targetCountry=null}){
 const digest=sourceContentHash(original);
 const dir=mkdtempSync(join(tmpdir(),'adr-aciar-original-')),statePath=join(dir,'state.json');
 const bootstrapLedger=new AuthorityLedger(),registry=new SourceRegistry({ledger:bootstrapLedger});
 const scope={organizationId,tenantId};
 const actor=id=>({...scope,type:'USER',principalId:id});
 const owner=actor('test-rights-owner'),uploader=callerActor??actor('test-uploader'),reader=readerActor??callerActor??actor('test-reader'),foreign={...reader,tenantId:'test-foreign-tenant'};
 for(const identity of [uploader,reader])if(identity.type!=='USER'||identity.organizationId!==organizationId||identity.tenantId!==tenantId)throw Error('TEST_PDF_FIXTURE_ACTOR_SCOPE_INVALID');
 const from='2026-08-18T01:00:00.000Z',until='2026-08-19T01:00:00.000Z';
 const audit=eventId=>({eventId,occurredAt:from,actor:{type:'USER',id:owner.principalId}});
 const purpose='CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL',slotId=requestedSlotId;
 const originalSource=registry.registerSource({sourceType:'PROTOCOL',title:real?'ACIAR: Field Crop Manual Maize (Cambodia 2008, attribution required)':'TEST_ONLY original authored PDF',
  ownership:scope,logicalId:'test-aciar-source',version:'1',audit:audit('test-pdf-source')});
 const policy=publishRightsPolicy({ledger:bootstrapLedger,logicalId:'test-pdf-policy',version:'1',ownership:scope,
  ownerPrincipal:owner,basis:{class:'INTERNAL_POLICY',evidenceRefs:[]},audit:audit('test-pdf-policy')});
 for(const [actor,ops] of [[uploader,['ACQUIRE','RETAIN_FULLTEXT']],...(reader.principalId===uploader.principalId?[]:[[reader,['RETAIN_FULLTEXT']]])]){
  publishRightsGrant({ledger:bootstrapLedger,logicalId:'test-pdf-grant-'+actor.principalId,version:'1',
   rightsPolicyRef:policy.ref,subjectRef:originalSource.ref,grantee:{...scope,principalId:actor.principalId},
   rules:ops.map(operation=>({operation,purposes:[purpose],jurisdictions:['KH'],obligations:[]})),
   validFrom:from,validUntil:until,grantorPrincipal:owner,audit:audit('test-pdf-grant-'+actor.principalId)});
 }
 const principals=new Map([[Symbol(),uploader],[Symbol(),reader],[Symbol(),foreign]]);
 const [uploadSession,readSession,crossTenant]=principals.keys();
 let now=Date.parse('2026-08-18T02:00:00.000Z'),readAdmitted=true,remainingIntakeChecks=Infinity;
 let state;
 const scopeMatches=(a,b)=>a.principalId===b.principalId&&a.organizationId===b.organizationId&&a.tenantId===b.tenantId;
 const resolveOriginalAdmission=({actor,operation,slotId:requested,fieldId:requestedField=fieldId})=>{
    if(requestedField!==fieldId||requested!==slotId||!(operation==='INTAKE_ORIGINAL'?scopeMatches(actor,uploader)&&--remainingIntakeChecks>=0:readAdmitted&&scopeMatches(actor,reader)))return null;
    return {...scope,fieldId,operation,slotId,principalId:actor.principalId,status:'ACTIVE',admissionId:'test-admission-'+operation,
     mediaType:'application/pdf',artifactId:'test-aciar-artifact',artifactVersion:'1',originalHash:digest,sourceRef:originalSource.ref,
     rightsPolicyRef:policy.ref,rightsEvaluator:owner,purpose,jurisdiction:'KH',validFrom:from,validUntil:until};
 };
 const operation=(write,session,request)=>state.withTransaction({write,run:({ledger,artifactStore})=>{
  const intake=createCustomerPrivateOriginalIntakeV1({ledger,artifactStore,clock:()=>now,authenticateCustomer:s=>principals.get(s),
   resolveOriginalAdmission});

  return write?intake.intakeOriginal(session,request):intake.readbackOriginal(session,request);
 }});
 state=openDurableCustomerSourceStateV1({statePath,bootstrapLedger});
 const makePort=()=>createCustomerPrivatePdfGuardedPortV1({testOnly:true,state,fieldId,pdfSlots:[slotId],resolveOriginalAdmission,clock:()=>now});
 const guardedPort=Object.freeze({mode:'TEST_ONLY',intakeOriginal:input=>makePort().intakeOriginal(input),readbackOriginal:input=>makePort().readbackOriginal(input)});
 const extractOps=['READ_FOR_EXTRACTION','EXTRACT_CLAIM'];
 const extractionPurpose='CUSTOMER_PRIVATE_PDF_PAGE_EXTRACTION_TEST_ONLY';
 let extractionSerial=0,activeExtractionGrants=[];
 function grantPdfExtraction(operations=extractOps){
  if(!Array.isArray(operations)||operations.length===0||new Set(operations).size!==operations.length||
     !operations.every(op=>extractOps.includes(op)))throw Error('TEST_PDF_EXTRACTION_OPERATIONS_INVALID');
  const id='test-pdf-extraction-grant-'+(++extractionSerial),issued=new Date(now).toISOString();
  const ref=state.withTransaction({write:true,run:({ledger})=>publishRightsGrant({ledger,logicalId:id,version:'1',
   rightsPolicyRef:policy.ref,subjectRef:originalSource.ref,grantee:{...scope,principalId:reader.principalId},
   rules:operations.map(operation=>({operation,purposes:[extractionPurpose],jurisdictions:['KH'],obligations:[]})),
   validFrom:issued,validUntil:until,grantorPrincipal:owner,audit:{...audit(id),occurredAt:issued}}).ref});
  activeExtractionGrants.push(ref);return ref;
 }
 function revokePdfExtraction(){
  if(!activeExtractionGrants.length)return;
  const issued=new Date(now).toISOString();
  state.withTransaction({write:true,run:({ledger})=>{
   for(const ref of activeExtractionGrants){
    const id=ref.logicalId+'-revoke';
    publishRightsRevocation({ledger,logicalId:id,version:'1',rightsGrantRef:ref,effectiveAt:issued,
     reasonCodes:['LICENSE_TERMINATED'],revokerPrincipal:owner,audit:{...audit(id),occurredAt:issued}});
   }
  }});
  activeExtractionGrants=[];
 }
 const draftPort=Object.freeze({mode:'TEST_ONLY',draftClaims:input=>createCustomerPrivatePdfK02DraftPortV1({
  testOnly:true,state,fieldId,pdfSlots:[slotId],resolveOriginalAdmission,sourceCountryHint,targetCountry,clock:()=>now
 }).draftClaims(input)});
 return Object.freeze({guardedPort,draftPort,grantPdfExtraction,revokePdfExtraction,resolveOriginalAdmission,clock:()=>now,fieldId,slotId,scope,uploader,reader,foreign,uploadSession,readSession,crossTenant,operation,statePath,digest,until,makePort,
  get state(){return state;},reopen(){state.close();state=openDurableCustomerSourceStateV1({statePath});},
  setReadAdmitted(value){readAdmitted=value;},setIntakeChecks(value){remainingIntakeChecks=value;},setNow(value){now=value;},
  close(){try{state.close();}finally{rmSync(dir,{recursive:true,force:true});}}
 });
}
