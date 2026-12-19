import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { issueNativeFdWOriginalFixture } from './fdw-exact-native-issuer.fixture.mjs';

test('native fixture scopes grants to verified immutable FDW claims and revokes',async()=>{
 const d=await mkdtemp(join(tmpdir(),'fdw-issuer-'));
 const statePath=join(d,'state.json');
 const expected={issuer:'https://auth.fdw.localhost:18443/realms/fdw-local',
  subject:'4312cb09-2592-4dcc-8e37-7728d1bbd769',organizationId:'test-org',tenantId:'test-tenant',slotId:'test-slot'};
 const session=Object.freeze({});
 const originalUtf8='synthetic acceptance only';
 const config={statePath,expected,session,originalUtf8};
 let fixture;
 try{
  await assert.rejects(issueNativeFdWOriginalFixture({...config,verifyCurrentApplicant:async()=>({...expected,subject:'another'})}),/EXACT_APPLICANT/);
  await assert.rejects(stat(statePath),{code:'ENOENT'});
  fixture=await issueNativeFdWOriginalFixture({...config,verifyCurrentApplicant:async s=>{assert.equal(s,session);return expected;}});
  assert.equal(fixture.actor.principalId,expected.subject);
  assert.ok(Date.parse(fixture.expiresAt)>Date.now());
  const req={actor:fixture.actor,slotId:expected.slotId,bytes:Buffer.from(originalUtf8),assertCurrent:async()=>true};
  await assert.rejects(fixture.port.intakeOriginal({...req,assertCurrent:async()=>false}));
  const receipt=await fixture.port.intakeOriginal(req);
  assert.deepEqual(await fixture.port.readbackOriginal(req),receipt);
  fixture.revoke();
  await assert.rejects(fixture.port.intakeOriginal(req));
  await assert.rejects(fixture.port.readbackOriginal(req));
 }finally{fixture?.close();await rm(d,{recursive:true,force:true});}
});

test('persisted uploaded original needs separate live review and yields exact field projection',async()=>{
 const d=await mkdtemp(join(tmpdir(),'fdw-reviewed-'));
 const {qualificationFixtureOriginal}=await import('./customer-original-to-basis.fixture.mjs');
 const issuer='https://auth.fdw.localhost:18443/realms/fdw-local', organizationId='test-org',tenantId='test-tenant';
 const id=n=>'4312cb09-2592-4dcc-8e37-7728d1bbd76'+n;
 const claims=subject=>({issuer,subject,organizationId,tenantId});
 const scope={tenant_id:tenantId,project_id:'p-exact',group_id:'g-exact',field_id:'f-exact'};
 const season_id='season-exact', slotId='test-slot';
 const valid_from=new Date().toISOString(),valid_until=new Date(Date.now()+600_000).toISOString();
 const {schema,density,depth_cm,...saved}=JSON.parse(qualificationFixtureOriginal);
 let fieldActive=true,fixture;
 const selection=()=>fieldActive?{status:'ACTIVE',usage:'CUSTOMER_INTERNAL_TEST_ONLY_SOWING_REFERENCE',scope,season_id,
  organizationId,principalId:id(4),field_grant_ref:'field-grant-exact',boundary_sha256:'a'.repeat(64),
  valid_from,valid_until,issued_at:valid_from,jurisdiction:'NL',saved}:null;
 const request={manager:claims(id(4)),scope,season_id,resolveFieldSelection:selection};
 try {
  fixture=await issueNativeFdWOriginalFixture({statePath:join(d,'state.json'),expected:{...claims(id(1)),slotId},session:{},
   originalUtf8:qualificationFixtureOriginal,verifyCurrentApplicant:async()=>claims(id(1)),
   reviewAuthority:{reviewerSubject:id(2),approverSubject:id(3),managerSubject:id(4),verifyReviewer:async s=>claims(s),verifyApprover:async s=>claims(s)}});
  const receipt=await fixture.port.intakeOriginal({actor:fixture.actor,slotId,bytes:Buffer.from(qualificationFixtureOriginal),assertCurrent:async()=>true});
  assert.throws(()=>fixture.projectReviewedOriginal(request));
  await assert.rejects(fixture.reviewUploadedOriginal({reviewerSession:id(1),approverSession:id(3)}));
  assert.throws(()=>fixture.projectReviewedOriginal(request));
  const reviewed=await fixture.reviewUploadedOriginal({reviewerSession:id(2),approverSession:id(3)});
  assert.deepEqual(reviewed.originalRef,receipt.originalRef);
  const p=fixture.projectReviewedOriginal(request);
  assert.deepEqual(p.common.originalRef,receipt.originalRef);
  assert.equal(p.reviewed_reference.scope.field_id,scope.field_id);
  assert.deepEqual(fixture.projectReviewedOriginal({...request,expectedPin:p.reviewed_reference_pin}),p);
  assert.throws(()=>fixture.projectReviewedOriginal({...request,expectedPin:{...p.reviewed_reference_pin,sha256:'0'.repeat(64)}}));
  fieldActive=false;
  assert.throws(()=>fixture.projectReviewedOriginal(request));
  fieldActive=true;
  fixture.revokeManagerScientificUse();
  assert.throws(()=>fixture.projectReviewedOriginal(request));
  assert.throws(()=>fixture.projectReviewedOriginal({...request,expectedPin:p.reviewed_reference_pin}));
  assert.deepEqual(await fixture.port.readbackOriginal({actor:fixture.actor,slotId,assertCurrent:async()=>true}),receipt);
 } finally {fixture?.close();await rm(d,{recursive:true,force:true});}
});