// Isolated loopback test entry point. Never imported by the pilot server.
// Uses the pilot's trusted token binding shape, without SYNTHETIC_SMOKE bypass.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createCustomerPrivateOriginalIntakeV1 } from './customer-private-original-intake-v1.mjs';
import { createReviewedSowingFieldProjectionV1 } from './reviewed-sowing-field-projection-v1.mjs';
import { renderCustomerPdfReviewerWorkbenchV1 } from './customer-pdf-review-workbench-v1.mjs';

const routes=new Map([
 ['/test-only/customer-sources/original','customerSourceOriginalIntake'],
 ['/test-only/customer-sources/original/readback','customerSourceOriginalReadback'],
 ['/test-only/customer-sources/reviewed-sowing/activate','customerSourceReviewedSowingActivation']
]);
const operations=new Set(routes.values());
const reviewerWorkbenchPath='/test-only/customer-sources/private-pdf/reviewer/workbench';
const reviewerRoutes=new Map([
 ['/test-only/customer-sources/private-pdf/reviewer/originals','listOriginals'],
 ['/test-only/customer-sources/private-pdf/reviewer/compilations','listCompilations'],
 ['/test-only/customer-sources/private-pdf/reviewer/candidates','listCandidates'],
 ['/test-only/customer-sources/private-pdf/reviewer/decision','reviewCandidate']
]);
const inputLimit=256*1024;
const originalLimit=128*1024;
const exact=(r,ks)=>r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).length===ks.length&&ks.every(k=>Object.hasOwn(r,k));
const fail=(httpStatus,code)=>{throw Object.assign(new Error(code),{httpStatus,code});};
const principalIdentity=p=>JSON.stringify({principalId:p.principalId,type:p.type,organizationId:p.organizationId,tenantId:p.tenantId??null,programIds:[...(p.programIds??[])].sort()});
function checkPrincipal(p,op,tokenOperationPolicies,reviewerScope){
 if(p?.type!=='USER'||typeof p.principalId!=='string'||!p.principalId||!p.organizationId||!p.tenantId)fail(401,'CUSTOMER_SOURCE_UNAUTHENTICATED');
 // A reviewer-only listener must never accept the manager or another scope,
 // even if a transport policy accidentally names a reviewer operation.
 if(reviewerScope&&(p.principalId===reviewerScope.managerPrincipalId||p.organizationId!==reviewerScope.organizationId||p.tenantId!==reviewerScope.tenantId))fail(404,'CUSTOMER_SOURCE_NOT_ENABLED');
 const allowed=tokenOperationPolicies.get(principalIdentity(p));
 if(!Array.isArray(allowed)||!allowed.includes(op))fail(404,'CUSTOMER_SOURCE_NOT_ENABLED');
 return structuredClone(p);
}
function authorize(req, op, tokenBindings, tokenOperationPolicies, reviewerScope){
 const match=/^Bearer ([A-Za-z0-9._~+\/=-]{1,2048})$/.exec(req.headers.authorization??'');
 return checkPrincipal(match?tokenBindings.get(match[1]):null,op,tokenOperationPolicies,reviewerScope);
}
// Only a trusted executable host may supply the existing provider verifier.
// No unverified token decoding, token-map fallback, or role creation occurs.
async function authorizeReviewer(req,op,tokenBindings,tokenOperationPolicies,reviewerScope,resolveReviewerCredential){
 if(!resolveReviewerCredential)return authorize(req,op,tokenBindings,tokenOperationPolicies,reviewerScope);
 const match=/^Bearer ([A-Za-z0-9._~+\/=-]{1,16384})$/.exec(req.headers.authorization??'');
 if(!match)fail(401,'CUSTOMER_SOURCE_UNAUTHENTICATED');
 let p;try{p=await resolveReviewerCredential(match[1]);}catch{fail(401,'CUSTOMER_SOURCE_UNAUTHENTICATED');}
 return checkPrincipal(p,op,tokenOperationPolicies,reviewerScope);
}
async function readJson(req,limit=inputLimit){
 if(req.headers['content-type']!=='application/json')fail(415,'CUSTOMER_SOURCE_MEDIA_UNSUPPORTED');
 const chunks=[];let total=0;
 if(Number(req.headers['content-length'])>limit){req.resume();fail(413,'CUSTOMER_SOURCE_INPUT_TOO_LARGE');}
 for await(const chunk of req.iterator({destroyOnReturn:false})){total+=chunk.length;if(total>limit){req.resume();fail(413,'CUSTOMER_SOURCE_INPUT_TOO_LARGE');}chunks.push(chunk);}
 try{return JSON.parse(Buffer.concat(chunks,total).toString('utf8'));}catch{fail(400,'CUSTOMER_SOURCE_REQUEST_INVALID');}
}
function originalInput(body){
 if(!exact(body,['slotId','original_utf8'])||typeof body.original_utf8!=='string')fail(400,'CUSTOMER_SOURCE_REQUEST_INVALID');
 const bytes=Buffer.from(body.original_utf8,'utf8');
 if(bytes.length>originalLimit)fail(413,'CUSTOMER_SOURCE_INPUT_TOO_LARGE');
 // Test-only one structured row. Round trip denies duplicate keys, ambiguous
 // number representations, invalid UTF-16, unstructured PDF, and trailing text.
 let row;try{row=JSON.parse(body.original_utf8);}catch{fail(415,'CUSTOMER_SOURCE_MEDIA_UNSUPPORTED');}
 if(bytes.toString('utf8')!==body.original_utf8||row?.schema!=='GEOX_SOWING_PARAMETER_ROW_V1'||JSON.stringify(row)!==body.original_utf8)fail(415,'CUSTOMER_SOURCE_MEDIA_UNSUPPORTED');
 return {slotId:body.slotId,bytes};
}
function respond(res,status,data){
 res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});
 res.end(JSON.stringify(data));
}
function errorResponse(e){
 if(e?.httpStatus)return [e.httpStatus,e.code];
 const code=String(e?.code??'');
 if(code.includes('REQUEST_INVALID'))return [400,'CUSTOMER_SOURCE_REQUEST_INVALID'];
 if(code==='PRIVATE_PDF_REVIEW_ALREADY_RECORDED')return [409,'CUSTOMER_SOURCE_REVIEW_ALREADY_RECORDED'];
 if(code.startsWith('PRIVATE_PDF_REVIEW_EXPLICIT_CONTEXT')||code==='PRIVATE_PDF_REVIEW_NEEDS_FULL_CONTEXT')return [422,'CUSTOMER_SOURCE_REVIEW_CONTEXT_REQUIRED'];
 if(code.includes('EXACT_BYTES_MISMATCH')||code.includes('VERSION_CONFLICT'))return [409,'CUSTOMER_SOURCE_VERSION_MISMATCH'];
 if(code.includes('NOT_RETAINED'))return [404,'CUSTOMER_SOURCE_NOT_RETAINED'];
 if(code.includes('PERSISTENCE')||code.includes('TRUSTED_PORTS_REQUIRED'))return [503,'CUSTOMER_SOURCE_PERSISTENCE_UNCONFIRMED'];
 if(/DENIED|QUALIFIED_USE|QUALIFIED_KNOWLEDGE|SOWING_PROJECTION|RIGHTS_/.test(code))return [403,'CUSTOMER_SOURCE_SELECTION_DENIED'];
 return [503,'CUSTOMER_SOURCE_UNAVAILABLE'];
}

export async function listenIsolatedCustomerSourceHostV1({
 enabled=false,tokenBindings,tokenOperationPolicies,withTransaction,resolveOriginalAdmission,resolveFieldSelection,reviewerPort,reviewerWorkbench,reviewerScope,resolveReviewerCredential,clock=Date.now
}={}){
 if(reviewerScope!==undefined&&(!exact(reviewerScope,['managerPrincipalId','organizationId','tenantId'])||!Object.values(reviewerScope).every(x=>typeof x==='string'&&x.length>0)||!reviewerPort||!reviewerWorkbench||withTransaction!==undefined||resolveOriginalAdmission!==undefined||resolveFieldSelection!==undefined))fail(503,'CUSTOMER_SOURCE_CONFIGURATION_REQUIRED');
 if(reviewerScope)reviewerScope=Object.freeze({...reviewerScope});
 const live=resolveReviewerCredential!==undefined;
 if(live&&(!reviewerScope||typeof resolveReviewerCredential!=='function'||tokenBindings!==undefined))fail(503,'CUSTOMER_SOURCE_CONFIGURATION_REQUIRED');
 if(enabled===true&&((!live&&!(tokenBindings instanceof Map))||!(tokenOperationPolicies instanceof Map)
  ||(!reviewerScope&&(typeof withTransaction!=='function'||typeof resolveOriginalAdmission!=='function'||typeof resolveFieldSelection!=='function'))
  ||typeof clock!=='function'||reviewerPort!==undefined&&(reviewerPort?.mode!=='TEST_ONLY'||typeof reviewerPort.listOriginals!=='function'||typeof reviewerPort.listCompilations!=='function'||
   typeof reviewerPort.listCandidates!=='function'||typeof reviewerPort.reviewCandidate!=='function')||reviewerWorkbench!==undefined&&(!reviewerPort||typeof reviewerWorkbench!=='function')))fail(503,'CUSTOMER_SOURCE_CONFIGURATION_REQUIRED');
 let writes=Promise.resolve();
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'http://127.0.0.1');
   if(enabled===true&&req.method==='GET'&&url.pathname===reviewerWorkbenchPath&&reviewerWorkbench){
    if(url.search)fail(400,'CUSTOMER_SOURCE_REQUEST_INVALID');
    const op='customerSourcePdfReviewer:workbench';
    const actor=await authorizeReviewer(req,op,tokenBindings,tokenOperationPolicies,reviewerScope,resolveReviewerCredential),identity=principalIdentity(actor);
    const assertCurrent=async()=>{if(principalIdentity(await authorizeReviewer(req,op,tokenBindings,tokenOperationPolicies,reviewerScope,resolveReviewerCredential))!==identity)
     fail(401,'CUSTOMER_SOURCE_UNAUTHENTICATED');};
    const request=()=>reviewerPort.listOriginals({actor,assertCurrent});
    const promise=writes.then(request,request);
    writes=promise.then(()=>undefined,()=>undefined);
    if(!(await promise).length)fail(403,'CUSTOMER_SOURCE_SELECTION_DENIED');
    const nonce=randomBytes(16).toString('hex'),html=reviewerWorkbench({nonce});
    if(typeof html!=='string'||Buffer.byteLength(html)>128*1024)fail(503,'CUSTOMER_SOURCE_CONFIGURATION_REQUIRED');
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',
     'referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+
      "'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    return res.end(html);
   }
   const reviewMethod=reviewerRoutes.get(url.pathname);
   const op=reviewMethod?'customerSourcePdfReviewer:'+reviewMethod:routes.get(url.pathname);
   if(enabled!==true||req.method!=='POST'||(reviewMethod?!reviewerPort:reviewerScope||!operations.has(op)))return respond(res,404,{code:'CUSTOMER_SOURCE_NOT_ENABLED'});
   if(url.search)fail(400,'CUSTOMER_SOURCE_REQUEST_INVALID');
   const sessionIdentity=principalIdentity(reviewMethod?await authorizeReviewer(req,op,tokenBindings,tokenOperationPolicies,reviewerScope,resolveReviewerCredential):authorize(req,op,tokenBindings,tokenOperationPolicies,reviewerScope));
   const body=await readJson(req,reviewMethod?8192:inputLimit);
   if(reviewMethod){
    const keys=[...(reviewMethod==='listOriginals'?[]:['slotId']),...(['listOriginals','listCompilations'].includes(reviewMethod)?[]:['compilationRef']),
     ...(reviewMethod==='reviewCandidate'?['claimCandidateRef','disposition','reasonCodes',...(Object.hasOwn(body??{},'contextAdjudication')?['contextAdjudication']:[])]:[])];
    if(!exact(body,keys))fail(400,'CUSTOMER_SOURCE_REQUEST_INVALID');
    const principal=async()=>{
     const current=await authorizeReviewer(req,op,tokenBindings,tokenOperationPolicies,reviewerScope,resolveReviewerCredential);
     if(principalIdentity(current)!==sessionIdentity)fail(401,'CUSTOMER_SOURCE_UNAUTHENTICATED');
     return current;
    };
    // Same serialized host and same supplied store; never nests a native transaction.
    const request=async()=>reviewerPort[reviewMethod]({...body,actor:await principal(),assertCurrent:async()=>{await principal();}});
    const promise=writes.then(request,request);
    writes=promise.then(()=>undefined,()=>undefined);
    return respond(res,reviewMethod==='reviewCandidate'?201:200,await promise);
   }
   const isIntake=op==='customerSourceOriginalIntake';
   const isRead=op==='customerSourceOriginalReadback';
   const checked=isIntake?originalInput(body):body;
   const request=()=>withTransaction({write:isIntake,run:({ledger,artifactStore})=>{
    const principal=authorize(req,op,tokenBindings,tokenOperationPolicies,reviewerScope);
    if(principalIdentity(principal)!==sessionIdentity)fail(401,'CUSTOMER_SOURCE_UNAUTHENTICATED');
    // Bind the adapters to the server-authenticated session, never request actor/scope.
    const session=Object.freeze({});
    const common={ledger,artifactStore,clock,authenticateCustomer:s=>s===session?principal:null};
    if(isIntake||isRead){
     const intake=createCustomerPrivateOriginalIntakeV1({...common,resolveOriginalAdmission:details=>{
      const grant=resolveOriginalAdmission(details);
      return grant?.mediaType==='text/plain'?grant:null;
     }});
     return isIntake?intake.intakeOriginal(session,checked):intake.readbackOriginal(session,checked);
    }
    const {reviewed_reference_pin,common:chain,field_grant_ref,boundary_sha256}=createReviewedSowingFieldProjectionV1({...common,resolveFieldSelection}).project(session,checked);
    return {status:'QUALIFIED_REFERENCE_PROJECTED_TEST_ONLY',reviewed_reference_pin,chain,field_grant_ref,boundary_sha256,productionAuthority:false};
   }});
   const promise=writes.then(request,request);
   writes=promise.then(()=>undefined,()=>undefined);
   const output=await promise;
   return respond(res,isIntake?201:200,output);
  }catch(e){const [status,code]=errorResponse(e);if(!res.headersSent)respond(res,status,{code});}
 });
 await new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});
 });
 return server;
}

// Reuse the existing independent reviewer HTTP surface with the already-open
// private PDF runtime. This is deliberately not a bootstrap or a second state
// writer. The executable host supplies its existing trusted, live token maps;
// neither transport policy nor the same-field route grants scientific rights.
export async function listenCustomerPrivatePdfReviewerV1({runtime,managerPrincipal,tokenBindings,tokenOperationPolicies,resolveReviewerCredential,clock=Date.now}={}){
 const live=resolveReviewerCredential!==undefined;
 if(runtime?.mode!=='TEST_ONLY'||runtime.binding?.mode!=='TEST_ONLY'||managerPrincipal?.type!=='USER'||
    typeof runtime.close!=='function'||typeof runtime.registerReviewerClose!=='function'||typeof runtime.dynamicReadback?.readOriginal!=='function'||
    !runtime.reviewerPort||!(tokenOperationPolicies instanceof Map)||
    (live?(typeof resolveReviewerCredential!=='function'||tokenBindings!==undefined):!(tokenBindings instanceof Map)))
  fail(503,'CUSTOMER_SOURCE_CONFIGURATION_REQUIRED');
 let server,cancelled=false;
 const release=runtime.registerReviewerClose(()=>{
  cancelled=true;
  if(server){server.close();server.closeIdleConnections?.();}
 });
 try{
  server=await listenIsolatedCustomerSourceHostV1({enabled:true,tokenBindings,tokenOperationPolicies,
   reviewerPort:runtime.reviewerPort,reviewerWorkbench:args=>renderCustomerPdfReviewerWorkbenchV1({...args,sessionGateway:live}),resolveReviewerCredential,clock,
   reviewerScope:{managerPrincipalId:managerPrincipal.principalId,organizationId:managerPrincipal.organizationId,tenantId:managerPrincipal.tenantId}});
  if(cancelled){server.close();server.closeIdleConnections?.();fail(503,'CUSTOMER_SOURCE_RUNTIME_CLOSED');}
  server.once('close',release);
  return server;
 }catch(e){release();throw e;}
}
