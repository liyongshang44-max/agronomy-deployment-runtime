import { strict as assert } from 'node:assert';
import { publishRightsPolicy, publishRightsGrant } from '../../packages/rights-authority/src/index.mjs';
import { createReviewedSowingFieldProjectionV1 } from '../../deploy/adr-pilot-host/reviewed-sowing-field-projection-v1.mjs';
import { AuthorityLedger } from '../../packages/provenance/src/index.mjs';
import { ExactArtifactStore, SourceRegistry } from '../../packages/source-registry/src/index.mjs';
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
const TEXT='Structured synthetic source\n'+JSON.stringify(PARAMETERS)+'\n';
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

function setup() {
  const ledger = new AuthorityLedger();
  const stores=new Map(), k=s=>JSON.stringify([s.organizationId,s.tenantId]);
  const artifactStore={
    putForScope(scope,bytes){const key=k(scope);if(!stores.has(key))stores.set(key,new ExactArtifactStore());return stores.get(key).put(bytes);},
    getForScope(scope,hash){return stores.get(k(scope)).get(hash);}
  };
  const sourceRegistry = new SourceRegistry({ ledger, artifactStore });
  const source = sourceRegistry.registerSource({
    logicalId: 'source.customer-sowing-bridge',
    version: '1',
    sourceType: 'PROTOCOL',
    title: 'K04 Lifecycle Source',
    ownership: { organizationId: 'org-a', tenantId: 'tenant-a' },
    audit: audit('evt-source', 'source-admin')
  });
  const artifact = sourceRegistry.materializeArtifact({
    logicalId: 'artifact.customer-sowing-bridge',
    version: '1',
    sourceRef: source.ref,
    bytes: Buffer.from(TEXT, 'utf8'),
    mediaType: 'text/plain',
    materializationIdentity: 'customer-sowing-bridge-v1',
    acquisition: { method: 'FIXTURE', acquiredAt: '2026-08-15T15:45:00Z' },
    audit: audit('evt-artifact', 'source-admin')
  });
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
      const start=bytes.indexOf(10)+1,endExclusive=bytes.length-1;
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


const env=setup();
const allowed=decision(env,{logicalId:'allow-structured-sowing',disposition:'QUALIFY_USE'});
const knowledge=env.service.publishQualifiedKnowledge({qualifiedKnowledgeLogicalId:'tenant-qualified-sowing',qualifiedKnowledgeVersion:'1',
 qualificationDecisionRefs:[allowed.ref],audit:audit('publish-qualified-structured-sowing',env.approver.principalId)});
const owner={principalId:'rights-owner',type:'USER',organizationId:'org-a',tenantId:'tenant-a'};
const actor={...owner,principalId:'customer-authorized-user'};
const outsider={...actor,tenantId:'tenant-b'};
const {ledger,artifactStore,artifact}=env;
const issued='2026-08-15T15:51:00.000Z',until='2026-08-16T00:00:00.000Z';
let ms=Date.parse('2026-08-15T15:52:00.000Z');
const rightsAudit=(eventId)=>({eventId,occurredAt:issued,actor:{id:owner.principalId,type:owner.type}});
const policy=(id)=>publishRightsPolicy({ledger,logicalId:id,version:'1',ownership:{organizationId:'org-a',tenantId:'tenant-a'},
 ownerPrincipal:owner,basis:{class:'INTERNAL_POLICY',evidenceRefs:[]},audit:rightsAudit(id)});
const legal=policy('private-structured-source-rights'),missing=policy('missing-private-structured-source-rights');
publishRightsGrant({ledger,logicalId:'private-structured-source-rights-grant',version:'1',rightsPolicyRef:legal.ref,subjectRef:artifact.ref,
 grantee:{organizationId:actor.organizationId,tenantId:actor.tenantId,principalId:actor.principalId},
 rules:['READ_FOR_EXTRACTION','EXTRACT_CLAIM','RETAIN_DERIVED'].map(operation=>({operation,purposes:[USE.use],jurisdictions:['NL'],obligations:[]})),
 validFrom:issued,validUntil:until,grantorPrincipal:owner,audit:rightsAudit('private-rights-issued')});
const scope=(id,tenant_id='tenant-a')=>({tenant_id,project_id:'test-only-project',group_id:'test-only-group',field_id:id});
const rows=new Map();
const saved=Object.fromEntries(Object.entries(PARAMETERS).filter(([k])=>!['schema','density','depth_cm'].includes(k)));
function assign(field,season){
 rows.set(field+':'+season,{status:'ACTIVE',scope:scope(field),season_id:season,field_grant_ref:'test-field-grant-'+field,boundary_sha256:(field==='field-a'?'a':'b').repeat(64),
  organizationId:actor.organizationId,principalId:actor.principalId,usage:USE.use,issued_at:issued,valid_from:issued,valid_until:until,jurisdiction:'NL',
  qualifiedKnowledgeRef:knowledge.ref,originalRef:artifact.ref,rightsPolicyRef:legal.ref,rightsEvaluator:owner,saved:{...saved}});
}
assign('field-a','season-a');assign('field-b','season-b');
const session={},foreignSession={};
const bridge=createReviewedSowingFieldProjectionV1({ledger,artifactStore,clock:()=>ms,authenticateCustomer:s=>s===session?actor:s===foreignSession?outsider:null,
 resolveFieldSelection:({scope,season_id})=>rows.get(scope.field_id+':'+season_id)});
const ask=(field,season,token=session,tenant)=>bridge.project(token,{scope:scope(field,tenant),season_id:season});
export const first=ask('field-a','season-a'), second=ask('field-b','season-b');
assert.deepEqual(first.common,second.common);
assert.deepEqual(first.reviewed_reference.density,PARAMETERS.density);
assert.deepEqual(second.reviewed_reference.depth_cm,PARAMETERS.depth_cm);
assert.equal(first.reviewed_reference.original_sha256,artifact.semanticPayload.contentHash.slice(7));
assert.equal(first.reviewed_reference.review_ref,second.reviewed_reference.review_ref);
assert.notEqual(first.reviewed_reference_pin.sha256,second.reviewed_reference_pin.sha256);
assert.notEqual(first.reviewed_reference_pin.ref,second.reviewed_reference_pin.ref);
assert.notEqual(first.field_grant_ref,second.field_grant_ref);
assert.notEqual(first.boundary_sha256,second.boundary_sha256);
ms+=15_000;assert.deepEqual(ask('field-a','season-a'),first);
assert.throws(()=>ask('field-c','season-a'),{code:'SOWING_PROJECTION_FIELD_SELECTION_DENIED'});
assert.throws(()=>ask('field-a','season-b'),{code:'SOWING_PROJECTION_FIELD_SELECTION_DENIED'});
assert.throws(()=>ask('field-a','season-a',foreignSession),{code:'SOWING_PROJECTION_FIELD_SELECTION_DENIED'});
assert.throws(()=>ask('field-a','season-a',foreignSession,'tenant-b'),{code:'SOWING_PROJECTION_FIELD_SELECTION_DENIED'});
assert.throws(()=>bridge.project(session,{scope:scope('field-a'),season_id:'season-a',density:PARAMETERS.density}),{code:'SOWING_PROJECTION_REQUEST_INVALID'});
const record=rows.get('field-b:season-b');
record.saved.variety_name='different variety';
assert.throws(()=>ask('field-b','season-b'),{code:'SOWING_PROJECTION_FIELD_CONTEXT_MISMATCH'});
record.saved.variety_name=PARAMETERS.variety_name;
record.saved.season_start_date='2041-05-01';
assert.throws(()=>ask('field-b','season-b'),{code:'SOWING_PROJECTION_FIELD_CONTEXT_MISMATCH'});
record.saved.season_start_date=PARAMETERS.season_start_date;
record.rightsPolicyRef=missing.ref;
assert.throws(()=>ask('field-b','season-b'),{code:'RIGHTS_DENIED'});
record.rightsPolicyRef=legal.ref;
env.service.revokeQualifiedKnowledgeUse({revocationLogicalId:'revocation-structured-sowing',revocationVersion:'1',
 qualifiedKnowledgeRef:knowledge.ref,qualificationTarget:USE,approverPrincipal:env.approver,
 authorizationDecisionAuditRef:authorization(env,'revoke').ref,reasonCodes:['FIXTURE_REVIEW_WITHDRAWN'],
 audit:audit('revoke-structured-sowing',env.approver.principalId)});
assert.throws(()=>ask('field-a','season-a'),{code:'QUALIFIED_USE_NOT_ACTIVE'});
assert.throws(()=>ask('field-b','season-b'),{code:'QUALIFIED_USE_NOT_ACTIVE'});
console.log('PASS TEST_ONLY_NATIVE_K01_K04_TO_TWO_DISTINCT_REVIEWED_SOWING_FIELD_PINS');
