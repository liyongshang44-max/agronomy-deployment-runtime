import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {openDurableCustomerSourceStateV1} from '../../deploy/adr-pilot-host/customer-source-durable-state.mjs';
import {openCustomerPrivatePdfRuntimeV1} from '../../deploy/adr-pilot-host/customer-private-pdf-runtime-v1.mjs';
import {bootstrapOwnerPrivatePdfTestAuthorityV1,createOwnerPrivatePdfTestAuthorityV1} from '../../deploy/adr-pilot-host/customer-private-pdf-owner-test-authority-v1.mjs';
import {makeSowingPreviewPdf} from './customer-private-pdf-dynamic-customer.fixture.mjs';
const aciar=process.env.GEOX_TEST_ACIAR_MAIZE_PDF;
function fixture(real){
 const origin=real?readFileSync(aciar):makeSowingPreviewPdf();
 const terms=real?execFileSync('/usr/bin/pdftotext',['-f','2','-l','2',aciar,'-']):Buffer.from('Isolated authored test terms, private extraction and faithful review only');
 const dir=mkdtempSync(join(tmpdir(),'owner-source-test-')),statePath=join(dir,'state.json');
 const scope={organizationId:'isolated-org',tenantId:'isolated-tenant'},person=id=>({type:'USER',principalId:id,...scope});
 const manager=person('isolated-manager'),reviewer=person('isolated-independent-reviewer');
 const authorization={mode:'TEST_ONLY',status:'ACTIVE_OWNER_APPROVED_SOURCE_FAITHFUL_TEST_ONLY',approvalRef:'isolated-owner-explicit-source-approval',
   fieldId:'field-test',sourceSelection:'approved-original',sourceTitle:real?'ACIAR Field Crop Manual Maize':'Authored PDF source',jurisdiction:'KH',originalHash:sourceContentHash(origin),
   originLocator:real?'https://www.aciar.gov.au/sites/default/files/legacy/node/8919/maize%20manual%2072dpi.pdf':'https://example.invalid/authored',originEvidenceId:'isolated-origin-proof',
   rightsEvidenceHash:sourceContentHash(terms),rightsEvidenceDescription:'Isolated test approval, private original and source-faithfulness only; no scientific-use or publication',
   rightsOwner:person('isolated-owner'),manager,reviewer,validFrom:'2026-12-23T10:00:00.000Z',validUntil:'2026-12-23T12:00:00.000Z'};
 let current=structuredClone(authorization),now=Date.parse('2026-12-23T11:00:00.000Z');
 const options={testOnly:true,statePath,authorization,readCurrentAuthorization:()=>current,originalBytes:origin,rightsEvidenceBytes:terms,clock:()=>now};
 const route={mode:'TEST_ONLY',fieldId:authorization.fieldId,approvalRef:'separate-route-approval',validUntil:authorization.validUntil,pdfSlots:[],sourceSelections:[authorization.sourceSelection],structuredSlots:[]};
 return {origin,dir,statePath,manager,reviewer,authorization,options,route,close:()=>rmSync(dir,{recursive:true,force:true}),revoke(){current=null;},expire(){now=Date.parse(authorization.validUntil);}};
}
for(const real of [false,true])test(real?'owner-authorized exact public original in isolated native role/right flow':'owner-authorized exact authored original in isolated native role/right flow',{skip:real&&!aciar},async()=>{
 const f=fixture(real);let runtime;
 const assertCurrent=async()=>{};
 try{
  assert.throws(()=>bootstrapOwnerPrivatePdfTestAuthorityV1({...f.options,testOnly:false}));
  assert.equal(existsSync(f.statePath),false);
  assert.throws(()=>bootstrapOwnerPrivatePdfTestAuthorityV1({...f.options,rightsEvidenceBytes:Buffer.from('other evidence')}),/EXACT_ORIGIN_EVIDENCE_REQUIRED/);
  assert.equal(existsSync(f.statePath),false);
  const refs=bootstrapOwnerPrivatePdfTestAuthorityV1(f.options);
  const before=openDurableCustomerSourceStateV1({statePath:f.statePath});assert.equal(before.counts().objects,0);before.close();
  assert.throws(()=>bootstrapOwnerPrivatePdfTestAuthorityV1(f.options));
  const a=createOwnerPrivatePdfTestAuthorityV1({...f.options,refs});
  const config={testOnly:true,statePath:f.statePath,route:f.route,authority:{...a.authority,assertRouteAdmission:()=>a.current()},clock:f.options.clock};
  runtime=openCustomerPrivatePdfRuntimeV1(config);
  const input={actor:f.manager,sourceSelection:f.authorization.sourceSelection,assertCurrent,readBytes:async()=>f.origin};
  await assert.rejects(runtime.registrationPort.registerOriginal({...input,actor:f.reviewer}));
  await assert.rejects(runtime.registrationPort.registerOriginal({...input,readBytes:async()=>Buffer.from('%PDF-other')}));
  const receipt=await runtime.registrationPort.registerOriginal(input);
  assert.equal(receipt.originalHash,f.authorization.originalHash);
  assert.equal((await runtime.registrationPort.registerOriginal(input)).originalHash,receipt.originalHash);
  const candidate=await runtime.draftPort.draftClaims({actor:f.manager,slotId:receipt.slotId,page:real?22:1,assertCurrent});
  const review={actor:f.reviewer,slotId:receipt.slotId,assertCurrent,compilationRef:candidate.compilationRef};
  const rows=await runtime.reviewerPort.listCandidates(review);
  assert.equal(rows.candidates.length,2);
  await assert.rejects(runtime.reviewerPort.listCandidates({...review,actor:f.manager}));
  const saved=await runtime.reviewerPort.reviewCandidate({...review,claimCandidateRef:rows.candidates[0].claimCandidateRef,disposition:'REJECT_SOURCE_FAITHFUL',reasonCodes:['MATERIAL_SOURCE_CONTEXT_OMITTED']});
  assert.equal(saved.productionAuthority,false);
  const plan={scope:{field_id:f.authorization.fieldId,tenant_id:f.manager.tenantId,project_id:'project',group_id:'group'},season_id:'season'};
  assert.throws(()=>runtime.projectSowing({},plan));
  assert.throws(()=>runtime.projectPhosphorus({},{...plan,program_fact_id:'plan'}));
  runtime.close();runtime=undefined;
  const state=openDurableCustomerSourceStateV1({statePath:f.statePath});
  state.withTransaction({write:false,run:({ledger})=>{
   const records=ledger.exportSnapshot().records,grants=records.filter(r=>r.ref.kind==='RightsGrant'),artifact=grants.filter(r=>r.semanticPayload.subjectRef.kind==='SourceArtifact');
   assert.equal(artifact.length,1);assert.deepEqual(artifact[0].semanticPayload.rules.map(x=>x.operation),['DISPLAY_EXCERPT']);
   assert.equal(artifact[0].semanticPayload.grantee.principalId,f.reviewer.principalId);
   assert(!grants.flatMap(x=>x.semanticPayload.rules).some(x=>['USE_FOR_PRODUCTION_DECISION','REDISTRIBUTE','EXPORT','TRAIN_MODEL'].includes(x.operation)));
   assert.equal(records.filter(r=>r.ref.kind==='RoleAssignment').length,1);assert(!records.some(r=>['QualifiedKnowledge','KnowledgeRelease','Deployment'].includes(r.ref.kind)));
  }});state.close();
  runtime=openCustomerPrivatePdfRuntimeV1(config);
  assert.deepEqual((await runtime.reviewerPort.listCandidates(review)).candidates[0].reviewRef,saved.reviewRef);
  f.revoke();await assert.rejects(runtime.dynamicReadback.listOriginals({actor:f.manager,sourceSelection:f.authorization.sourceSelection,assertCurrent}));
  await assert.rejects(runtime.reviewerPort.listCandidates(review));
 }finally{runtime?.close();f.close();}
});
test('uncurrent approval cannot seed checkpoint, same actor cannot be independent reviewer',()=>{
 const f=fixture(false);
 try{
  const same={...f.authorization,reviewer:f.manager};
  assert.throws(()=>bootstrapOwnerPrivatePdfTestAuthorityV1({...f.options,authorization:same,readCurrentAuthorization:()=>same}),/INDEPENDENT_IDENTITIES/);
  f.revoke();assert.throws(()=>bootstrapOwnerPrivatePdfTestAuthorityV1(f.options),/AUTHORIZATION_NOT_CURRENT/);
  assert.equal(existsSync(f.statePath),false);
 }finally{f.close();}
});
test('a malformed independent excerpt selection cannot persist unauthorized rights or partial original',async()=>{
 const f=fixture(false);let runtime;
 try{
  const refs=bootstrapOwnerPrivatePdfTestAuthorityV1(f.options),a=createOwnerPrivatePdfTestAuthorityV1({...f.options,refs});
  const authority={...a.authority,resolveApprovedArtifactExcerpt:input=>({...a.authority.resolveApprovedArtifactExcerpt(input),reviewer:f.manager}),assertRouteAdmission:()=>a.current()};
  runtime=openCustomerPrivatePdfRuntimeV1({testOnly:true,statePath:f.statePath,route:f.route,authority,clock:f.options.clock});
  const input={actor:f.manager,sourceSelection:f.authorization.sourceSelection,assertCurrent:async()=>{},readBytes:async()=>f.origin};
  await assert.rejects(runtime.registrationPort.registerOriginal(input),/APPROVED_EXCERPT_DENIED/);
  runtime.close();runtime=undefined;
  const state=openDurableCustomerSourceStateV1({statePath:f.statePath});assert.equal(state.counts().objects,0);state.close();
 }finally{runtime?.close();f.close();}
});
test('independent revocation is never re-issued by uploading the same original',async()=>{
 const {publishRightsRevocation}=await import('../../packages/rights-authority/src/index.mjs');
 const f=fixture(false);let runtime;
 try{
  const refs=bootstrapOwnerPrivatePdfTestAuthorityV1(f.options);
  assert.throws(()=>createOwnerPrivatePdfTestAuthorityV1({...f.options,refs:{...refs,sourceRef:refs.rightsEvidenceRef}}),/NATIVE_REFS_REQUIRED/);
  const a=createOwnerPrivatePdfTestAuthorityV1({...f.options,refs}),config={testOnly:true,statePath:f.statePath,route:f.route,authority:{...a.authority,assertRouteAdmission:()=>a.current()},clock:f.options.clock};
  const assertCurrent=async()=>{},input={actor:f.manager,sourceSelection:f.authorization.sourceSelection,assertCurrent,readBytes:async()=>f.origin};
  runtime=openCustomerPrivatePdfRuntimeV1(config);
  const receipt=await runtime.registrationPort.registerOriginal(input);
  const candidate=await runtime.draftPort.draftClaims({actor:f.manager,slotId:receipt.slotId,page:1,assertCurrent});
  runtime.close();runtime=undefined;
  const state=openDurableCustomerSourceStateV1({statePath:f.statePath});
  state.withTransaction({write:true,run:({ledger})=>{
   const g=ledger.exportSnapshot().records.find(r=>r.ref.kind==='RightsGrant'&&r.semanticPayload.subjectRef.kind==='SourceArtifact');
   const now=new Date(f.options.clock()).toISOString(),owner=f.authorization.rightsOwner;
   publishRightsRevocation({ledger,logicalId:'independent-owner-revocation',version:'1',rightsGrantRef:g.ref,effectiveAt:now,reasonCodes:['LICENSE_TERMINATED'],revokerPrincipal:owner,audit:{eventId:'independent-revocation',occurredAt:now,actor:{id:owner.principalId,type:owner.type}}});
  }});state.close();
  runtime=openCustomerPrivatePdfRuntimeV1(config);
  assert.equal((await runtime.registrationPort.registerOriginal(input)).originalHash,receipt.originalHash);
  await assert.rejects(runtime.reviewerPort.listCandidates({actor:f.reviewer,slotId:receipt.slotId,compilationRef:candidate.compilationRef,assertCurrent}),/RIGHTS_DENIED|denied|DENIED/);
  runtime.close();runtime=undefined;
  const again=openDurableCustomerSourceStateV1({statePath:f.statePath});again.withTransaction({write:false,run:({ledger})=>{
   assert.equal(ledger.exportSnapshot().records.filter(r=>r.ref.kind==='RightsGrant'&&r.semanticPayload.subjectRef.kind==='SourceArtifact').length,1);
  }});again.close();
 }finally{runtime?.close();f.close();}
});
