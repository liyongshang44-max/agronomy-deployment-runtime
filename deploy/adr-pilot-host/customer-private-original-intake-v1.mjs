// Native TEST_ONLY host composition; integrations use the host, not authority imports.
// Customer-private source original intake boundary; not mounted by a host.
// Source registration, applicability, qualification and publication remain separate.
// This adapter is synchronous: it uses the existing content-addressed store + ledger,
// not a cross-store transaction. A durable host must supply trusted scoped ports and
// handle interrupted/orphan object writes before exposing this operation.
import { isDeepStrictEqual } from 'node:util';
import { SourceRegistry, sourceContentHash } from '../../packages/source-registry/src/index.mjs';
import { sameAuthorityRef } from '../../packages/contracts/src/authority.mjs';
import { evaluateRightsReadOnly } from '../../packages/rights-authority/src/index.mjs';
import { semanticHash } from '../../packages/canonicalization/src/index.mjs';

const PURPOSE = 'CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL';
const LIMIT = 4 * 1024 * 1024;
const PDF_LIMIT = 2 * 1024 * 1024;
const METHODS = new Set(['INTAKE_ORIGINAL', 'READBACK_ORIGINAL']);
const MEDIA = new Set(['application/pdf', 'text/plain']);
const exactKeys = (x, keys) => !!x && typeof x === 'object' && !Array.isArray(x)
  && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
const label = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(x);
const sha = x => typeof x === 'string' && /^sha256:[a-f0-9]{64}$/.test(x);
const time = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x;
const sameScope = (a,b) => label(a?.organizationId) && label(a?.tenantId)
  && a.organizationId === b?.organizationId && a.tenantId === b?.tenantId;
const fail = code => { throw Object.assign(new Error(code), { code }); };

export function createCustomerPrivateOriginalIntakeV1({
  ledger, artifactStore, authenticateCustomer, resolveOriginalAdmission, clock = Date.now
} = {}) {
  if (!ledger || typeof ledger.listVersions !== 'function'
    || typeof artifactStore?.putForScope !== 'function' || typeof artifactStore?.getForScope !== 'function'
    || typeof authenticateCustomer !== 'function' || typeof resolveOriginalAdmission !== 'function'
    || typeof clock !== 'function') fail('PRIVATE_ORIGINAL_TRUSTED_PORTS_REQUIRED');
  const registry = new SourceRegistry({ledger, artifactStore});

  function authorize(session, slotId, operation) {
    const ms = clock();
    if (!label(slotId) || !METHODS.has(operation) || !Number.isSafeInteger(ms)
      || ms < 0 || ms > 8640000000000000) fail('PRIVATE_ORIGINAL_REQUEST_INVALID');
    const now = new Date(ms).toISOString();
    const resolved = authenticateCustomer(session);
    if (resolved?.type !== 'USER' || !label(resolved?.principalId)
      || !sameScope(resolved,resolved)) fail('PRIVATE_ORIGINAL_ADMISSION_DENIED');
    const actor = Object.freeze({
      principalId: resolved.principalId, type: 'USER',
      organizationId: resolved.organizationId, tenantId: resolved.tenantId
    });
    const grant = resolveOriginalAdmission({actor, slotId, operation, at: now});
    if (!grant || grant.operation !== operation || grant.slotId !== slotId
      || grant.status !== 'ACTIVE' || grant.principalId !== actor.principalId || !sameScope(grant, actor)
      || !label(grant.admissionId) || !label(grant.artifactId) || !label(grant.artifactVersion)
      || !sha(grant.originalHash) || !MEDIA.has(grant.mediaType)
      || !time(grant.validFrom) || !time(grant.validUntil)
      || Date.parse(grant.validFrom) > ms || Date.parse(grant.validUntil) <= ms
      || grant.purpose !== PURPOSE || !label(grant.jurisdiction)) fail('PRIVATE_ORIGINAL_ADMISSION_DENIED');
    // Resolve native exact refs only after the independent customer admission succeeds.
    const source = registry.resolveSource(grant.sourceRef);
    if (!sameScope(source.semanticPayload.ownership, actor)) fail('PRIVATE_ORIGINAL_ADMISSION_DENIED');
    const checks = operation === 'INTAKE_ORIGINAL' ? ['ACQUIRE','RETAIN_FULLTEXT'] : ['RETAIN_FULLTEXT'];
    const rights = checks.map(operation => evaluateRightsReadOnly({
      ledger, rightsPolicyRef: grant.rightsPolicyRef, subjectRef: source.ref, actor,
      evaluatorPrincipal: grant.rightsEvaluator, operation, purpose: PURPOSE,
      jurisdiction: grant.jurisdiction, evaluatedAt: now, enforceableObligations: []
    }));
    return {actor,grant:grant.mediaType==='application/pdf'?structuredClone(grant):grant,source,rights,now};
  }

  function currentArtifact(grant, source) {
    const ref = ledger.listVersions('SourceArtifact', grant.artifactId)
      .find(row => row?.version === grant.artifactVersion);
    if (!ref) return null;
    const record = registry.resolveArtifact(ref);
    const p = record.semanticPayload;
    if (!sameAuthorityRef(p?.sourceRef, source.ref) || p?.contentHash !== grant.originalHash
      || p?.mediaType !== grant.mediaType || p?.materializationIdentity !== grant.slotId) {
      fail('PRIVATE_ORIGINAL_VERSION_CONFLICT');
    }
    return record;
  }

  function confirmPdfAdmission(session,grant,operation) {
    if(grant.mediaType!=='application/pdf')return;
    const current=authorize(session,grant.slotId,operation);
    if(!isDeepStrictEqual(current.grant,grant))fail('PRIVATE_ORIGINAL_ADMISSION_DENIED');
  }

  function receipt(record) {
    const bytes = registry.readArtifactBytes(record.ref);
    return Object.freeze({
      sourceRef: record.semanticPayload.sourceRef, originalRef: record.ref,
      originalHash: record.semanticPayload.contentHash, byteLength: bytes.byteLength,
      mediaType: record.semanticPayload.mediaType, scientificUse: 'NOT_GRANTED_BY_INTAKE'
    });
  }

  return Object.freeze({
    intakeOriginal(session, request) {
      if (!exactKeys(request,['slotId','bytes']) || !label(request.slotId)
        || !(request.bytes instanceof Uint8Array) || request.bytes.byteLength === 0
        || request.bytes.byteLength > LIMIT) fail('PRIVATE_ORIGINAL_REQUEST_INVALID');
      const bytes = Buffer.from(request.bytes);
      const {actor,grant,source,rights,now} = authorize(session, request.slotId, 'INTAKE_ORIGINAL');
      if(grant.mediaType==='application/pdf'&&bytes.length>PDF_LIMIT)fail('PRIVATE_ORIGINAL_REQUEST_INVALID');
      if (sourceContentHash(bytes) !== grant.originalHash) fail('PRIVATE_ORIGINAL_EXACT_BYTES_MISMATCH');
      if (grant.mediaType === 'application/pdf' && !bytes.subarray(0,5).equals(Buffer.from('%PDF-'))) {
        fail('PRIVATE_ORIGINAL_MEDIA_MISMATCH');
      }
      const provenance=grant.registrationOriginProof;
      if(provenance!==undefined&&(grant.mediaType!=='application/pdf'||
        !exactKeys(provenance,['mode','authorityId','evidenceId'])||
        !['TRUSTED_SOURCE_PROVENANCE','AUTHORIZED_CUSTOMER_OWNER'].includes(provenance.mode)||
        !label(provenance.authorityId)||provenance.authorityId===actor.principalId||!label(provenance.evidenceId)))
       fail('PRIVATE_ORIGINAL_ADMISSION_DENIED');
      const old = currentArtifact(grant, source);
      if (old) {
        if(provenance&&!ledger.auditFor(old.ref).some(a=>a.details?.registrationOriginProof?.mode===provenance.mode))
         fail('PRIVATE_ORIGINAL_VERSION_CONFLICT');
        const value=receipt(old);
        confirmPdfAdmission(session,grant,'INTAKE_ORIGINAL');
        return value;
      }
      const auditId = semanticHash('PrivateOriginalIntake', {source:source.ref,slot:grant.slotId,admission:grant.admissionId});
      const inputRefs = [...new Map([
        grant.rightsPolicyRef, ...rights.flatMap(r=>r.grantRefs)
      ].map(ref=>[JSON.stringify(ref),ref])).values()];
      const selectedRegistry=grant.mediaType==='application/pdf'&&typeof artifactStore.putPrivatePdfForScope==='function'
        ?new SourceRegistry({ledger,artifactStore:{
          putForScope:(scope,bytes)=>artifactStore.putPrivatePdfForScope(scope,bytes),
          getForScope:(scope,digest)=>artifactStore.getForScope(scope,digest)
        }}):registry;
      const record = selectedRegistry.materializeArtifact({
        logicalId: grant.artifactId, version: grant.artifactVersion, sourceRef: source.ref,
        bytes, mediaType: grant.mediaType, materializationIdentity: grant.slotId,
        acquisition: {method:'CUSTOMER_PRIVATE_UPLOAD', acquiredAt:now},
        audit: {eventId:'private-original:'+auditId, occurredAt:now,
          actor:{type:'USER', id:actor.principalId}, inputRefs,
          details:{admissionId:grant.admissionId, usage:'ORIGINAL_INTAKE_ONLY',...(provenance?{registrationOriginProof:provenance}:{})}}
      });
      const value=receipt(record);
      confirmPdfAdmission(session,grant,'INTAKE_ORIGINAL');
      return value;
    },
    readbackOriginal(session, request) {
      if (!exactKeys(request,['slotId'])) fail('PRIVATE_ORIGINAL_REQUEST_INVALID');
      const {grant,source} = authorize(session, request.slotId, 'READBACK_ORIGINAL');
      const record = currentArtifact(grant,source);
      if (!record) fail('PRIVATE_ORIGINAL_NOT_RETAINED');
      const value=receipt(record);
      confirmPdfAdmission(session,grant,'READBACK_ORIGINAL');
      return value;
    }
  });
}
