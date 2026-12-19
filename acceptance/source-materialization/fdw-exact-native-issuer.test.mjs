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