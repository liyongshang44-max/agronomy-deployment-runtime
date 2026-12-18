import { strict as assert } from 'node:assert';
import { AuthorityLedger } from '../../packages/provenance/src/index.mjs';
import { ExactArtifactStore, SourceRegistry, sourceContentHash } from '../../packages/source-registry/src/index.mjs';
import { publishRightsPolicy, publishRightsGrant } from '../../packages/rights-authority/src/index.mjs';
import { createCustomerPrivateOriginalIntakeV1 } from '../../deploy/adr-pilot-host/customer-private-original-intake-v1.mjs';

const A={organizationId:'fixture-org',tenantId:'tenant-a'}, B={organizationId:'fixture-org',tenantId:'tenant-b'};
const user={...A,principalId:'fixture-user',type:'USER'};
const other={...B,principalId:'fixture-other',type:'USER'};
const owner={...A,principalId:'fixture-rights-owner',type:'USER'};
const at='2026-08-18T02:00:00.000Z', issued='2026-08-18T01:00:00.000Z', until='2026-08-19T01:00:00.000Z';
let now=Date.parse(at);
const purposes=['CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL'];
const ledger=new AuthorityLedger(), stores=new Map(), trusted={};
const key=s=>JSON.stringify([s.organizationId,s.tenantId]);
const permit=new Map();
let puts=0;
const artifactStore={
  putForScope(s,b) {
    puts++;
    const k=key(s);
    if(!stores.has(k))stores.set(k,new ExactArtifactStore());
    const r=stores.get(k).put(b);
    return {...r,retentionId:s.tenantId+':'+r.contentHash};
  },
  getForScope(s,h){ return stores.get(key(s))?.get(h); }
};
const registry=new SourceRegistry({ledger,artifactStore});
const audit=(eventId,p=owner)=>({eventId,occurredAt:issued,actor:{type:p.type,id:p.principalId},details:{}});
const options={
  ledger, artifactStore, clock:()=>now,
  authenticateCustomer:session=>session===trusted?user:session===other?other:null,
  resolveOriginalAdmission:({slotId,operation})=>{
    const base=permit.get(slotId);
    return base&&(base.actions??['INTAKE_ORIGINAL','READBACK_ORIGINAL']).includes(operation)?{...base,operation}:null;
  }
};
assert.throws(()=>createCustomerPrivateOriginalIntakeV1({...options,artifactStore:new ExactArtifactStore()}),{code:'PRIVATE_ORIGINAL_TRUSTED_PORTS_REQUIRED'});
assert.throws(()=>createCustomerPrivateOriginalIntakeV1({...options,resolveOriginalAdmission:null}),{code:'PRIVATE_ORIGINAL_TRUSTED_PORTS_REQUIRED'});
const adapter=createCustomerPrivateOriginalIntakeV1(options);
const pubSource=(v,ownership=A)=>registry.registerSource({sourceType:'PROTOCOL',title:'Synthetic original',ownership,logicalId:'fixture.source',version:v,audit:audit('source-'+v)});
const source1=pubSource('1'), source2=pubSource('2'), sourceB=pubSource('foreign',B);
const policy=publishRightsPolicy({ledger,logicalId:'fixture.policy',version:'1',ownership:A,ownerPrincipal:owner,
  basis:{class:'INTERNAL_POLICY',evidenceRefs:[]},audit:audit('rights-policy')});
function allow(src,ops){
  const id='rights-'+src.ref.version;
  publishRightsGrant({ledger,logicalId:id,version:'1',rightsPolicyRef:policy.ref,subjectRef:src.ref,
    grantee:{...A,principalId:user.principalId},rules:ops.map(operation=>({operation,purposes,jurisdictions:['NL'],obligations:[]})),
    validFrom:issued,validUntil:until,grantorPrincipal:owner,audit:audit(id)});
}
const bytes1=Buffer.from('synthetic version one'),bytes2=Buffer.from('synthetic version two');
function provision(slotId,src,bytes,override={}){
  permit.set(slotId,{...A,principalId:user.principalId, slotId,sourceRef:src.ref,rightsPolicyRef:policy.ref,
    rightsEvaluator:owner,purpose:purposes[0],jurisdiction:'NL',admissionId:'admission-'+slotId,status:'ACTIVE',
    validFrom:issued,validUntil:until,artifactId:'fixture.artifact',artifactVersion:src.ref.version,
    originalHash:sourceContentHash(bytes),mediaType:'text/plain',...override});
}
provision('slot1',source1,bytes1);
assert.throws(()=>adapter.intakeOriginal(trusted,{slotId:'unknown',bytes:bytes1}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
assert.throws(()=>adapter.intakeOriginal(trusted,{slotId:'slot1',bytes:bytes1,actor:user}),{code:'PRIVATE_ORIGINAL_REQUEST_INVALID'});
assert.throws(()=>adapter.intakeOriginal(trusted,{slotId:'slot1',bytes:bytes1,scope:A}),{code:'PRIVATE_ORIGINAL_REQUEST_INVALID'});
assert.throws(()=>adapter.intakeOriginal(user,{slotId:'slot1',bytes:bytes1}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
assert.throws(()=>adapter.intakeOriginal(other,{slotId:'slot1',bytes:bytes1}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
assert.throws(()=>adapter.intakeOriginal(trusted,{slotId:'slot1',bytes:bytes1}),{code:'RIGHTS_DENIED'});
provision('foreign',sourceB,bytes1);
assert.throws(()=>adapter.intakeOriginal(trusted,{slotId:'foreign',bytes:bytes1}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
assert.equal(puts,0);
allow(source1,['ACQUIRE','RETAIN_FULLTEXT']); allow(source2,['ACQUIRE','RETAIN_FULLTEXT']);
assert.throws(()=>adapter.intakeOriginal(trusted,{slotId:'slot1',bytes:bytes2}),{code:'PRIVATE_ORIGINAL_EXACT_BYTES_MISMATCH'});
assert.throws(()=>adapter.readbackOriginal(trusted,{slotId:'slot1'}),{code:'PRIVATE_ORIGINAL_NOT_RETAINED'});
const one=adapter.intakeOriginal(trusted,{slotId:'slot1',bytes:bytes1});
assert.deepEqual(adapter.intakeOriginal(trusted,{slotId:'slot1',bytes:bytes1}),one);
assert.equal(puts,1);
assert.equal(one.originalHash,sourceContentHash(bytes1));
assert.equal(one.scientificUse,'NOT_GRANTED_BY_INTAKE');
assert.equal(Object.hasOwn(one,'bytes'),false);
assert.deepEqual(ledger.auditFor(one.originalRef).flatMap(r=>r.inputRefs.map(x=>x.kind)).sort(),['RightsGrant','RightsPolicy','Source']);
provision('slot2',source2,bytes2);
assert.notDeepEqual(adapter.intakeOriginal(trusted,{slotId:'slot2',bytes:bytes2}),one);
assert.deepEqual(adapter.readbackOriginal(trusted,{slotId:'slot1'}),one);
permit.set('slot1',{...permit.get('slot1'),actions:['INTAKE_ORIGINAL']});
assert.throws(()=>adapter.readbackOriginal(trusted,{slotId:'slot1'}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
assert.throws(()=>adapter.readbackOriginal(other,{slotId:'slot1'}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
assert.throws(()=>adapter.readbackOriginal(trusted,{slotId:'slot1',artifactRef:one.originalRef}),{code:'PRIVATE_ORIGINAL_REQUEST_INVALID'});
provision('slot-conflict',source1,bytes2);
assert.throws(()=>adapter.intakeOriginal(trusted,{slotId:'slot-conflict',bytes:bytes2}),{code:'PRIVATE_ORIGINAL_VERSION_CONFLICT'});
permit.set('slot1',{...permit.get('slot1'),status:'REVOKED'});
assert.throws(()=>adapter.readbackOriginal(trusted,{slotId:'slot1'}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
now=Date.parse(until);
assert.throws(()=>adapter.readbackOriginal(trusted,{slotId:'slot2'}),{code:'PRIVATE_ORIGINAL_ADMISSION_DENIED'});
assert.equal(puts,2);
assert.deepEqual(ledger.exportSnapshot().records.map(r=>r.ref.kind).filter(x=>!['Source','SourceArtifact','RightsPolicy','RightsGrant'].includes(x)),[]);
console.log('PASS CUSTOMER_PRIVATE_ORIGINAL_AUTHORIZED_EXACT_VERSION_AND_FAIL_CLOSED_TEST_ONLY');
