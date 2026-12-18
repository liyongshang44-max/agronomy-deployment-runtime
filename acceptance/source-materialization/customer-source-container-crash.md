# ADR customer source crash qualification (TEST_ONLY)

This opt-in acceptance harness qualifies the isolated durable source adapter, not the deployed ADR pilot. It uses the existing official Node 24 Linux base family (`node:24-bookworm-slim` in the pilot Dockerfile). On Windows, run the harness from a connected WSL 2 distribution using a local Docker Desktop Linux engine; only the Linux container needs POSIX permissions and filesystem semantics. A normal Linux Docker host is also supported but is not Windows-host evidence.

Use a disposable checkout of this exact commit (clean tracked files), Node 24, Git, and a locally present approved official Node 24 Linux `node@sha256:...` image. Obtain the immutable image reference through the existing image approval process; the harness has no pull step and refuses ambiguous tags or remote Docker contexts.

```sh
# Primary Linux-container matrix, including Docker Desktop's Linux engine on Windows
node acceptance/source-materialization/customer-source-container-crash.mjs --linux-container 'node@sha256:<approved-64-hex-image-digest>'

# Runs the same five worker phases directly on Linux; not container evidence
node acceptance/source-materialization/customer-source-container-crash.mjs --native-process-only
```

The harness passes only the exact tracked Git archive through stdin; no checkout, customer directory, credentials, network, port, or socket is mounted. A unique disposable Docker named volume has an isolated root-owned test-code directory and a 0700 state directory owned by the Node uid. One nonroot writer container at a time owns the state; each is replaced before the next phase, and the harness removes only its own container/volume. The tests must never point at the installed ADR pilot or its data.

Required qualification receipts:

1. `initialize`: the synthetic exact original is absent.
2. `abort-before-publish`: a worker really receives `SIGKILL` after fsynced temporary-file publication staging but before canonical rename.
3. `reconcile-abort`: a replacement worker sees the leftover staging file but no committed ledger record or bytes.
4. `abort-after-publish`: a separate worker commits one uploaded original and independent native review; both field projections use the same original; only then does it receive `SIGKILL`.
5. `reconcile-publish`: another worker reads the identical original receipt and exact QualifiedKnowledge ref without reseeding them, and denies foreign/withdrawn access.

`PASS_ADR_CUSTOMER_ORIGINAL_SIGKILL_RECOVERY_TEST_ONLY` with `mode: LINUX_CONTAINER` is the container evidence. Retain the preflight exact source commit, image digest/ID and local runner identity with the receipt; the harness cannot infer whether the Linux daemon runs on Windows. Evidence is fail-closed process crash and replacement on one writer, not host power failure, shared-volume fencing or permission to deploy. Reopened field authorization remains external and is not restored from the artifact file. The pilot Dockerfile/routes, product config and all production authorization are unchanged.

Official references: [Docker volumes](https://docs.docker.com/engine/storage/volumes/) and [Docker Desktop Windows/WSL integration](https://docs.docker.com/desktop/features/wsl/).
