import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {AuthorityLedger} from '../../packages/provenance/src/index.mjs';
import {SourceRegistry} from '../../packages/source-registry/src/index.mjs';
import {openDurableCustomerSourceStateV1} from './customer-source-durable-state.mjs';

test('guard retains the local writer lock, never exposes a denied stage, and preserves sync mode',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'adr-guarded-stage-'));
 const path=join(dir,'state.json');
 try{
  const state=openDurableCustomerSourceStateV1({statePath:path,bootstrapLedger:new AuthorityLedger()});
  const add=({ledger},id)=>new SourceRegistry({ledger}).registerSource({
   sourceType:'PROTOCOL',title:'fixture',ownership:{organizationId:'test-org',tenantId:'test-tenant'},
   logicalId:id,version:'1',audit:{eventId:'add-'+id,occurredAt:'2026-12-19T00:00:00.000Z',actor:{type:'USER',id:'fixture'}}});
  const before=readFileSync(path);
  let settle;
  let stagedPort;
  const pending=state.withGuardedWrite({run:ctx=>{stagedPort=ctx.artifactStore;return add(ctx,'denied');},
   assertBeforeCommit:()=>new Promise(resolve=>{settle=resolve;})});
  assert.deepEqual(readFileSync(path),before);
  assert.ok(readdirSync(dir).some(f=>f.endsWith('.tmp')));
  assert.throws(()=>state.withTransaction({write:true,run:()=>{}}),/TRANSACTION_UNAVAILABLE/);
  assert.throws(()=>state.close(),/TRANSACTION_STILL_OPEN/);
  assert.throws(()=>openDurableCustomerSourceStateV1({statePath:path}),/ALREADY_OPEN/);
  assert.throws(()=>stagedPort.putForScope({},Buffer.from('x')),/READ_ONLY/);
  settle(false);
  await assert.rejects(pending,/COMMIT_AUTHORIZATION_DENIED/);
  assert.deepEqual(readFileSync(path),before);
  assert.deepEqual(readdirSync(dir),['state.json']);
  await assert.rejects(state.withGuardedWrite({run:ctx=>add(ctx,'error'),assertBeforeCommit:async()=>{throw Error('revoked');}}),/revoked/);
  assert.deepEqual(readFileSync(path),before);
  await state.withGuardedWrite({run:ctx=>add(ctx,'allowed'),assertBeforeCommit:async()=>true});
  assert.equal(state.counts().records.Source,1);
  state.withTransaction({write:true,run:ctx=>add(ctx,'legacy')});
  assert.equal(state.counts().records.Source,2);
  state.close();
  const reopened=openDurableCustomerSourceStateV1({statePath:path});
  assert.equal(reopened.counts().records.Source,2);
  reopened.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
