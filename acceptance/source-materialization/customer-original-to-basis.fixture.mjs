import { strict as assert } from 'node:assert';
import { createReviewedSowingFieldProjectionV1 } from '../../deploy/adr-pilot-host/reviewed-sowing-field-projection-v1.mjs';
import { publishRightsPolicy,publishRightsGrant } from '../../packages/rights-authority/src/index.mjs';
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

export function qualifyCustomerOriginalFixture({ledger,artifactStore,source,artifact, reviewerPrincipalId='reviewer-customer-sowing-bridge', approverPrincipalId='scientific-approver-customer-sowing-bridge'}) {
  const {organizationId,tenantId}=source.semanticPayload.ownership;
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
    principalId: reviewerPrincipalId,
    type: 'USER',
    organizationId,
    tenantId
  });
  const reviewerRole = publishBuiltinRoleAssignment({
    ledger,
    logicalId: 'role.customer-sowing-bridge.reviewer',
    version: '1',
    principal: reviewer,
    role: 'AGRONOMY_REVIEWER',
    scope: { organizationId, tenantId },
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
    deploymentScope: [{ organizationId }],
    audit: audit('evt-review-policy', 'iam-admin')
  });
  const reviewAuth = recordAuthorizationDecision({
    ledger,
    decision: authorizeKnowledgeInspection({
      principal: reviewer,
      policy: reviewPolicy,
      roleAssignments: [reviewerRole],
      authorizationScope: { organizationId, tenantId }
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
    principalId: approverPrincipalId,
    type: 'USER',
    organizationId,
    tenantId
  });
  const approverRole = publishBuiltinRoleAssignment({
    ledger,
    logicalId: 'role.customer-sowing-bridge.approver',
    version: '1',
    principal: approver,
    role: 'SCIENTIFIC_APPROVER',
    scope: { organizationId, tenantId },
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
    deploymentScope: [{ organizationId }],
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
  const {organizationId,tenantId}=env.approver;
  return recordAuthorizationDecision({
    ledger: env.ledger,
    decision: authorizeKnowledgeQualification({
      principal: env.approver,
      policy: env.qualificationPolicy,
      roleAssignments: [env.approverRole],
      qualificationTarget: USE,
      authorizationScope: { organizationId, tenantId }
    }),
    audit: audit(`evt-auth-${suffix}`, 'iam-engine', 'SERVICE_ACCOUNT')
  });
}

export function decideCustomerOriginalFixture(env, {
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



const scope=field_id=>({tenant_id:'tenant-a',project_id:'test-only-project',group_id:'test-only-group',field_id});
export const qualificationFixtureFields=Object.freeze([
 Object.freeze({scope:Object.freeze(scope('field-a')),season_id:'season-a',boundary_sha256:'a'.repeat(64),field_grant_ref:'test-field-grant-field-a'}),
 Object.freeze({scope:Object.freeze(scope('field-b')),season_id:'season-b',boundary_sha256:'b'.repeat(64),field_grant_ref:'test-field-grant-field-b'})
]);
export const qualificationFixtureSlot='verified-slot';
export const qualificationFixtureOriginal=TEXT;
export const qualificationFixtureVariety=PARAMETERS.variety_name;
import {createGuardedCustomerOriginalPortV1} from '../../deploy/adr-pilot-host/customer-original-guarded-port-v1.mjs';

export async function listenCustomerOriginalToBasisFixture({openState,reopenState,hasCurrentAdmin=()=>true}={}){
 const ledger=new AuthorityLedger(), bootstrap=new SourceRegistry({ledger});
 const owner={principalId:'fixture-rights-admin',type:'USER',organizationId:'org-a',tenantId:'tenant-a',programIds:[]};
 const admin={...owner,principalId:'fixture-customer-admin'};
 const manager={...owner,principalId:'fixture-field-manager'};
 const foreign={...admin,tenantId:'tenant-b'};
 const t0='2026-08-15T15:51:00.000Z',t1='2026-08-16T00:00:00.000Z',now=Date.parse('2026-08-15T15:52:00.000Z');
 const originalHash=sourceContentHash(Buffer.from(TEXT));
 const source=bootstrap.registerSource({sourceType:'PROTOCOL',title:'TEST_ONLY one uploaded reference',
  ownership:{organizationId:owner.organizationId,tenantId:owner.tenantId},logicalId:'source.http-multifield-fixture',version:'1',audit:audit('http-source-ownership','fixture-steward')});
 const rightsAudit=eventId=>({eventId,occurredAt:t0,actor:{type:'USER',id:owner.principalId}});
 const rightsPolicy=publishRightsPolicy({ledger,logicalId:'rights.http.multifield',version:'1',ownerPrincipal:owner,
  ownership:source.semanticPayload.ownership,basis:{class:'INTERNAL_POLICY',evidenceRefs:[]},audit:rightsAudit('http-rights-policy')});
 function rights(current,subjectRef,actor,logicalId,operations,purpose){
  return publishRightsGrant({ledger:current,logicalId,version:'1',rightsPolicyRef:rightsPolicy.ref,subjectRef,
   grantee:{organizationId:actor.organizationId,tenantId:actor.tenantId,principalId:actor.principalId},
   rules:operations.map(operation=>({operation,purposes:[purpose],jurisdictions:['NL'],obligations:[]})),
   validFrom:t0,validUntil:t1,grantorPrincipal:owner,audit:rightsAudit(logicalId)});
 }
 const guardedGrant=publishRightsGrant({ledger,logicalId:'right-isolated-guarded-upload',version:'1',
  rightsPolicyRef:rightsPolicy.ref,subjectRef:source.ref,grantee:{organizationId:admin.organizationId,tenantId:admin.tenantId,principalId:admin.principalId},
  rules:['ACQUIRE','RETAIN_FULLTEXT'].map(operation=>({operation,purposes:['CUSTOMER_PRIVATE_ORIGINAL_ISOLATED_ACCEPTANCE_TEST_ONLY'],jurisdictions:['NL'],obligations:[]})),
  validFrom:t0,validUntil:'2026-08-15T16:51:00.000Z',grantorPrincipal:owner,audit:rightsAudit('right-isolated-guarded-upload')});
 const intakeUse='CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL';
 rights(ledger,source.ref,admin,'right-upload',['ACQUIRE','RETAIN_FULLTEXT'],intakeUse);
 let failOnce=false;
 const beforePublish=()=>{if(failOnce){failOnce=false;throw Error('fixture publication fault');}};
 let state=openState?openState(ledger,beforePublish):createIsolatedCustomerSourceStateV1({initialLedger:ledger,beforePublish});
 const tokenBindings=new Map([['fixture-upload',admin],['fixture-science-read',manager],['fixture-foreign',foreign]]);
 const principalKey=p=>JSON.stringify({principalId:p.principalId,type:p.type,organizationId:p.organizationId,tenantId:p.tenantId??null,programIds:[...p.programIds].sort()});
 const uploadOps=['customerSourceOriginalIntake','customerSourceOriginalReadback'];
 const ops=new Map([[principalKey(admin),uploadOps],[principalKey(foreign),uploadOps],[principalKey(manager),['customerSourceReviewedSowingActivation']]]);
 const resolveOriginalAdmission=({actor,slotId,operation})=>slotId===qualificationFixtureSlot&&actor.tenantId===admin.tenantId&&actor.principalId===admin.principalId&&hasCurrentAdmin({actor,slotId,operation})===true
  ?{status:'ACTIVE',principalId:admin.principalId,organizationId:admin.organizationId,tenantId:admin.tenantId,slotId,operation,
   admissionId:'fixture-original-admission',sourceRef:source.ref,rightsPolicyRef:rightsPolicy.ref,rightsEvaluator:owner,
   artifactId:'artifact.http-multifield-fixture',artifactVersion:'1',originalHash,mediaType:'text/plain',purpose:intakeUse,
   jurisdiction:'NL',validFrom:t0,validUntil:t1}:null;
 const authorized=new Map();
 const resolveFieldSelection=({actor,scope,season_id})=>actor.principalId===manager.principalId?authorized.get(scope.field_id+':'+season_id):null;
 const session={};
 const native=(request)=>state.withTransaction({write:false,run:({ledger,artifactStore})=>createReviewedSowingFieldProjectionV1({
  ledger,artifactStore,authenticateCustomer:s=>s===session?manager:null,resolveFieldSelection,clock:()=>now
 }).project(session,request)});
 const launch=()=>listenIsolatedCustomerSourceHostV1({enabled:true,tokenBindings,tokenOperationPolicies:ops,resolveOriginalAdmission,
  resolveFieldSelection,withTransaction:args=>state.withTransaction(args),clock:()=>now});
 let server=await launch();
 const request=async(path,value,token)=>{
  const out=await fetch('http://127.0.0.1:'+server.address().port+path,{method:'POST',headers:{
   authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(value)});
  return {status:out.status,body:await out.json()};
 };
 const stopServer=()=>server.listening?new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve())):Promise.resolve();
 const close=async()=>{try{await stopServer();}finally{state.close?.();}};
 const original='/test-only/customer-sources/original', readback=original+'/readback', activate='/test-only/customer-sources/reviewed-sowing/activate';
 const fieldRequest=({scope,season_id})=>({scope,season_id});
 const activation=field=>request(activate,fieldRequest(field),'fixture-science-read');
 const receiptRequest={slotId:qualificationFixtureSlot};
 const upload={...receiptRequest,original_utf8:TEXT};
 let qualification,receipt,guardedReceipt;
 const createGuardedOriginalPort=expected=>{
  const selected=Object.freeze({...expected});
  const actorKeys=['type','principalId','organizationId','tenantId'];
  if(selected.type!=='USER'||!actorKeys.every(k=>typeof selected[k]==='string'&&selected[k]))throw Error('FIXTURE_EXACT_FDW_ACTOR_REQUIRED');
  const select=request=>{
   if(!actorKeys.every(k=>selected[k]===request.actor?.[k]))throw Error('FIXTURE_EXACT_FDW_ACTOR_REQUIRED');
   return {...request,actor:admin};
  };
  const resolveGuardedAdmission=details=>{const admission=resolveOriginalAdmission(details);return admission&&{...admission,validUntil:'2026-08-15T16:51:00.000Z'};};
  const port=()=>createGuardedCustomerOriginalPortV1({state,clock:()=>now,resolveOriginalAdmission:resolveGuardedAdmission,
   binding:{mode:'TEST_ONLY',syntheticOnly:true,organizationId:admin.organizationId,tenantId:admin.tenantId,
    principalId:admin.principalId,slotId:qualificationFixtureSlot,acceptanceId:'fixture-guarded-oidc',issuer:owner,
    rightsGrantRef:guardedGrant.ref,sourceRef:source.ref,rightsPolicyRef:rightsPolicy.ref,jurisdiction:'NL'}});
  return Object.freeze({
   async intakeOriginal(request){const out=await port().intakeOriginal(select(request));guardedReceipt=out;return out;},
   readbackOriginal(request){return port().readbackOriginal(select(request));}
  });
 };
 const read=()=>request(readback,receiptRequest,'fixture-upload');
 const assertPreflight=async()=>{
  assert.equal((await request(original,upload,'fixture-foreign')).status,403);
  assert.equal((await request(original,upload,'fixture-science-read')).status,404);
  assert.equal((await read()).status,404);
  assert.equal((await activation(qualificationFixtureFields[0])).status,403);
 };
 const restart=async()=>{
  if(!reopenState)throw Error('FIXTURE_REOPEN_STORE_REQUIRED');
  await close();state=reopenState(beforePublish);server=await launch();
 };
 return {
  get origin(){return 'http://127.0.0.1:'+server.address().port;},
  createGuardedOriginalPort, guardedReceipt:()=>structuredClone(guardedReceipt),
  uploadToken:'fixture-upload',read,original,readback,upload,assertPreflight,restart,close,
  injectFailedPublish(){failOnce=true;},
  counts:()=>state.counts(),
  async uploadThroughNativeLoopback(){return request(original,upload,'fixture-upload');},
  async admitAndQualify(uploadReceipt){
   assert.equal(uploadReceipt.originalHash,originalHash);
   assert.equal(uploadReceipt.scientificUse,'NOT_GRANTED_BY_INTAKE');
   assert.deepEqual(await read(),{status:200,body:uploadReceipt});
   assert.equal(state.counts().objects,1);
   assert.equal(state.counts().records.SourceArtifact,1);
   assert.equal(state.counts().records.QualifiedKnowledge,undefined);
   assert.equal((await activation(qualificationFixtureFields[0])).status,403);
   state.withTransaction({write:true,run:({ledger,artifactStore})=>{
    const artifact=ledger.resolve(uploadReceipt.originalRef);
    assert.equal(artifact.semanticPayload.contentHash,originalHash);
    const n=qualifyCustomerOriginalFixture({ledger,artifactStore,source,artifact});
    const allowed=decideCustomerOriginalFixture(n,{logicalId:'http-native-qualification',disposition:'QUALIFY_USE'});
    qualification=n.service.publishQualifiedKnowledge({qualifiedKnowledgeLogicalId:'http-native-reviewed-knowledge',qualifiedKnowledgeVersion:'1',
     qualificationDecisionRefs:[allowed.ref],audit:audit('http-qualified-knowledge',n.approver.principalId)});
    rights(ledger,artifact.ref,manager,'right-science-use',['READ_FOR_EXTRACTION','EXTRACT_CLAIM','RETAIN_DERIVED'],USE.use);
   }});
   receipt=uploadReceipt;
   const saved=Object.fromEntries(Object.entries(PARAMETERS).filter(([k])=>!['schema','density','depth_cm'].includes(k)));
   for(const f of qualificationFixtureFields){
    authorized.set(f.scope.field_id+':'+f.season_id,{status:'ACTIVE',...f,
     organizationId:manager.organizationId,principalId:manager.principalId,usage:USE.use,issued_at:t0,valid_from:t0,valid_until:t1,
     jurisdiction:'NL',qualifiedKnowledgeRef:qualification.ref,originalRef:receipt.originalRef,rightsPolicyRef:rightsPolicy.ref,rightsEvaluator:owner,saved});
   }
  },
  async confirmActivation(field){
   const received=await activation(field), p=native(fieldRequest(field));
   assert.equal(received.status,200);
   assert.deepEqual(received.body.chain,p.common);
   assert.deepEqual(received.body.chain.originalRef,receipt.originalRef);
   assert.deepEqual(received.body.reviewed_reference_pin,p.reviewed_reference_pin);
   assert.equal(received.body.productionAuthority,false);
   return p;
  },
  current(field){
   return native(fieldRequest(field));
  },
  async revokeScientificUse(){
   state.withTransaction({write:true,run:({ledger:liveLedger})=>{
    const n={ledger:liveLedger,approver:createPrincipal({principalId:'scientific-approver-customer-sowing-bridge',type:'USER',organizationId:'org-a',tenantId:'tenant-a'}),
     approverRole:liveLedger.exportSnapshot().records.find(x=>x.ref.logicalId==='role.customer-sowing-bridge.approver'),
     qualificationPolicy:liveLedger.exportSnapshot().records.find(x=>x.ref.logicalId==='policy.customer-sowing-bridge.qualification')};
    new ScientificQualificationService({ledger:liveLedger}).revokeQualifiedKnowledgeUse({revocationLogicalId:'revocation-structured-sowing',revocationVersion:'1',
     qualifiedKnowledgeRef:qualification.ref,qualificationTarget:USE,approverPrincipal:n.approver,
     authorizationDecisionAuditRef:authorization(n,'revoke').ref,reasonCodes:['FIXTURE_REVIEW_WITHDRAWN'],
     audit:audit('evt-shared-revoke',n.approver.principalId)});
   }});
   for(const f of qualificationFixtureFields)assert.equal((await activation(f)).status,403);
  }
 };
}
