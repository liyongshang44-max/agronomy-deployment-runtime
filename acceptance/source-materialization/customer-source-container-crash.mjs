// Isolated durability qualification. Never imported by the ADR pilot host.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDurableCustomerSourceStateV1 as openState } from '../../deploy/adr-pilot-host/customer-source-durable-state.mjs';
import { listenCustomerOriginalToBasisFixture as listen, qualificationFixtureFields as fields } from './customer-original-to-basis.fixture.mjs';

const self=fileURLToPath(import.meta.url);
const root=fileURLToPath(new URL('../../',import.meta.url));
const marker=(step, result={})=>writeSync(1,JSON.stringify({step,...result})+'\n');
const die=()=>{process.kill(process.pid,'SIGKILL');throw Error('SIGKILL_DID_NOT_TERMINATE');};
const nativePath='acceptance/source-materialization/customer-source-container-crash.mjs';

async function worker(step,dir){
 const statePath=join(dir,'authority.json');
 assert.equal(statSync(dir).mode & 0o777,0o700);
 assert.equal(process.platform,'linux');
 assert.match(process.version,/^v24\./);
 let admin=true;
 const fixture=await listen({
  openState:(bootstrapLedger,beforePublish)=>openState({
   statePath, ...(step==='initialize'?{bootstrapLedger}:{}),
   beforePublish:()=>{
    beforePublish();
    if(step==='abort-before-publish'){
     assert.ok(readdirSync(dir).some(name=>/^\.customer-source-.*\.tmp$/.test(name)));
     marker(step,{staged:true});
     die();
    }
   }
  }),
  hasCurrentAdmin:()=>admin
 });
 try{
  if(step==='initialize'){
   await fixture.assertPreflight();
   assert.equal(fixture.counts().objects,0);
   marker(step,{objects:0,node:process.version});
  }else if(step==='abort-before-publish'){
   await fixture.uploadThroughNativeLoopback();
   throw Error('ABORT_WORKER_DID_NOT_CRASH');
  }else if(step==='reconcile-abort'){
   assert.ok(readdirSync(dir).some(name=>/^\.customer-source-.*\.tmp$/.test(name)));
   await fixture.assertPreflight();
   assert.equal(fixture.counts().objects,0);
   assert.equal(fixture.counts().records.SourceArtifact,undefined);
   marker(step,{objects:0});
  }else if(step==='abort-after-publish'){
   const {status,body:receipt}=await fixture.uploadThroughNativeLoopback();
   assert.equal(status,201);
   assert.equal(receipt.scientificUse,'NOT_GRANTED_BY_INTAKE');
   await fixture.admitAndQualify(receipt);
   const projections=await Promise.all(fields.map(f=>fixture.confirmActivation(f)));
   assert.equal(projections.length,2);
   assert.deepEqual(projections[0].common.originalRef,projections[1].common.originalRef);
   assert.notEqual(projections[0].field_grant_ref,projections[1].field_grant_ref);
   marker(step,{receipt,qualified:projections[0].common.qualifiedKnowledgeRef});
   die();
  }else if(step==='reconcile-publish'){
   const {status,body:receipt}=await fixture.read();
   assert.equal(status,200);
   assert.equal(fixture.counts().objects,1);
   assert.equal(fixture.counts().records.SourceArtifact,1);
   assert.equal(fixture.counts().records.QualifiedKnowledge,1);
   admin=false;
   assert.equal((await fixture.read()).status,403);
   assert.equal(fixture.counts().objects,1);
   admin=true;
   // Close the only host before inspecting the native checkpoint.
   await fixture.close();
   const state=openState({statePath});
   try{
    const qualified=state.withTransaction({write:false,run:({ledger,artifactStore})=>{
     assert.deepEqual(ledger.resolve(receipt.originalRef).ref,receipt.originalRef);
     assert.throws(()=>artifactStore.getForScope({organizationId:'org-a',tenantId:'tenant-b'},receipt.originalHash),
      /SCOPED_EXACT_BYTES_UNAVAILABLE/);
     const actual=ledger.exportSnapshot().records.filter(x=>x.ref.kind==='QualifiedKnowledge');
     assert.equal(actual.length,1);
     return actual[0].ref;
    }});
    marker(step,{receipt,qualified});
   }finally{state.close();}
  }else throw Error('QUALIFICATION_STEP_UNKNOWN');
 }finally{await fixture.close();}
}

const steps=['initialize','abort-before-publish','reconcile-abort','abort-after-publish','reconcile-publish'];
const shell=(exe,args,input)=>spawnSync(exe,args,{input,timeout:120_000,encoding:'utf8',maxBuffer:512*1024});
function expect(result,step,isContainer){
 const crashing=step.startsWith('abort-');
 if(result.error)throw result.error;
 if(crashing){
  if(isContainer)assert.equal(result.status,137,result.stderr);
  else assert.equal(result.signal,'SIGKILL',result.stderr);
 }else assert.equal(result.status,0,result.stderr);
 const receipt=JSON.parse(result.stdout);
 assert.equal(receipt.step,step);
 marker(step,{exited:result.status,signal:result.signal,...(receipt.node?{node:receipt.node}:{})});
 return receipt;
}
function qualify(run,mode){
 const results=new Map(steps.map(step=>[step,expect(run(step),step,mode==='LINUX_CONTAINER')]));
 assert.equal(results.get('abort-before-publish').staged,true);
 assert.deepEqual(results.get('abort-after-publish').receipt,results.get('reconcile-publish').receipt);
 assert.deepEqual(results.get('abort-after-publish').qualified,results.get('reconcile-publish').qualified);
 marker('PASS_ADR_CUSTOMER_ORIGINAL_SIGKILL_RECOVERY_TEST_ONLY',{
  mode, prePublishInvisible:true, exactOriginalReplayed:true, exactReviewReplayed:true,
  postRevocationReadDenied:true, sameTenantOnly:true, productionAuthority:false
 });
}
function checked(result){
 if(result.error)throw result.error;
 assert.equal(result.status,0,result.stderr);
 return result.stdout.trim();
}
function locally(){
 const dir=mkdtempSync(join(tmpdir(),'adr-crash-qualification-'));
 try{qualify(step=>shell(process.execPath,[self,'--worker',step,dir]),'LINUX_HOST_PROCESS_ONLY');}
 finally{rmSync(dir,{recursive:true,force:true});}
}
function docker(image){
 assert.match(image,/^(?:(?:docker\.io\/)?library\/)?node@sha256:[0-9a-f]{64}$/,'Use a locally present immutable Node 24 official image digest.');
 assert.equal(process.env.DOCKER_HOST,undefined,'Remote daemon override forbidden');
 assert.equal(process.env.DOCKER_CONTEXT,undefined,'Use the inspected current local context');
 const d=(...args)=>shell('docker',args);
 const git=(...args)=>shell('git',['-C',root,...args]);
 const exactHead=checked(git('rev-parse','HEAD'));
 const working=checked(git('status','--porcelain','--untracked-files=no'));
 assert.equal(working,'','Use the exact clean qualification commit');
 checked(git('ls-files','--error-unmatch',nativePath));
 const context=checked(d('context','show'));
 const endpoint=checked(d('context','inspect',context,'--format','{{.Endpoints.docker.Host}}'));
 assert.match(endpoint,/^(?:unix:\/\/\/|npipe:\/\/\/\/\.\/pipe\/)/,'A local unix socket or Windows named pipe is required');
 assert.equal(checked(d('info','--format','{{.OSType}}')),'linux','Use Linux containers');
 const imageId=checked(d('image','inspect',image,'--format','{{.Id}}'));
 const platform=checked(d('image','inspect',image,'--format','{{.Os}}'));
 assert.equal(platform,'linux');
 // Dedicated random evidence volume, never the ADR pilot volume or a host bind.
 const id='adr-crash-test-only-'+randomUUID();
 const volume=id+'-state';
 const temp=mkdtempSync(join(tmpdir(),'adr-container-proof-'));
 let volumeCreated=false;
 try{
  const sourceArchive=join(temp,'source.tar');
  checked(git('archive','--format=tar','--output='+sourceArchive,exactHead));
  assert.ok(statSync(sourceArchive).size<=64*1024*1024,'Source archive exceeds the isolated handoff limit');
  const archive=readFileSync(sourceArchive);
  assert.notEqual(d('volume','inspect',volume).status,0);
  assert.equal(checked(d('volume','create','--label','adr.scope=customer-recovery-test-only',volume)),volume);
  volumeCreated=true;
  const call=(user,entry,args,input)=>shell('docker',['run','--rm','--name',id,
   '--init','--pull=never','--network=none','--read-only',
   '--pids-limit','64','--memory','256m','--security-opt','no-new-privileges=true',
   '--cap-drop','ALL',...(user==='0:0'?['--cap-add','CHOWN']:[]),'--user',user,
   '--mount','type=volume,source='+volume+',target=/state,volume-nocopy',
   ...(input?['--interactive']:[]),'--workdir',user==='0:0'?'/':'/state/test-code',
   '--entrypoint',entry,image,...args],input);
  // Feed only the clean tracked archive over stdin. No Windows mounts, checkout
  // directory, Docker socket, environment, or original customer assets enter.
  checked(call('0:0','/bin/sh',['-ec',
   'umask 022; mkdir /state/test-code; tar --no-same-owner --no-same-permissions -xf - -C /state/test-code; mkdir -m 700 /state/private; chown 1000:1000 /state/private'
  ],archive));
  marker('LINUX_CONTAINER_PREFLIGHT',{context,platform,imageId,image,exactHead});
  qualify(step=>call('1000:1000','node',[nativePath,'--worker',step,'/state/private']),'LINUX_CONTAINER');
 }finally{
  // Name was reserved randomly for this harness; inspect before cleanup.
  try{
   if(volumeCreated){
    if(d('container','inspect',id).status===0)checked(d('container','rm','--force',id));
    checked(d('volume','rm',volume));
   }
  }finally{rmSync(temp,{recursive:true,force:true});}
 }
}

const [, , mode, arg, dir]=process.argv;
if(mode==='--worker'&&arg&&dir)await worker(arg,dir);
else if(mode==='--native-process-only'&&!arg)locally();
else if(mode==='--linux-container'&&arg&&!dir)docker(arg);
else throw Error('Use --native-process-only or --linux-container node@sha256:<digest>');
