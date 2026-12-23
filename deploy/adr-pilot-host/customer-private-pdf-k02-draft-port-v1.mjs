// TEST_ONLY native composition. No route, external extractor, review decision,
// qualification, or plan-adoption authority.
import {explicitSowingContextRevision,explicitSowingSourceContext,explicitSowingParameterClaims} from './customer-private-pdf-explicit-sowing-context-v3.mjs';
import {phosphorusLabelRevision,proposePhosphorusLabel} from './customer-private-pdf-phosphorus-label-v1.mjs';
import {parseControlledPdfTitle} from './customer-private-pdf-title-context-v1.mjs';
import {execFile} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {createCustomerPrivateOriginalIntakeV1} from './customer-private-original-intake-v1.mjs';
import {evaluateRightsReadOnly} from '../../packages/rights-authority/src/index.mjs';
import {SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {createDeterministicCompilerDefinition,ScientificCompiler,SOURCE_CONTEXT_FAMILIES} from '../../packages/scientific-compiler/src/index.mjs';

const capability='CUSTOMER_PRIVATE_PDF_PAGE_EXTRACTION_TEST_ONLY';
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(x);
const country=x=>x===null||typeof x==='string'&&/^[A-Z]{2}$/.test(x);
const fail=code=>Object.assign(Error(code),{code});
const originalVersion='2';
const originalContextVersion='RETAINED_PDF_TITLE_SOURCE_CONTEXT_V2';
const normalizedTextV1='PDFTOTEXT_RAW_UTF8_NORM_SPACE_V1';
const draftPatterns=[
 {key:'sowing-depth',kind:'SOWING_DEPTH',unit:'cm',pattern:/\b(?:planting depth|sowing depth|depth of)\s*(?:of\s+|is\s+)?(\d{1,2}(?:\.\d{1,2})?)\s*(?:to|[-–])\s*(\d{1,2}(?:\.\d{1,2})?)\s*cm\b/gi},
 {key:'established-plants',kind:'ESTABLISHED_PLANT_DENSITY',unit:'plants/ha',pattern:/\b(?:plant population|plant density)\b[^.!?]{0,100}?(\d{2,3}(?:[ ,]\d{3})|\d{4,6})\s*(?:to|[-–])\s*(\d{2,3}(?:[ ,]\d{3})|\d{4,6})\s*plants\s*\/\s*ha\b/gi}
];
const digestText=text=>sourceContentHash(Buffer.from(text,'utf8'));

async function verifiedPageText(bytes,page){
 if(bytes.length>2*1024*1024||bytes.subarray(0,5).toString('ascii')!=='%PDF-')throw fail('PRIVATE_PDF_DRAFT_ORIGINAL_INVALID');
 const output=await new Promise((resolve,reject)=>{
  const child=execFile('/usr/bin/pdftotext',['-enc','UTF-8','-raw','-f',String(page),'-l',String(page),'-','-'],
   {timeout:5000,maxBuffer:32000,encoding:'utf8',env:{LANG:'C.UTF-8'}},
   (e,value)=>e?reject(fail('PRIVATE_PDF_DRAFT_LOCAL_EXTRACT_FAILED')):resolve(value));
  child.stdin.on('error',()=>{});
  child.stdin.end(bytes);
 });
 const frames=output.split('\f');
 if(frames.length!==2||frames[1].trim())throw fail('PRIVATE_PDF_DRAFT_PAGE_FRAMING_INVALID');
 return {text:frames[0].replace(/\s+/g,' ').trim(),lines:frames[0].split(/\r?\n/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean)};
}

function titleSourceContext({text,lines}){
 const families=Object.fromEntries(SOURCE_CONTEXT_FAMILIES.map(f=>[f,{status:'NOT_REPORTED',dimensions:[]}]));
 const {crop,cropEvidence,region,regionEvidence}=parseControlledPdfTitle(lines);
 if(!crop)return {families,region:null,crop:null,titlePageTextHash:digestText(text)};
 const titlePageTextHash=digestText(text);
 function dimension(hint,value,evidenceText){
  const start=text.indexOf(evidenceText);
  return {semanticHint:hint,valueCandidate:value,supportClass:'EXPLICIT_SOURCE',
   sourceLocator:{kind:'DOCUMENT_COORDINATE',scheme:'PDF_PAGE_TEXT_V1',
    coordinates:{page:1,evidenceText,start,endExclusive:start+evidenceText.length,pageTextHash:titlePageTextHash,
     offsetUnit:'UTF16_CODE_UNIT',normalizer:normalizedTextV1},evidenceHash:digestText(evidenceText)}};
 }
 families.BIOLOGICAL={status:'REPORTED',dimensions:[dimension('document.crop.identity',crop,cropEvidence)]};
 if(region)families.JURISDICTION_ECONOMIC={status:'REPORTED',dimensions:[dimension('document.regional.scope',region,regionEvidence)]};
 return {families,region,crop,titlePageTextHash};
}

function propose(page,text,context){
 const claims=[],pageTextHash=digestText(text);
 for(const config of draftPatterns){
  const matches=[...text.matchAll(config.pattern)];
  // Multiple possible recommendations on a page need human disambiguation.
  if(matches.length!==1)continue;
  const m=matches[0],range=[m[1],m[2]].map(x=>Number(x.replace(/[ ,]/g,'')));
  if(range[0]<=0||range[1]<range[0])continue;
  const start=m.index,evidenceText=m[0];
  claims.push({key:config.key,claimType:'PARAMETER',assertion:evidenceText,structured:{quantity:config.kind,unit:config.unit,range},
   sourceLocator:{kind:'DOCUMENT_COORDINATE',scheme:'PDF_PAGE_TEXT_V1',
    coordinates:{page,evidenceText,start,endExclusive:start+evidenceText.length,pageTextHash,offsetUnit:'UTF16_CODE_UNIT',normalizer:normalizedTextV1},
    evidenceHash:digestText(evidenceText)},
   sourceContext:context.families
  });
 }
 return {claims,pageTextHash};
}

export function createCustomerPrivatePdfK02DraftPortV1({testOnly,state,fieldId,pdfSlots,resolveOriginalAdmission,dynamicReadback,
 sourceCountryHint=null,targetCountry=null,clock=Date.now}={}){
 if(testOnly!==true||typeof state?.withTransaction!=='function'||!label(fieldId)||!Array.isArray(pdfSlots)||
   pdfSlots.length>16||!pdfSlots.every(label)||new Set(pdfSlots).size!==pdfSlots.length||
   (dynamicReadback!==undefined&&(dynamicReadback?.mode!=='TEST_ONLY'||typeof dynamicReadback.resolveOriginalAdmission!=='function'))||
   (!pdfSlots.length&&!dynamicReadback)||(pdfSlots.length>0&&typeof resolveOriginalAdmission!=='function')||typeof clock!=='function'||![sourceCountryHint,targetCountry].every(country))
  throw fail('PRIVATE_PDF_DRAFT_CONFIGURATION_INVALID');
 const slots=new Set(pdfSlots);
 return Object.freeze({mode:'TEST_ONLY',async draftClaims(input){
  if(!input||Object.keys(input).length!==4||!Object.hasOwn(input,'actor')||
    !label(input.slotId)||!Number.isSafeInteger(input.page)||input.page<1||input.page>80||typeof input.assertCurrent!=='function')
   throw fail('PRIVATE_PDF_DRAFT_REQUEST_INVALID');
  const {slotId,page,assertCurrent}=input,actor=structuredClone(input.actor);
  if((!slots.has(slotId)&&!(dynamicReadback&&/^private-pdf-[a-f0-9]{64}$/.test(slotId)))||actor?.type!=='USER'||![actor.principalId,actor.organizationId,actor.tenantId].every(label))
   throw fail('PRIVATE_PDF_DRAFT_ADMISSION_DENIED');
  function authorized({ledger,artifactStore}){
   const session={};let accepted;
   const native=createCustomerPrivateOriginalIntakeV1({ledger,artifactStore,clock,
    authenticateCustomer:key=>key===session?actor:null,
    resolveOriginalAdmission:details=>{
     const grant=slots.has(slotId)?resolveOriginalAdmission({...details,fieldId}):
      dynamicReadback.resolveOriginalAdmission({...details,fieldId,ledger,artifactStore});
     if(grant?.fieldId!==fieldId||grant?.mediaType!=='application/pdf')return null;
     accepted=structuredClone(grant);return grant;
    }});
   const receipt=native.readbackOriginal(session,{slotId});
   const rights=()=>['READ_FOR_EXTRACTION','EXTRACT_CLAIM'].flatMap(operation=>evaluateRightsReadOnly({
    ledger,rightsPolicyRef:accepted.rightsPolicyRef,subjectRef:receipt.sourceRef,actor,evaluatorPrincipal:accepted.rightsEvaluator,
    operation,purpose:capability,jurisdiction:accepted.jurisdiction,evaluatedAt:new Date(clock()).toISOString(),enforceableObligations:[]
   }).grantRefs);
   return {receipt,refs:rights(),rights};
  }
  await assertCurrent();
  const original=state.withTransaction({write:false,run:runtime=>{
   const {receipt}=authorized(runtime);
   const bytes=new SourceRegistry(runtime).readArtifactBytes(receipt.originalRef);
   if(sourceContentHash(bytes)!==receipt.originalHash)throw fail('PRIVATE_PDF_DRAFT_ORIGINAL_INVALID');
   return {ref:receipt.originalRef,hash:receipt.originalHash,bytes};
  }});
  const pageText=await verifiedPageText(original.bytes,page);
  const titlePage=page===1?pageText:await verifiedPageText(original.bytes,1);
  const explicit=explicitSowingSourceContext(titlePage);
  const phosphorus=proposePhosphorusLabel(page,pageText);
  const context=phosphorus?{...phosphorus.context,titlePageTextHash:digestText(titlePage.text)}:explicit??titleSourceContext(titlePage);
  const version=phosphorus?'1':explicit?'3':originalVersion,contextVersion=phosphorus?phosphorusLabelRevision:explicit?explicitSowingContextRevision:originalContextVersion;
  const {claims,pageTextHash}=phosphorus??(explicit?explicitSowingParameterClaims(page,pageText,context):propose(page,pageText.text,context));
  // The prior enum is retained for UI interoperability; evidence is the title, not the configuration hint.
  const status=context.region&&targetCountry&&context.region!==targetCountry?'OUTSIDE_SOURCE_COUNTRY_HINT_NOT_APPLIED':'PENDING_INDEPENDENT_REVIEW';
  const shape={originalHash:original.hash,page,targetDisposition:status,scientificUse:'NOT_GRANTED_BY_DRAFT',productionAuthority:false};
  await assertCurrent();
  const stored=state.withTransaction({write:claims.length>0,run:runtime=>{
   const {ledger}=runtime;
   const {receipt,refs,rights}=authorized(runtime);
   if(receipt.originalHash!==original.hash||!isDeepStrictEqual(receipt.originalRef,original.ref))
    throw fail('PRIVATE_PDF_DRAFT_ORIGINAL_CHANGED');
   if(!claims.length)return {...shape,reviewState:'NO_SUPPORTED_TEXT_MATCH_REVIEW_REQUIRED',claimCandidateRefs:[],compilationRef:null};
   const identity=digestText(JSON.stringify([fieldId,actor.organizationId,actor.tenantId,slotId,original.ref,page,pageTextHash,contextVersion,context.titlePageTextHash,status,context.region,targetCountry])).slice(7);
   const logicalId='private-pdf-k02:'+identity;
   const validate=result=>{
    const p=result?.semanticPayload;
    if(p?.outputAuthority!=='PROPOSAL_ONLY'||p.sourceArtifactContentHash!==original.hash||
       !isDeepStrictEqual(p.sourceArtifactRef,original.ref)||p.runMetadata?.pageTextHash!==pageTextHash||p.runMetadata?.sourceContextRevision!==contextVersion||
       p.runMetadata?.titlePageTextHash!==context.titlePageTextHash||
       p.claimCandidateRefs?.length!==claims.length)throw fail('PRIVATE_PDF_DRAFT_CONFLICT');
    for(const [i,ref] of p.claimCandidateRefs.entries()){
     const row=ledger.resolve(ref)?.semanticPayload;
     if(row?.authorityClass!=='CANDIDATE_PROPOSAL'||row.sourceArtifactContentHash!==original.hash||
        !isDeepStrictEqual(row.sourceLocator,claims[i].sourceLocator)||
        !isDeepStrictEqual(ledger.resolve(p.sourceContextCandidateRefs[i])?.semanticPayload?.contextFamilies,context.families))throw fail('PRIVATE_PDF_DRAFT_CONFLICT');
    }
    return {...shape,reviewState:'PENDING_INDEPENDENT_REVIEW',claimCandidateRefs:p.claimCandidateRefs,compilationRef:result.ref};
   };
   const previous=ledger.listVersions('ScientificCompilationResult',logicalId).find(r=>r.version===version);
   if(previous)return validate(ledger.resolve(previous));
   const occurredAt=new Date(clock()).toISOString(),auditActor={type:actor.type,id:actor.principalId};
   const registry=new SourceRegistry(runtime);
   const def=createDeterministicCompilerDefinition({ledger,logicalId:logicalId+'/compiler',version,compilerId:'test-only-local-pdf-page',
    implementationVersion:version,configuration:{normalizer:normalizedTextV1},audit:{eventId:logicalId+':def',occurredAt,actor:auditActor}});
   const {result}=new ScientificCompiler({ledger,sourceRegistry:registry}).materializeCompilationProposal({
    compilationLogicalId:logicalId,version,sourceArtifactRef:original.ref,compilerDefinitionRef:def.ref,
    proposal:{claims,runMetadata:{reviewState:'PENDING_INDEPENDENT_REVIEW',pageTextHash,sourceContextRevision:contextVersion,titlePageTextHash:context.titlePageTextHash,documentRegionHint:context.region,
     documentCropHint:context.crop,documentContextEvidence:context.crop?'RETAINED_PDF_TITLE_PAGE':'NOT_REPORTED',targetCountry,targetDisposition:status}},
    audit:{eventId:logicalId+':extract',occurredAt,actor:auditActor,inputRefs:[...new Map(refs.map(r=>[JSON.stringify(r),r])).values()]}
   });
   rights();
   return validate(result);
  }});
  await assertCurrent();
  return Object.freeze(stored);
 }});
}
