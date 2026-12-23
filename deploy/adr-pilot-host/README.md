# ADR v0.3 Thin Pilot Host

Status: deployment packaging only. This directory is not architecture authority and does not create domain authority.

## Purpose

This host binds the frozen ADR v0.3 transport contract to existing governed backend services.

It does not implement recommendation, RuntimeEligibility, RuntimeBinding, DecisionResult, autonomous execution, new scientific semantics, or generic ledger publication.

## Public surface

The domain routes are exactly the frozen P01 v0.3 surface:

- POST /v1/decision-problems
- POST /v1/context-data
- POST /v1/context-references
- POST /v1/context-references/{reference_id}/resolutions
- POST /v1/context-manifests
- POST /v1/knowledge-retrieval-results
- POST /v1/applicability-assessments
- GET /v1/workbench/cases/{assessment_id}
- GET /v1/workbench/escalations

Deployment-only informational endpoints:

- GET /healthz
- GET /ready
- GET /openapi.json

There is no /recommend, /runtime-eligibility, /runtime-bindings, or /decision-results route.

## Authority boundary

The host never calls generic ledger.publish for customer requests.

Every write delegates to the existing governed backend seam:

- publishDecisionProblem
- publishContextDatum
- publishAuthorizedContextReference
- publishResolvedContextDatumReceipt
- publishContextManifest
- executeKnowledgeRetrieval
- assessKnowledgeApplicability

Bearer identity is bound exactly to the request principal before backend execution.

AuthorizationDecisionAudit refs remain replay evidence. They are not treated as bearer capabilities.

## Persistence

AuthorityLedger persistence uses the existing P08 recovery contract:

- createAuthorityRecoveryCheckpoint
- restoreAuthorityRecoveryCheckpoint

The host atomically persists one validated checkpoint and retains the immediately previous checkpoint on the same mounted storage.

Context-reference retained bytes use a content-addressed filesystem store with the same exact SHA-256 identity used by the existing reference-resolution contract.

This is pilot persistence. It is not a claim of multi-region backup, offsite disaster recovery, or production database durability.

## Bootstrap

Preferred customer mode:

ADR_PILOT_BOOTSTRAP_PACKAGE_B64

The package must contain:

- a checkpoint accepted by restoreAuthorityRecoveryCheckpoint;
- deployment-only metadata such as exact Workbench inspection-authorization mappings.

The host does not expose an admin endpoint that bypasses ADR governance to manufacture bootstrap authority.

Synthetic bootstrap:

ADR_PILOT_SYNTHETIC_BOOTSTRAP=true

This is smoke-test only. It reuses the existing non-GEOX v0.3 release acceptance fixture and must never be represented as customer or production authority.

## Authentication

ADR_PILOT_TOKEN_BINDINGS_JSON binds opaque bearer tokens to exact ADR principals. The scoped binding form is:

```json
{
  "<opaque-token>": {
    "principal": {
      "principal_id": "<exact ADR Principal ID>",
      "type": "SERVICE_ACCOUNT",
      "organization_id": "<exact organization>",
      "tenant_id": "<exact tenant>",
      "program_ids": ["<exact program>"]
    },
    "allowed_operations": [
      "executeKnowledgeRetrieval",
      "resolveCustomerEvidence"
    ]
  }
}
```

The host requires exact equality between:

- authenticated token principal;
- request body principal.

`allowed_operations` is a transport-surface allowlist, not an ADR RoleAssignment and not a grant of domain authority. The host enforces it before reading or dispatching a write request, before idempotency-cache lookup, and on the private customer-evidence and Workbench routes. Policies are keyed by the normalized full Principal identity; multiple tokens for one Principal cannot carry conflicting operation sets. Unknown, duplicate, empty, or conflicting operation policies fail closed.

For a non-`SYNTHETIC_SMOKE` checkpoint, a Principal without an explicit operation allowlist is denied at the HTTP boundary. Legacy unwrapped token bindings remain accepted only by the existing `SYNTHETIC_SMOKE` fixture, preserving its historical behavior.

The E2E01 A07-only service Principal is intended to receive exactly:

- `executeKnowledgeRetrieval` — A07 retrieval;
- `resolveCustomerEvidence` — read-only, rights-gated evidence projection.

It must not receive `createApplicabilityAssessment` (A08), `createDecisionProblem` (A01), context writes, or Workbench operations. The existing `knowledge.runtime.use` RoleAssignment remains necessary for A07 but is not sufficient to bypass this host allowlist. The A08 backend and global P01 contract remain unchanged; the restricted Principal cannot reach its route through this host.

Token values must be supplied through deployment secrets and must not be committed.

## Required persistent paths

Default:

- ADR_PILOT_STATE_PATH=/data/adr-pilot-state.json
- ADR_PILOT_SNAPSHOT_DIR=/data/context-snapshots

A real deployment must mount persistent storage at /data or override both variables to another durable mount.

## Context-reference resolution transport representation

P01 freezes the resource contract and forbids semantic reinterpretation but does not select an HTTP framework or byte encoding.

For POST /v1/context-references/{reference_id}/resolutions the thin host mechanically maps:

- reference_ref -> exact AuthorizedContextReference ref
- normalized_context_datum_ref -> exact ContextDatum ref
- resolution -> existing resolution timestamps
- retain_snapshot -> existing retention switch
- provider_response_base64 OR provider_response_utf8 -> exact provider-response bytes

Those bytes enter the existing publishResolvedContextDatumReceipt service. The host does not parse them into agronomic meaning.

## Browser UI

This package does not claim an existing browser Workbench application. It exposes the frozen Workbench read-model API.

A later browser shell may consume that API without widening ADR authority, but its existence is not required for this host acceptance.

## Acceptance

Run:

node deploy/adr-pilot-host/acceptance.mjs

The acceptance proves:

- health and readiness;
- frozen OpenAPI surface;
- bearer/principal fail-closed behavior;
- one real governed ContextDatum write;
- persisted transport idempotency;
- one Workbench case read;
- escalation read;
- recovery-checkpoint restart and replay.

It does not claim commercial validation.

## GEOX A07 bounded customer evidence (candidate, no deployment approval)
Private server-to-server POST /v1/customer-evidence/resolve is read-only, outside the frozen P01 write surface. It authenticates the exact original A07 principal and requires a live trusted resolveCustomerEvidenceGrant port on runtime, absent by default. No request-supplied grant or recovered metadata can enable display. The port must resolve current owner approval, exact manager scope, principal, receipt/Release/member set and approved member projection hashes, exact inspection and artifact RightsPolicy references, evaluator and jurisdiction. Freshness <=60s. Native current Deployment, QualifiedKnowledge, inspection and hardened current rights evaluation all run before display; unsupported obligations deny. No raw source bytes, Ledger record, A08, scientific applicability or action. Initial bounded support only for full releases of QualifiedKnowledge with explicit CORN/SOYBEAN member classifications; DerivedKnowledge and filtered releases HOLD. Actual live owner port, IAM and grant issuance remain separate and are not provisioned by this patch. The host operation allowlist is a second, independent boundary: the A07-only service Principal may reach only A07 retrieval and the read-only evidence resolver, not the generic A08 applicability route.


## TEST_ONLY customer original durability (isolated harness only)

The existing loopback customer-source harness can use
`openDurableCustomerSourceStateV1({statePath, bootstrapLedger})` from
`customer-source-durable-state.mjs`. Provide a new absolute file path in a
service-owned local POSIX directory with mode 0700. An explicit bootstrap
requires an ADR ledger whose scoped originals are not already in another store.
It will never overwrite a checkpoint. On reopen after `close()`, use the same
path without a bootstrap ledger. Missing or corrupt canonical files fail
closed, without reading a backup or replacing them.

The transaction port is unchanged: `withTransaction({write,run})` is sync,
and receives the ADR ledger and tenant-scoped artifact store. The isolated
adapter commits existing native ADR recovery records and matched exact original
bytes in one private file using staged fsync/rename and directory fsync.
References, use authorization and review semantics are unchanged. No routes
are enabled by this adapter. It supports one isolated host per local
directory; there is no cross-process/shared-volume fencing, backup
qualification, real-customer approval or production deployment. A caller
must not reuse the directory for live operations.

To run the original suite against the new adapter on Node 24:

```sh
node acceptance/source-materialization/customer-source-isolation-http.test.mjs --durable
```

### In-process TEST_ONLY private PDF composition

`openCustomerPrivatePdfRuntimeV1` in `customer-private-pdf-runtime-v1.mjs`
reopens an existing private checkpoint and assembles the native guarded
original, dynamic source registration/read, extraction, reviewer and reviewed
sowing/P-label projection ports. It does not start an HTTP server, create a
checkpoint, resolve configurable module paths, or issue any grants. Supply
the current field/workspace route approval and the trusted identity,
registration, ownership/provenance, read, reviewer and exact projection
selection functions explicitly from the executable host. A route approval
only admits reachability; native operations still independently enforce
applicable rights and review/qualification. The optional structured and fixed
PDF lists do not authorize any unlisted slot.

Use a private Linux POSIX directory with the existing one-process custody requirement
and executable `/usr/bin/pdftotext` and `/usr/bin/flock`. Windows Node is not a compatible host
for this composition. The same runtime instance must serve all of its
consumers. The durable store rejects duplicate opens within and across cooperating
processes on the same local filesystem using a private, stable `.custody.lock`
inode with a nonblocking kernel lock held for the whole lifetime. Do not delete
or replace the lock file; kernel ownership releases on normal close or process
exit, including a crash. This does not authorize shared/network filesystems or
other noncooperating writers. Call synchronous `close()` on shutdown. Missing or
malformed checkpoint, stale/absent route approval, and incomplete authority
ports fail closed. This is not a release approval or real-customer provisioning
procedure.

To mount the existing independent reviewer workbench against that **same**
already-open runtime, the trusted executable host can call
`listenCustomerPrivatePdfReviewerV1({runtime, managerPrincipal,
tokenBindings, tokenOperationPolicies, clock})` from
`customer-source-isolation.mjs`. It binds an ephemeral loopback listener with
only the existing reviewer workbench and review routes. It cannot reach the
structured original intake or sowing activation routes; it does not open the
checkpoint again. The manager and identities outside that exact organization
and tenant are rejected even if mistakenly present with reviewer transport
operations. Current bearer bindings and operation policies are rechecked on
every request; the native reviewer port remains independently authoritative
for current role, source rights and exact compilation. Configure those maps
only from the trusted existing authentication/session boundary; do not expose
bearer tokens in browser storage, a URL or config shipped to customers.
The shared runtime owns at most one such listener: closing the runtime also
closes admission/listener (including closed-during-start), and a separately
closed listener releases its registration. This is an assembly
entry for a trusted TEST_ONLY host, not an independent identity-provider,
new public listener, or provisioned user/role. For the existing same-origin FDW session gateway, the trusted host may supply
`resolveReviewerCredential` instead of `tokenBindings` (not both). This
asynchronous callback must revalidate the existing formal provider credential
and return only its independently authorized, exact ADR principal, or null.
The listener never decodes, caches or issues tokens; it verifies at admission,
again inside the serialized request, and at the existing native currentness
checks. The independently enforced transport operation policy and native
review role/source/compilation rights are unchanged. In this mode the browser
uses the FDW same-origin session's CSRF and request ID, not bearer storage.
The already authorized test-only gateway must forward only its exact reviewer
paths to this listener and preserve its nonce CSP. A trusted host and
independently authorized real reviewer and source remain required.

### Explicit, independently authorized original-faithfulness test custody

`bootstrapOwnerPrivatePdfTestAuthorityV1` is a trusted local operator seam
for a **new** isolated private TEST_ONLY checkpoint. It requires an exact
current owner-approved single-source scope, three distinct human principals
(rights owner, manager, independent reviewer), independently checked
publisher/license evidence and exact original/evidence bytes. The native
source registry, existing RightsPolicy/RightsGrant, built-in
AGRONOMY_REVIEWER role and existing inspection governance are used; the
authorization is at most 48 hours. No identity creation, no HTTP approval
route, no production rights, no qualification or deployment scope. The
bootstrap never pre-seeds the original. It cannot overwrite a checkpoint;
the trusted operator keeps the exact returned native refs privately.

`createOwnerPrivatePdfTestAuthorityV1` binds the existing native registration,
read, extraction, and source-faithfulness review ports to those refs, exact
PDF digest, field and currently active independently authorized scope. The
trusted host must recheck the actual owner approval, source license and
independent real identities; none may be inferred from browser input or
a fixture/unauthenticated JSON file. Scientific projection ports are denied.

On the existing manager's successful ordinary upload, an optional
independent `resolveApprovedArtifactExcerpt` trusted port can materialize
only the previously authorized exact artifact's DISPLAY_EXCERPT grant in
the same single-writer transaction. It requires the independently existing
reviewer source-read grant, exact built-in role, source governance without
qualification/deployment scope, exact policy owner separate from both users,
and the exact original hash/ref and validity window. Absent approval yields
no grant; malformed or changed approval fails closed without partial write.
A retry cannot replace or reissue a revoked prior grant. No other native
rights or roles are minted by this registration hook, and the existing
scientific-use and qualification gates are unchanged.
