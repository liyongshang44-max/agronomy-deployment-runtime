import test from 'node:test';
import assert from 'node:assert/strict';
import {createIsolatedCustomerOriginalAdmissionV1 as create} from './customer-original-acceptance-scope-v1.mjs';
const scope={organizationId:'test-org',tenantId:'test-tenant',principalId:'test-admin'};
const actor={...scope,type:'USER'};
const validFrom='2026-12-19T06:00:00.000Z', validUntil='2026-12-19T08:00:00.000Z';
const slotId='test-original', operation='INTAKE_ORIGINAL', at='2026-12-19T07:00:00.000Z';
const request={actor,slotId,operation,at};
const grant={...scope,slotId,operation,status:'ACTIVE',validFrom,validUntil};
const acceptanceId='isolated-run';
const approval={...scope,acceptanceId,slotId,mode:'TEST_ONLY',status:'ACTIVE',validFrom,validUntil,
  syntheticOnly:true,operations:[operation,'READBACK_ORIGINAL'],version:'1'};
const build=(override={})=>create({mode:'TEST_ONLY',...scope,acceptanceId,
  readCurrentApproval:()=>approval,resolveNativeAdmission:()=>grant,...override});
test('default off and production configuration refused',()=>{
  assert.equal(create()(request),null);
  assert.throws(()=>build({mode:'PRODUCTION'}));
});
test('exact existing grant passes, absent native grant does not',()=>{
  assert.equal(build()(request),grant);
  assert.equal(build({resolveNativeAdmission:()=>null})(request),null);
});
test('denies wrong actor, slot, excluded operation and expiry',()=>{
  for(const q of [{...request,actor:{...actor,organizationId:'other'}},
    {...request,actor:{...actor,principalId:'other'}},{...request,slotId:'other'},
    {...request,operation:'REVIEW'},{...request,at:validUntil}]) assert.equal(build()(q),null);
});
test('denies actual data, long scope, change or withdrawal during resolution',()=>{
  for(const p of [{syntheticOnly:false},{validUntil:'2026-12-19T08:00:00.001Z'}])
    assert.equal(build({readCurrentApproval:()=>({...approval,...p})})(request),null);
  for(const p of [{status:'REVOKED'},{version:'2'}]){
    let n=0;
    assert.equal(build({readCurrentApproval:()=>n++ ? {...approval,...p} : approval})(request),null);
  }
});
test('readback is separately approved and native grant cannot outlive window',()=>{
  const read='READBACK_ORIGINAL';
  const requested={...request,operation:read};
  const native={...grant,operation:read};
  assert.equal(build({resolveNativeAdmission:()=>native})(requested),native);
  assert.equal(build({readCurrentApproval:()=>({...approval,operations:[operation]}),resolveNativeAdmission:()=>native})(requested),null);
  assert.equal(build({resolveNativeAdmission:()=>({...native,validUntil:'2026-12-19T08:00:00.001Z'})})(requested),null);
});
