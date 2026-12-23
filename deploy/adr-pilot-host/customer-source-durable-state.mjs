// Isolated, single-host durable state for the existing customer-source boundary.
// Reuses native ADR recovery checkpoints and existing scoped SourceArtifact refs.
// A protected local directory belongs to one TEST_ONLY host, not a shared volume.
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, openSync,
  readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync
} from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  createAuthorityRecoveryCheckpoint, restoreAuthorityRecoveryCheckpoint
} from '../../packages/recovery-operations/src/index.mjs';
import { sourceContentHash } from '../../packages/source-registry/src/index.mjs';

const schema = 'ADR_CUSTOMER_SOURCE_DURABLE_STATE_TEST_ONLY_V1';
const storeKind = 'ISOLATED_SCOPED_EXACT_BYTES';
const hashPattern = /^sha256:[0-9a-f]{64}$/;
const label = v => typeof v === 'string' && v.length > 0 && v.length <= 256 && v.trim() === v;
const objectLimit = 128 * 1024;
const privatePdfLimit = 2 * 1024 * 1024;
const looksLikePdf = bytes => bytes.subarray(0,5).equals(Buffer.from("%PDF-"));
const stateLimit = 32 * 1024 * 1024;
const active = new Set();
const exact = (o, keys) => o && typeof o === 'object' && !Array.isArray(o)
  && Object.keys(o).length === keys.length && keys.every(key => Object.hasOwn(o, key));
const hash = input => 'sha256:' + createHash('sha256').update(JSON.stringify(input)).digest('hex');
const keyFor = (scope, digest) => {
  if (!label(scope?.organizationId) || !label(scope?.tenantId) || typeof digest !== 'string' || !hashPattern.test(digest))
    throw Error('INVALID_SCOPED_EXACT_BYTES_KEY');
  return JSON.stringify([scope.organizationId, scope.tenantId, digest]);
};
const fail = (cause) => Object.assign(new Error('ISOLATED_PERSISTENCE_REJECTED', { cause }),
  { code: 'ISOLATED_PERSISTENCE_REJECTED' });

function decodeObjects(list) {
  if (!Array.isArray(list)) throw Error('INVALID_SCOPED_EXACT_BYTES_STATE');
  const out = new Map();
  for (const item of list) {
    if (!exact(item, ['key','bytes']) || typeof item.key !== 'string'
      || typeof item.bytes !== 'string' || item.bytes.length > 4 * Math.ceil(privatePdfLimit / 3))
      throw Error('INVALID_SCOPED_EXACT_BYTES_ENTRY');
    const scope = JSON.parse(item.key);
    const bytes = Buffer.from(item.bytes, 'base64');
    if (!Array.isArray(scope) || scope.length !== 3 || out.has(item.key)
      || keyFor({organizationId:scope[0],tenantId:scope[1]}, scope[2]) !== item.key
      || !bytes.length || bytes.length > privatePdfLimit || bytes.toString('base64') !== item.bytes
      || sourceContentHash(bytes) !== scope[2]) throw Error('CORRUPT_SCOPED_EXACT_BYTES_ENTRY');
    out.set(item.key, bytes);
  }
  return out;
}

// Check both directions. An authoritative artifact cannot be reconstructed
// from missing bytes, and an object without a scoped authority record isn't retained.
function verifyBindings(ledger, objects) {
  const referenced = new Set();
  for (const {ref, semanticPayload:p} of ledger.exportSnapshot().records) {
    if (ref.kind !== 'SourceArtifact') continue;
    const source = ledger.resolve(p.sourceRef);
    const key = keyFor(source?.semanticPayload?.ownership, p.contentHash);
    if (p.retention?.storeKind !== storeKind || p.retention?.retentionId !== key
      || objects.get(key)?.byteLength !== p.byteLength) throw Error('SCOPED_EXACT_ARTIFACT_BINDING_MISMATCH');
    const bytes=objects.get(key);
    if(bytes.length>objectLimit&&(
      p.mediaType!=='application/pdf'||!looksLikePdf(bytes)||p.acquisition?.method!=='CUSTOMER_PRIVATE_UPLOAD'||
      !ledger.auditFor(ref).some(a=>a.details?.usage==='ORIGINAL_INTAKE_ONLY'&&
        a.eventId?.startsWith('private-original:')&&a.inputRefs?.some(r=>r.kind==='RightsGrant')&&a.inputRefs?.some(r=>r.kind==='RightsPolicy'))
    ))throw Error('PRIVATE_PDF_ARTIFACT_BINDING_REQUIRED');
    referenced.add(key);
  }
  if (referenced.size !== objects.size) throw Error('UNREFERENCED_SCOPED_EXACT_BYTES');
}

function readCurrent(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) || stat.size <= 0 || stat.size > stateLimit)
      throw Error('CUSTOMER_SOURCE_STATE_FILE_REJECTED');
    const stored = JSON.parse(readFileSync(fd, 'utf8'));
    if (!exact(stored, ['schema','checkpoint','objects','integrity'])
      || stored.schema !== schema || hash(stored.objects) !== stored.integrity)
      throw Error('CUSTOMER_SOURCE_STATE_INTEGRITY_REJECTED');
    const objects = decodeObjects(stored.objects);
    const {ledger} = restoreAuthorityRecoveryCheckpoint(stored.checkpoint);
    verifyBindings(ledger, objects);
    return {ledger,objects};
  } finally { closeSync(fd); }
}

function encode(ledger, objects) {
  verifyBindings(ledger, objects);
  const entries = [...objects].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key,bytes]) => ({key, bytes:bytes.toString('base64')}));
  const checkpoint = createAuthorityRecoveryCheckpoint({ledger,capturedAt:new Date().toISOString()});
  const out = Buffer.from(JSON.stringify({schema,checkpoint,objects:entries,integrity:hash(entries)}));
  if (out.length > stateLimit) throw Error('CUSTOMER_SOURCE_STATE_LIMIT');
  return out;
}

function publish(path, bytes, create, hooks) {
  const dir = dirname(path);
  const stage = join(dir,'.customer-source-' + randomUUID() + '.tmp');
  let fd, staged = false;
  try {
    fd = openSync(stage, 'wx', 0o600);
    staged = true;
    writeFileSync(fd, bytes);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    hooks.beforePublish();
    if (create) {
      // A retry or another bootstrap may never replace an existing checkpoint.
      linkSync(stage, path);
      hooks.committed();
      unlinkSync(stage);
    } else {
      renameSync(stage,path);
      hooks.committed();
    }
    staged = false;
    const directory = openSync(dir,constants.O_RDONLY | constants.O_DIRECTORY);
    try { fsyncSync(directory); } finally { closeSync(directory); }
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (staged) try { unlinkSync(stage); } catch {}
  }
}

// The original single-writer requirement must also hold across processes.
// Linux flock locks the shared open file description inherited by its child.
// Keep the FD for the runtime lifetime; kernel releases it even after a crash.
// Never remove the lock inode or infer authority from its mere existence.
function acquireCustody(path) {
  const lockPath=path+'.custody.lock';
  let fd;
  const assertCurrent=()=>{
    try {
      const held=fstatSync(fd),named=lstatSync(lockPath);
      if (!held.isFile() || !named.isFile() || held.nlink!==1 || named.nlink!==1 ||
          (held.mode&0o077) || held.dev!==named.dev || held.ino!==named.ino)
        throw Error();
    } catch { throw Error('CUSTOMER_SOURCE_CUSTODY_LOCK_INVALID'); }
  };
  try {
    fd=openSync(lockPath,constants.O_CREAT|constants.O_RDWR|constants.O_NOFOLLOW,0o600);
    assertCurrent();
    const result=spawnSync('/usr/bin/flock',['--nonblock','--exclusive','3'],{
      stdio:['ignore','ignore','ignore',fd],timeout:5000
    });
    if (result.error || result.status===null || result.status>1) throw Error('CUSTOMER_SOURCE_CUSTODY_LOCK_UNAVAILABLE');
    if (result.status===1) throw Error('CUSTOMER_SOURCE_STATE_ALREADY_OPEN');
    assertCurrent();
    return Object.freeze({assertCurrent,release(){closeSync(fd);}});
  } catch(cause) {
    if(fd!==undefined)closeSync(fd);
    throw cause;
  }
}

export function openDurableCustomerSourceStateV1({statePath,bootstrapLedger,beforePublish=()=>{}}={}) {
  if (typeof statePath !== 'string' || !isAbsolute(statePath) || typeof beforePublish !== 'function')
    throw TypeError('CUSTOMER_SOURCE_DURABLE_PATH_REQUIRED');
  const dir=realpathSync(dirname(statePath));
  const mode=lstatSync(dir);
  if (!mode.isDirectory() || (mode.mode & 0o077))
    throw Error('CUSTOMER_SOURCE_PRIVATE_DIRECTORY_REQUIRED');
  const path=join(dir,basename(statePath));
  if (active.has(path)) throw Error('CUSTOMER_SOURCE_STATE_ALREADY_OPEN');
  const custody=acquireCustody(path);
  // Open is distinct from bootstrap. A missing or corrupt file is never seeded
  // implicitly and previous or temporary files are never substituted.
  try {
    if (bootstrapLedger !== undefined) {
      publish(path, encode(bootstrapLedger,new Map()),true,{beforePublish:custody.assertCurrent,committed:()=>{}});
    }
    custody.assertCurrent();readCurrent(path);custody.assertCurrent();
    active.add(path);
  } catch(cause) {custody.release();throw cause;}
  let open=false, closed=false, uncertain=false;
  const enter = () => {
    if (closed || open) throw Error('CUSTOMER_SOURCE_DURABLE_TRANSACTION_UNAVAILABLE');
    if (uncertain) throw fail(new Error('CUSTOMER_SOURCE_DURABLE_OUTCOME_UNCONFIRMED'));
    try {custody.assertCurrent();}catch(cause){uncertain=true;throw fail(cause);}
    open=true;
  };
  return Object.freeze({
    withTransaction({write,run}) {
      if (typeof write !== 'boolean' || typeof run !== 'function') throw TypeError('INVALID_CUSTOMER_SOURCE_TRANSACTION');
      enter();
      let live=true;
      try {
        let state;
        try { state=readCurrent(path); } catch(cause) { uncertain=true; throw fail(cause); }
        const {ledger,objects}=state;
        const putScoped=(scope,bytes,pdf)=>{
            if (!live || !write) throw Error('ISOLATED_READ_ONLY');
            const value=Buffer.from(bytes);
            if (!value.length || value.length > (pdf?privatePdfLimit:objectLimit)) throw Error('INVALID_SCOPED_EXACT_BYTES_SIZE');
            if(pdf&&!looksLikePdf(value))throw Error('INVALID_PRIVATE_PDF_BYTES');
            const contentHash=sourceContentHash(value), key=keyFor(scope,contentHash);
            if (!objects.has(key)) objects.set(key,value);
            return {storeKind,retentionId:key,contentHash,byteLength:value.length};
        };
        const artifactStore=Object.freeze({
          putForScope(scope,bytes){return putScoped(scope,bytes,false);},
          // Only the authorized native private-original intake selects this port.
          // Commit and reopen independently require a matching PDF authority and intake audit.
          putPrivatePdfForScope(scope,bytes){return putScoped(scope,bytes,true);},
          getForScope(scope,digest) {
            if (!live) throw Error('CUSTOMER_SOURCE_DURABLE_TRANSACTION_UNAVAILABLE');
            const value=objects.get(keyFor(scope,digest));
            if (!value) throw Error('SCOPED_EXACT_BYTES_UNAVAILABLE');
            return Buffer.from(value);
          }
        });
        const result=run({ledger,artifactStore});
        if (result && typeof result.then === 'function') throw TypeError('CUSTOMER_SOURCE_TRANSACTION_MUST_BE_SYNC');
        if (write) {
          let committed=false;
          try {
            publish(path,encode(ledger,objects),false,{beforePublish:()=>{beforePublish();custody.assertCurrent();},committed:()=>{committed=true;}});
          } catch(cause) {
            // The old canonical state is still valid for a pre-rename abort.
            // A late failure may not accept requests before controlled reopen.
            uncertain=committed;
            throw fail(cause);
          }
        }
        return result;
      } finally {live=false;open=false;}
    },
    counts() {
      enter();
      try {
        const {ledger,objects}=readCurrent(path);
        const kinds=Object.create(null);
        for (const {ref} of ledger.exportSnapshot().records) kinds[ref.kind]=(kinds[ref.kind]??0)+1;
        return {objects:objects.size,records:{...kinds}};
      } catch(cause) { uncertain=true; throw fail(cause); } finally {open=false;}
    },
    close() {
      if (open) throw Error('CUSTOMER_SOURCE_TRANSACTION_STILL_OPEN');
      if (closed) return;
      closed=true;
      try{custody.release();}finally{active.delete(path);}
    }
  });
}
