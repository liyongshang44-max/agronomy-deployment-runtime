import { strict as assert } from 'node:assert';
import { request as httpRequest } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDurableCustomerSourceStateV1 } from '../../deploy/adr-pilot-host/customer-source-durable-state.mjs';
import { publishRightsPolicy,publishRightsGrant,publishRightsRevocation } from '../../packages/rights-authority/src/index.mjs';
import { sourceContentHash } from '../../packages/source-registry/src/index.mjs';
import { listenIsolatedCustomerSourceHostV1 } from '../../deploy/adr-pilot-host/customer-source-isolation.mjs';
import { createIsolatedCustomerSourceStateV1 } from '../../deploy/adr-pilot-host/customer-source-isolated-state.mjs';
import { AuthorityLedger } from '../../packages/provenance/src/index.mjs';
import { SourceRegistry } from '../../packages/source-registry/src/index.mjs';
import {
  SOURCE_CONTEXT_FAMILIES,
  ScientificCompiler,
  createDeterministicCompilerDefinition
} from '../../packages/scientific-compiler/src/index.mjs';
import {
  authorizeKnowledgeInspection,
  authorizeKnowledgeQualification,
  createPrincipal,
  publishBuiltinRoleAssignment,
  publishKnowledgeGovernancePolicy,
  recordAuthorizationDecision
} from '../../packages/authorization/src/index.mjs';
import {
  SourceFaithfulReviewService,
  sourceReviewResourceId
} from '../../packages/knowledge-registry/src/source-faithful.mjs';
import {
  ScientificQualificationError,
  ScientificQualificationService,
  qualificationResourceId
} from '../../packages/knowledge-registry/src/qualification.mjs';


const PARAMETERS={schema:'GEOX_SOWING_PARAMETER_ROW_V1',region:'NL',crop_code:'CORN',product_type:'GRAIN_MAIZE',
 variety_name:'Synthetic customer variety',season_start_date:'2041-04-01',season_end_date:'2041-10-01',
 soil_texture:'HEAVY_CLAY_LOAM',high_drying_and_anchorage_risk:null,density:{basis:'SOWN_SEEDS_PER_HA',range:[80000,84000]},depth_cm:[3,5]};
const TEXT=JSON.stringify(PARAMETERS);
const USE={use:'CUSTOMER_INTERNAL_TEST_ONLY_SOWING_REFERENCE'};

function audit(eventId, actorId, actorType = 'USER') {
  return {
    eventId,
    occurredAt: '2026-08-15T15:50:00.000Z',
    actor: { type: actorType, id: actorId },
    details: { channel: 'customer-sowing-bridge' }
  };
}

function sourceContextProposal() {
  const context = Object.fromEntries(
    SOURCE_CONTEXT_FAMILIES.map((family) => [family, { status: 'NOT_REPORTED', dimensions: [] }])
  );
  context.BIOLOGICAL = {
    status: 'REPORTED',
    dimensions: [{
      semanticHint: 'crop.identity',
      valueCandidate: 'maize',
      supportClass: 'EXPLICIT_SOURCE',
      sourceLocator: { kind: 'WHOLE_ARTIFACT' }
    }]
  };
  return context;
}

function qualify({ledger,artifactStore,source,artifact}) {
  const sourceRegistry=new SourceRegistry({ledger,artifactStore});
  const compilerDefinition = createDeterministicCompilerDefinition({
    ledger,
    logicalId: 'compiler.customer-sowing-bridge',
    version: '1',
    compilerId: 'adr.customer-sowing-bridge',
    implementationVersion: '1',
    configuration: { fixture: true },
    audit: audit('evt-compiler', 'compiler-admin')
  });
  const compiler = new ScientificCompiler({ ledger, sourceRegistry });
  const bundle = compiler.compileWithExtractor({
    compilationLogicalId: 'compilation.customer-sowing-bridge',
    version: '1',
    sourceArtifactRef: artifact.ref,
    compilerDefinitionRef: compilerDefinition.ref,
    extractor:({bytes})=>{
      const start=0,endExclusive=bytes.length;
      return {claims:[{key:'claim-1',claimType:'PARAMETER',assertion:bytes.subarray(start,endExclusive).toString('utf8'),
        sourceLocator:{kind:'BYTE_RANGE',start,endExclusive},sourceContext:sourceContextProposal()}]};
    },
    audit: audit('evt-compilation', 'compiler-service', 'SERVICE_ACCOUNT')
  });

  const reviewer = createPrincipal({
    principalId: 'reviewer-customer-sowing-bridge',
    type: 'USER',
    organizationId: 'org-a',
    tenantId: 'tenant-a'
  });
  const reviewerRole = publishBuiltinRoleAssignment({
    ledger,
    logicalId: 'role.customer-sowing-bridge.reviewer',
    version: '1',
    principal: reviewer,
    role: 'AGRONOMY_REVIEWER',
    scope: { organizationId: 'org-a', tenantId: 'tenant-a' },
    audit: audit('evt-reviewer-role', 'iam-admin')
  });
  const reviewPolicy = publishKnowledgeGovernancePolicy({
    ledger,
    logicalId: 'policy.customer-sowing-bridge.review',
    version: '1',
    resourceId: sourceReviewResourceId(source.ref),
    ownership: source.semanticPayload.ownership,
    visibilityPolicy: [{ principalId: reviewer.principalId }],
    qualificationScope: [{ use: '*' }],
    deploymentScope: [{ organizationId: 'org-a' }],
    audit: audit('evt-review-policy', 'iam-admin')
  });
  const reviewAuth = recordAuthorizationDecision({
    ledger,
    decision: authorizeKnowledgeInspection({
      principal: reviewer,
      policy: reviewPolicy,
      roleAssignments: [reviewerRole],
      authorizationScope: { organizationId: 'org-a', tenantId: 'tenant-a' }
    }),
    audit: audit('evt-review-auth', 'iam-engine', 'SERVICE_ACCOUNT')
  });
  const reviewed = new SourceFaithfulReviewService({ ledger }).reviewCandidate({
    reviewLogicalId: 'review.customer-sowing-bridge',
    reviewVersion: '1',
    compilationResultRef: bundle.result.ref,
    claimCandidateRef: bundle.claimCandidates[0].ref,
    sourceContextCandidateRef: bundle.sourceContextCandidates[0].ref,
    disposition: 'ACCEPT_SOURCE_FAITHFUL',
    contextAdjudication: {
      BIOLOGICAL: [{ semanticId: 'crop.code', valueType: 'CATEGORY' }],
      ENVIRONMENTAL: [],
      MANAGEMENT: [],
      OPERATIONAL: [],
      MEASUREMENT: [],
      JURISDICTION_ECONOMIC: []
    },
    reviewPrincipal: reviewer,
    authorizationDecisionAuditRef: reviewAuth.ref,
    claimLogicalId: 'claim.customer-sowing-bridge',
    claimVersion: '1',
    sourceContextLogicalId: 'source-context.customer-sowing-bridge',
    sourceContextVersion: '1',
    audit: audit('evt-source-faithful', reviewer.principalId)
  });

  const approver = createPrincipal({
    principalId: 'scientific-approver-customer-sowing-bridge',
    type: 'USER',
    organizationId: 'org-a',
    tenantId: 'tenant-a'
  });
  const approverRole = publishBuiltinRoleAssignment({
    ledger,
    logicalId: 'role.customer-sowing-bridge.approver',
    version: '1',
    principal: approver,
    role: 'SCIENTIFIC_APPROVER',
    scope: { organizationId: 'org-a', tenantId: 'tenant-a' },
    audit: audit('evt-approver-role', 'iam-admin')
  });
  const qualificationPolicy = publishKnowledgeGovernancePolicy({
    ledger,
    logicalId: 'policy.customer-sowing-bridge.qualification',
    version: '1',
    resourceId: qualificationResourceId(reviewed.claim.ref, reviewed.sourceContext.ref),
    ownership: source.semanticPayload.ownership,
    visibilityPolicy: [{ principalId: approver.principalId }],
    qualificationScope: [USE],
    deploymentScope: [{ organizationId: 'org-a' }],
    audit: audit('evt-qualification-policy', 'iam-admin')
  });

  return {
    ledger, artifactStore, artifact,
    reviewed,
    approver,
    approverRole,
    qualificationPolicy,
    service: new ScientificQualificationService({ ledger })
  };
}

function authorization(env, suffix) {
  return recordAuthorizationDecision({
    ledger: env.ledger,
    decision: authorizeKnowledgeQualification({
      principal: env.approver,
      policy: env.qualificationPolicy,
      roleAssignments: [env.approverRole],
      qualificationTarget: USE,
      authorizationScope: { organizationId: 'org-a', tenantId: 'tenant-a' }
    }),
    audit: audit(`evt-auth-${suffix}`, 'iam-engine', 'SERVICE_ACCOUNT')
  });
}

function decision(env, {
  logicalId,
  disposition,
  reasonCodes = [],
  supersedesDecisionRefs
}) {
  return env.service.recordQualificationDecision({
    decisionLogicalId: logicalId,
    decisionVersion: '1',
    claimRef: env.reviewed.claim.ref,
    sourceContextRef: env.reviewed.sourceContext.ref,
    disposition,
    qualificationTarget: USE,
    reasonCodes,
    approverPrincipal: env.approver,
    authorizationDecisionAuditRef: authorization(env, logicalId).ref,
    ...(supersedesDecisionRefs ? { supersedesDecisionRefs } : {}),
    audit: audit(`evt-${logicalId}`, env.approver.principalId)
  });
}


const ledger=new AuthorityLedger(), bootstrap=new SourceRegistry({ledger});
const owner={principalId:'fixture-rights-admin',type:'USER',organizationId:'org-a',tenantId:'tenant-a',programIds:[]};
const admin={...owner,principalId:'fixture-customer-admin'};
const manager={...owner,principalId:'fixture-field-manager'};
const foreign={...admin,tenantId:'tenant-b'};
const t0='2026-08-15T15:51:00.000Z',t1='2026-08-16T00:00:00.000Z',at='2026-08-15T15:52:00.000Z';
let now=Date.parse(at);
const originalHash=sourceContentHash(Buffer.from(TEXT));
const source=bootstrap.registerSource({sourceType:'PROTOCOL',title:'TEST_ONLY structured original',
 ownership:{organizationId:owner.organizationId,tenantId:owner.tenantId},logicalId:'source.http-structured-fixture',version:'1',audit:audit('http-source-ownership','fixture-steward')});
const rightsAudit=id=>({eventId:id,occurredAt:t0,actor:{type:'USER',id:owner.principalId}});
const rightsPolicy=publishRightsPolicy({ledger,logicalId:'rights.http.fixture',version:'1',ownerPrincipal:owner,
 ownership:source.semanticPayload.ownership,basis:{class:'INTERNAL_POLICY',evidenceRefs:[]},audit:rightsAudit('http-rights-policy')});
const rights=(ledger,subjectRef,logicalId,ops)=>publishRightsGrant({ledger,logicalId,version:'1',rightsPolicyRef:rightsPolicy.ref,subjectRef,
 grantee:{organizationId:admin.organizationId,tenantId:admin.tenantId,principalId:admin.principalId},
 rules:ops.map(operation=>({operation,purposes:[logicalId==='right-upload'?'CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL':USE.use],jurisdictions:['NL'],obligations:[]})),
 validFrom:t0,validUntil:t1,grantorPrincipal:owner,audit:rightsAudit(logicalId)});
rights(ledger,source.ref,'right-upload',['ACQUIRE','RETAIN_FULLTEXT']);
const exactAcceptance=process.argv.includes('--exact-acceptance');
const nativeAcceptance=process.argv.includes('--native-acceptance');
let acceptanceActive=true;
const acceptanceUntil='2026-08-15T17:51:00.000Z';
const scopeGrant=nativeAcceptance?publishRightsGrant({ledger,logicalId:'rights.isolated.native.fixture',version:'1',
 rightsPolicyRef:rightsPolicy.ref,subjectRef:source.ref,grantee:{organizationId:admin.organizationId,tenantId:admin.tenantId,principalId:admin.principalId},
 rules:['ACQUIRE','RETAIN_FULLTEXT'].map(operation=>({operation,purposes:['CUSTOMER_PRIVATE_ORIGINAL_ISOLATED_ACCEPTANCE_TEST_ONLY'],jurisdictions:['NL'],obligations:[]})),
 validFrom:t0,validUntil:acceptanceUntil,grantorPrincipal:owner,audit:rightsAudit('http-isolated-rights-grant')}):null;
let failOnce=false;
const durable=process.argv.includes('--durable');
assert.ok(!(exactAcceptance||nativeAcceptance) || !durable,'isolated HTTP intake uses the existing in-memory transaction');
const stateRoot=durable?mkdtempSync(join(tmpdir(),'adr-customer-source-')):undefined;
const statePath=durable?join(stateRoot,'authority.json'):undefined;
const beforePublish=()=>{if(failOnce){failOnce=false;throw Error('fixture publication fault');}};
let state=durable
 ?openDurableCustomerSourceStateV1({statePath,bootstrapLedger:ledger,beforePublish})
 :createIsolatedCustomerSourceStateV1({initialLedger:ledger,beforePublish});
const scope={tenant_id:'tenant-a',project_id:'fixture-project',group_id:'fixture-group',field_id:'fixture-field'};
const season_id='fixture-season';
const tokenBindings=new Map([['admin-token',admin],['manager-token',manager],['foreign-token',foreign]]);
const principalKey=p=>JSON.stringify({principalId:p.principalId,type:p.type,organizationId:p.organizationId,tenantId:p.tenantId??null,programIds:[...(p.programIds??[])].sort()});
const ops=['customerSourceOriginalIntake','customerSourceOriginalReadback','customerSourceReviewedSowingActivation'];
const tokenOperationPolicies=new Map([[principalKey(admin),ops],[principalKey(foreign),ops]]);
let bound=null, intakeActive=true;
const originalNativeApproval=nativeAcceptance?{mode:'TEST_ONLY',syntheticOnly:true,organizationId:admin.organizationId,tenantId:admin.tenantId,principalId:admin.principalId,
 acceptanceId:'fixture-isolated-acceptance',slotId:'verified-slot',jurisdiction:'NL',issuer:owner,sourceRef:source.ref,rightsPolicyRef:rightsPolicy.ref,rightsGrantRef:scopeGrant.ref}:undefined;
const originalAcceptanceScope=exactAcceptance?{mode:'TEST_ONLY',organizationId:admin.organizationId,tenantId:admin.tenantId,principalId:admin.principalId,acceptanceId:'fixture-isolated-acceptance',readCurrentApproval:()=>({mode:'TEST_ONLY',organizationId:admin.organizationId,tenantId:admin.tenantId,principalId:admin.principalId,acceptanceId:'fixture-isolated-acceptance',slotId:'verified-slot',version:acceptanceActive?'1':'2',status:acceptanceActive?'ACTIVE':'REVOKED',validFrom:t0,validUntil:acceptanceUntil,syntheticOnly:true,operations:['INTAKE_ORIGINAL','READBACK_ORIGINAL']})}:undefined;
const resolveOriginalAdmission=({actor,slotId,operation})=>slotId==='verified-slot'&&actor.tenantId===admin.tenantId&&actor.principalId===admin.principalId&&intakeActive
 ?{status:'ACTIVE',principalId:admin.principalId,organizationId:admin.organizationId,tenantId:admin.tenantId,slotId,operation,
  admissionId:'fixture-original-admission',sourceRef:source.ref,rightsPolicyRef:rightsPolicy.ref,rightsEvaluator:owner,
  artifactId:'artifact.http-structured-fixture',artifactVersion:'1',originalHash,mediaType:'text/plain',
  purpose:'CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL',jurisdiction:'NL',validFrom:t0,validUntil:(exactAcceptance||nativeAcceptance)?acceptanceUntil:t1}:null;
const config={tokenBindings,tokenOperationPolicies,resolveOriginalAdmission,originalAcceptanceScope,originalNativeApproval,resolveFieldSelection:()=>bound,withTransaction:request=>state.withTransaction(request),clock:()=>now};
const call=(server,path,value,token='admin-token')=>new Promise((resolve,reject)=>{
 const bytes=Buffer.from(JSON.stringify(value));
 const req=httpRequest({hostname:'127.0.0.1',port:server.address().port,path,method:'POST',headers:{
  'content-type':'application/json','content-length':bytes.length,...(token===null?{}:{authorization:'Bearer '+token})}},resp=>{
   let raw='';resp.setEncoding('utf8');resp.on('data',chunk=>raw+=chunk);resp.on('end',()=>resolve({status:resp.statusCode,body:JSON.parse(raw)}));
 });req.on('error',reject);req.end(bytes);
});
const original='/test-only/customer-sources/original',readback=original+'/readback',activate='/test-only/customer-sources/reviewed-sowing/activate';
const upload={slotId:'verified-slot',original_utf8:TEXT},field={scope,season_id},receiptRequest={slotId:'verified-slot'};
const result=async(server,path,data,status,code,token)=>{
 const out=await call(server,path,data,token);assert.equal(out.status,status,JSON.stringify(out));
 if(code)assert.equal(out.body.code,code);return out.body;
};
const close=server=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
const off=await listenIsolatedCustomerSourceHostV1();
try{await result(off,original,upload,404,'CUSTOMER_SOURCE_NOT_ENABLED');}finally{await close(off);}
await assert.rejects(()=>listenIsolatedCustomerSourceHostV1({enabled:true}),{code:'CUSTOMER_SOURCE_CONFIGURATION_REQUIRED'});
let server=await listenIsolatedCustomerSourceHostV1({...config,enabled:true});
const restart=async()=>{
  await close(server);
  state.close();
  state=openDurableCustomerSourceStateV1({statePath,beforePublish});
  server=await listenIsolatedCustomerSourceHostV1({...config,enabled:true});
};
try{
 assert.equal(server.address().address,'127.0.0.1');
 await result(server,original,upload,401,'CUSTOMER_SOURCE_UNAUTHENTICATED',null);
 await result(server,original,upload,404,'CUSTOMER_SOURCE_NOT_ENABLED','manager-token');
 await result(server,original,upload,403,'CUSTOMER_SOURCE_SELECTION_DENIED','foreign-token');
 await result(server,original,{...upload,actor:admin},400,'CUSTOMER_SOURCE_REQUEST_INVALID');
 await result(server,original,{...upload,original_utf8:'%PDF-1.4'},415,'CUSTOMER_SOURCE_MEDIA_UNSUPPORTED');
 await result(server,original,{...upload,original_utf8:TEXT.replace(/^{/,'{"region":"XX",')},415,'CUSTOMER_SOURCE_MEDIA_UNSUPPORTED');
 await result(server,original,{...upload,original_utf8:'x'.repeat(256*1024)},413,'CUSTOMER_SOURCE_INPUT_TOO_LARGE');
 await result(server,original,{...upload,original_utf8:TEXT.replace('"NL"','"XX"')},409,'CUSTOMER_SOURCE_VERSION_MISMATCH');
 await result(server,original,{...upload,slotId:'unassigned'},403,'CUSTOMER_SOURCE_SELECTION_DENIED');
 await result(server,activate,field,403,'CUSTOMER_SOURCE_SELECTION_DENIED');
 const initial=state.counts();
 const initialDisk=durable?readFileSync(statePath):null;
 if(durable) {
  assert.equal(statSync(statePath).mode & 0o777, 0o600);
  assert.throws(()=>openDurableCustomerSourceStateV1({statePath}), /STATE_ALREADY_OPEN/);
 }
 failOnce=true;
 await result(server,original,upload,503,'CUSTOMER_SOURCE_PERSISTENCE_UNCONFIRMED');
 assert.deepEqual(state.counts(),initial);
 if(durable) {
  assert.deepEqual(readFileSync(statePath),initialDisk);
  await restart();
  assert.deepEqual(state.counts(),initial);
 }
 await result(server,readback,receiptRequest,404,'CUSTOMER_SOURCE_NOT_RETAINED');
 const receipt=await result(server,original,upload,201);
 assert.equal(receipt.originalHash,originalHash);assert.equal(receipt.scientificUse,'NOT_GRANTED_BY_INTAKE');
 assert.deepEqual(Object.keys(receipt).sort(),['byteLength','mediaType','originalHash','originalRef','scientificUse','sourceRef'].sort());
 assert.deepEqual(await result(server,readback,receiptRequest,200),receipt);
 assert.deepEqual(await result(server,original,upload,201),receipt);
 assert.equal(state.counts().objects,1);assert.equal(state.counts().records.SourceArtifact,1);
 assert.equal(state.counts().records.QualifiedKnowledge,undefined);
 if(durable) {
  await restart();
  assert.deepEqual(await result(server,readback,receiptRequest,200),receipt);
  await result(server,readback,receiptRequest,403,'CUSTOMER_SOURCE_SELECTION_DENIED','foreign-token');
  state.withTransaction({write:false,run:({artifactStore})=>{
   assert.throws(()=>artifactStore.getForScope({organizationId:foreign.organizationId,tenantId:foreign.tenantId},originalHash),
    /SCOPED_EXACT_BYTES_UNAVAILABLE/);
  }});
  const imported=new URL('../../deploy/adr-pilot-host/customer-source-durable-state.mjs',import.meta.url).href;
  await close(server);
  state.close();
  const snapshot=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',
   'import {openDurableCustomerSourceStateV1 as open} from '+JSON.stringify(imported)+';'
   +'const s=open({statePath:process.argv[1]}); console.log(JSON.stringify(s.counts())); s.close();',statePath],{encoding:'utf8'}));
  assert.equal(snapshot.records.SourceArtifact,1);
  assert.equal(snapshot.objects,1);
  assert.throws(()=>openDurableCustomerSourceStateV1({statePath,bootstrapLedger:ledger}),{code:'EEXIST'});
  state=openDurableCustomerSourceStateV1({statePath,beforePublish});
  server=await listenIsolatedCustomerSourceHostV1({...config,enabled:true});
 }
 await result(server,activate,field,403,'CUSTOMER_SOURCE_SELECTION_DENIED');
 intakeActive=false;
 await result(server,readback,receiptRequest,403,'CUSTOMER_SOURCE_SELECTION_DENIED');
 intakeActive=true;
 if(exactAcceptance){
  const prior=state.counts();
  acceptanceActive=false;
  await result(server,readback,receiptRequest,403,'CUSTOMER_SOURCE_SELECTION_DENIED');
  await result(server,original,upload,403,'CUSTOMER_SOURCE_SELECTION_DENIED');
  assert.deepEqual(state.counts(),prior);
  acceptanceActive=true;
  await result(server,readback,receiptRequest,200);
 }
 if(nativeAcceptance){
  state.withTransaction({write:true,run:({ledger})=>publishRightsRevocation({ledger,logicalId:'rights.isolated.revocation.fixture',version:'1',
   rightsGrantRef:scopeGrant.ref,effectiveAt:at,recordedAt:at,reasonCodes:['TEST_COMPLETE'],revokerPrincipal:owner,
   audit:{...rightsAudit('http-isolated-rights-revoke'),occurredAt:at}})});
  const before=state.counts();
  await result(server,original,upload,403,'CUSTOMER_SOURCE_SELECTION_DENIED');
  await result(server,readback,receiptRequest,403,'CUSTOMER_SOURCE_SELECTION_DENIED');
  assert.deepEqual(state.counts(),before);
 }
 let q;
 state.withTransaction({write:true,run:({ledger,artifactStore})=>{
  const artifact=ledger.resolve(receipt.originalRef);
  const n=qualify({ledger,artifactStore,source,artifact});
  const allowed=decision(n,{logicalId:'http-native-qualification',disposition:'QUALIFY_USE'});
  q=n.service.publishQualifiedKnowledge({qualifiedKnowledgeLogicalId:'http-native-reviewed-knowledge',qualifiedKnowledgeVersion:'1',
   qualificationDecisionRefs:[allowed.ref],audit:audit('http-qualified-knowledge',n.approver.principalId)});
  rights(ledger,artifact.ref,'right-activation',['READ_FOR_EXTRACTION','EXTRACT_CLAIM','RETAIN_DERIVED']);
 }});
 const saved=Object.fromEntries(Object.entries(PARAMETERS).filter(([k])=>!['schema','density','depth_cm'].includes(k)));
 bound={status:'ACTIVE',scope,season_id,field_grant_ref:'fixture-field-sowing-use',boundary_sha256:'b'.repeat(64),
  organizationId:admin.organizationId,principalId:admin.principalId,usage:USE.use,issued_at:t0,valid_from:t0,valid_until:t1,jurisdiction:'NL',
  qualifiedKnowledgeRef:q.ref,originalRef:receipt.originalRef,rightsPolicyRef:rightsPolicy.ref,rightsEvaluator:owner,saved};
 if(durable) await restart();
 const beforeActivation=state.counts();
 const activated=await result(server,activate,field,200);
 assert.equal(activated.status,'QUALIFIED_REFERENCE_PROJECTED_TEST_ONLY');
 assert.equal(activated.chain.originalRef.semanticHash,receipt.originalRef.semanticHash);
 assert.equal(activated.chain.qualifiedKnowledgeRef.kind,'QualifiedKnowledge');
 assert.equal(activated.reviewed_reference_pin.role,'sowing.reviewed_reference');
 assert.equal(activated.productionAuthority,false);assert.equal(Object.hasOwn(activated,'original_utf8'),false);
 assert.deepEqual(state.counts(),beforeActivation);
 await result(server,activate,{...field,season_id:'wrong-season'},403,'CUSTOMER_SOURCE_SELECTION_DENIED');
 await result(server,activate,field,403,'CUSTOMER_SOURCE_SELECTION_DENIED','foreign-token');
 now=Date.parse(t1);
 await result(server,activate,field,403,'CUSTOMER_SOURCE_SELECTION_DENIED');
 if(durable) {
  const current=readFileSync(statePath,'utf8');
  writeFileSync(statePath+'.prev',current,{mode:0o600});
  const payload=JSON.parse(current);
  payload.objects[0].bytes='d3Jvbmc=';
  writeFileSync(statePath,JSON.stringify(payload));
  await result(server,readback,receiptRequest,503,'CUSTOMER_SOURCE_PERSISTENCE_UNCONFIRMED');
  state.close();
  assert.throws(()=>openDurableCustomerSourceStateV1({statePath}), /STATE_INTEGRITY_REJECTED/);
  console.log('PASS DURABLE_HTTP_SCOPED_ORIGINAL_NATIVE_REVIEW_RESTART_ROLLBACK_CORRUPTION_TEST_ONLY');
 }
 console.log('PASS HTTP_CUSTOMER_ADMIN_ORIGINAL_COMMIT_ROLLBACK_READBACK_AND_INDEPENDENT_NATIVE_ACTIVATION_TEST_ONLY');
}finally{
 if(server.listening) await close(server);
 state.close?.();
 if(stateRoot) rmSync(stateRoot,{recursive:true,force:true});
}
