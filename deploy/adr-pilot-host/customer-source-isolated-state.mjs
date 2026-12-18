// In-memory isolation entry only. Atomic for one process; not durable storage.
// Each operation sees native replayed authority records + a staged exact-byte map.
// No runtime is started and no state is read from disk.
import { replayAuthorityRecoverySnapshot } from '../../packages/recovery-operations/src/index.mjs';
import { sourceContentHash } from '../../packages/source-registry/src/index.mjs';

export function createIsolatedCustomerSourceStateV1({initialLedger,beforePublish=()=>{}}={}){
 if(!initialLedger||typeof initialLedger.exportSnapshot!=='function'||typeof beforePublish!=='function')throw TypeError('ISOLATION_CONFIG_REQUIRED');
 let installed={snapshot:initialLedger.exportSnapshot(),objects:new Map()};
 let open=false;
 return Object.freeze({
  withTransaction({write,run}){
   if(open||typeof run!=='function'||typeof write!=='boolean')throw TypeError('INVALID_ISOLATED_TRANSACTION');
   open=true;
   try{
    const ledger=replayAuthorityRecoverySnapshot(installed.snapshot).ledger;
    const objects=new Map(installed.objects);
    const key=(scope,hash)=>JSON.stringify([scope.organizationId,scope.tenantId,hash]);
    const artifactStore={
     putForScope(scope,bytes){
      if(!write)throw Error('ISOLATED_READ_ONLY');
      const value=Buffer.from(bytes),contentHash=sourceContentHash(value),k=key(scope,contentHash);
      if(!objects.has(k))objects.set(k,value);
      return {storeKind:'ISOLATED_SCOPED_EXACT_BYTES',retentionId:k,contentHash,byteLength:bytes.byteLength};
     },
     getForScope(scope,hash){
      const value=objects.get(key(scope,hash));if(!value)throw Error('SCOPED_EXACT_BYTES_UNAVAILABLE');
      return Buffer.from(value);
     }
    };
    const result=run({ledger,artifactStore});
    if(result&&typeof result.then==='function')throw TypeError('ISOLATED_TRANSACTION_MUST_BE_SYNC');
    if(write){
     const snapshot=ledger.exportSnapshot();
     try{beforePublish();}catch(cause){throw Object.assign(new Error('ISOLATED_PERSISTENCE_REJECTED',{cause}),{code:'ISOLATED_PERSISTENCE_REJECTED'});}
     installed={snapshot,objects};
    }
    return result;
   }finally{open=false;}
  },
  counts(){
   const kinds=Object.create(null);
   for(const {ref} of installed.snapshot.records)kinds[ref.kind]=(kinds[ref.kind]??0)+1;
   return {objects:installed.objects.size,records:{...kinds}};
  }
 });
}
