import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {AuthorityLedger} from '../../packages/provenance/src/index.mjs';
import {SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {publishRightsPolicy,publishRightsGrant} from '../../packages/rights-authority/src/index.mjs';
import {openDurableCustomerSourceStateV1} from './customer-source-durable-state.mjs';
import {createGuardedCustomerOriginalPortV1} from './customer-original-guarded-port-v1.mjs';

test('guarded native original port publishes and discloses only with current exact approval',async()=>{
 const ledger=new AuthorityLedger(), org={organizationId:'org-test',tenantId:'tenant-test'};
 const owner={...org,type:'USER',principalId:'test-owner'};
 const actor={...org,type:'USER',principalId:'test-admin'};
 const t0='2026-12-19T06:00:00.000Z',t1='2026-12-19T07:00:00.000Z';
 let now=Date.parse(t0);
 const audit=eventId=>({eventId,occurredAt:t0,actor:{type:'USER',id:owner.principalId}});
 const source=new SourceRegistry({ledger}).registerSource({sourceType:'PROTOCOL',title:'synthetic',
  ownership:org,logicalId:'test-source',version:'1',audit:audit('test-source')});
 const policy=publishRightsPolicy({ledger,logicalId:'test-policy',version:'1',ownerPrincipal:owner,
  ownership:org,basis:{class:'INTERNAL_POLICY',evidenceRefs:[]},audit:audit('test-policy')});
 const purpose='CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL';
 const grantFor=(id,purpose)=>publishRightsGrant({ledger,logicalId:id,version:'1',rightsPolicyRef:policy.ref,
  subjectRef:source.ref,grantee:{...org,principalId:actor.principalId},validFrom:t0,validUntil:t1,
  rules:['ACQUIRE','RETAIN_FULLTEXT'].map(operation=>({operation,purposes:[purpose],jurisdictions:['NL'],obligations:[]})),
  grantorPrincipal:owner,audit:audit(id)});
 grantFor('native-business-grant',purpose);
 const isolated=grantFor('native-isolated-grant','CUSTOMER_PRIVATE_ORIGINAL_ISOLATED_ACCEPTANCE_TEST_ONLY');
 const slotId='original-test-slot',bytes=Buffer.from('synthetic content only');
 const dir=mkdtempSync(join(tmpdir(),'adr-guarded-port-')),statePath=join(dir,'current.json');
 const state=openDurableCustomerSourceStateV1({statePath,bootstrapLedger:ledger});
 const binding={...org,principalId:actor.principalId,mode:'TEST_ONLY',syntheticOnly:true,slotId,
  acceptanceId:'test-acceptance',issuer:owner,rightsGrantRef:isolated.ref,rightsPolicyRef:policy.ref,sourceRef:source.ref,jurisdiction:'NL'};
 let active=true;
 const port=createGuardedCustomerOriginalPortV1({state,binding,clock:()=>now,
  resolveOriginalAdmission:({operation})=>active?{...org,principalId:actor.principalId,status:'ACTIVE',operation,slotId,
   admissionId:'test-source-admission',artifactId:'test-original',artifactVersion:'1',
   originalHash:sourceContentHash(bytes),mediaType:'text/plain',sourceRef:source.ref,rightsPolicyRef:policy.ref,
   rightsEvaluator:owner,purpose,jurisdiction:'NL',validFrom:t0,validUntil:t1}:null});
 const request={actor,slotId,bytes};
 try{
  const before=readFileSync(statePath);
  await assert.rejects(port.intakeOriginal({...request,assertCurrent:async()=>false}),/COMMIT_AUTHORIZATION_DENIED/);
  await assert.rejects(port.intakeOriginal({...request,assertCurrent:async()=>{active=false;return true;}}),/COMMIT_AUTHORIZATION_DENIED/);
  assert.deepEqual(readFileSync(statePath),before);
  active=true;
  await assert.rejects(port.intakeOriginal({...request,assertCurrent:async()=>{now=Date.parse(t1);return true;}}),/COMMIT_AUTHORIZATION_DENIED/);
  assert.deepEqual(readFileSync(statePath),before);
  now=Date.parse(t0);
  const uploaded=await port.intakeOriginal({...request,assertCurrent:async({operation})=>operation==='INTAKE_ORIGINAL'});
  assert.equal(uploaded.scientificUse,'NOT_GRANTED_BY_INTAKE');
  await assert.rejects(port.readbackOriginal({actor,slotId,assertCurrent:async()=>false}),/ADMISSION_DENIED/);
  await assert.rejects(port.readbackOriginal({actor:{...actor,tenantId:'other'},slotId,assertCurrent:async()=>true}),/ADMISSION_DENIED/);
  const readback=await port.readbackOriginal({actor,slotId,assertCurrent:async({operation})=>operation==='READBACK_ORIGINAL'});
  assert.deepEqual(readback,uploaded);
  assert.equal(Object.hasOwn(readback,'bytes'),false);
  assert.equal(state.counts().objects,1);
 }finally{state.close();rmSync(dir,{recursive:true,force:true});}
});
