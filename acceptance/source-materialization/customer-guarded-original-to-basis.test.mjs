import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDurableCustomerSourceStateV1} from '../../deploy/adr-pilot-host/customer-source-durable-state.mjs';
import {listenCustomerOriginalToBasisFixture,qualificationFixtureFields,qualificationFixtureSlot,qualificationFixtureOriginal} from './customer-original-to-basis.fixture.mjs';

test('guarded exact admin original survives restart and separately qualified review',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'adr-guarded-basis-'));
 const statePath=join(directory,'current.json');
 let active=true, fixture;
 try {
  fixture=await listenCustomerOriginalToBasisFixture({
   openState:(bootstrapLedger,beforePublish)=>openDurableCustomerSourceStateV1({statePath,bootstrapLedger,beforePublish}),
   reopenState:beforePublish=>openDurableCustomerSourceStateV1({statePath,beforePublish}),
   hasCurrentAdmin:()=>active
  });
  const actor={type:'USER',principalId:'isolated-fdw-admin',organizationId:'isolated-fdw-org',tenantId:'isolated-fdw-tenant'};
  const port=fixture.createGuardedOriginalPort(actor);
  const initial=fixture.counts();
  const request={actor,slotId:qualificationFixtureSlot,bytes:Buffer.from(qualificationFixtureOriginal)};
  await assert.rejects(port.intakeOriginal({...request,assertCurrent:async()=>{active=false;return true;}}));
  assert.deepEqual(fixture.counts(),initial);
  active=true;
  const receipt=await port.intakeOriginal({...request,assertCurrent:async()=>true});
  assert.deepEqual(fixture.guardedReceipt(),receipt);
  await fixture.restart();
  assert.deepEqual(await port.readbackOriginal({...request,assertCurrent:async()=>true}),receipt);
  await fixture.admitAndQualify(receipt);
  await fixture.restart();
  for(const field of qualificationFixtureFields)await fixture.confirmActivation(field);
  active=false;
  await assert.rejects(port.readbackOriginal({...request,assertCurrent:async()=>true}));
  await fixture.revokeScientificUse();
 }finally {try{await fixture?.close();}finally{await rm(directory,{recursive:true,force:true});}}
});
