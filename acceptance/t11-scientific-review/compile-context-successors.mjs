import assert from 'node:assert/strict';
import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {replayAuthorityRecoverySnapshot} from '../../packages/recovery-operations/src/index.mjs';
import {ExactArtifactStore,SourceRegistry} from '../../packages/source-registry/src/index.mjs';
import {ScientificCompiler,createDeterministicCompilerDefinition,SOURCE_CONTEXT_FAMILIES} from '../../packages/scientific-compiler/src/index.mjs';
const [root,located,out]=process.argv.slice(2);assert.ok(root&&located&&out);
function find(dir,name){return readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?find(join(dir,x.name),name):x.name===name?[join(dir,x.name)]:[])}
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const paths=find(root,'native-candidate-ledger.json');assert.equal(paths.length,1);
const prior=read(paths[0]),spec=read(located),{ledger}=replayAuthorityRecoverySnapshot(prior);
const store=new ExactArtifactStore(),registry=new SourceRegistry({ledger,artifactStore:store}),compiler=new ScientificCompiler({ledger,sourceRegistry:registry});
const at=new Date().toISOString(),audit=id=>({eventId:'t11-context-review:'+id,occurredAt:at,actor:{type:'SERVICE_ACCOUNT',id:'isolated-t11-context-review-compiler'},details:{formalAuthority:false,scope:'REVIEW_ONLY'}});
const results=[];
for(const row of spec.rows){
 if(!row.predecessorRefs){results.push(row);continue}
 const r=row.predecessorRefs;
 for(const ref of Object.values(r))ledger.resolve(ref);
 const bytes=readFileSync(join(root,row.artifact_file));assert.equal(store.put(bytes).contentHash,row.sourceArtifactContentHash);
 assert.deepEqual(registry.readArtifactBytes(r.sourceArtifactRef),bytes);
 const priorClaim=ledger.resolve(r.claimCandidateRef).semanticPayload;
 const priorContext=ledger.resolve(r.sourceContextCandidateRef).semanticPayload;
 const sourceContext=structuredClone(priorContext.contextFamilies);
 assert.deepEqual(Object.keys(sourceContext).sort(),[...SOURCE_CONTEXT_FAMILIES].sort());
 for(const d of row.dimensions){
  assert.ok(SOURCE_CONTEXT_FAMILIES.includes(d.family));
  const family=sourceContext[d.family];family.status='REPORTED';
  family.dimensions.push({semanticHint:d.semanticHint,valueCandidate:d.valueCandidate,...(d.unitCandidate?{unitCandidate:d.unitCandidate}:{}),supportClass:'EXPLICIT_SOURCE',sourceLocator:d.sourceLocator});
 }
 const id=row.id.toLowerCase(),def=createDeterministicCompilerDefinition({ledger,logicalId:'review.t11.context-correction.compiler.'+id,version:'1',compilerId:'geox.t11.source-context-correction',implementationVersion:'1',configuration:{predecessor:r.claimCandidateRef,reviewOnly:true},audit:audit('compiler:'+id)});
 const evidence=[...new Map(row.dimensions.map(d=>[d.paragraph_sha256,d.sourceLocator.coordinates])).values()];
 const b=compiler.materializeCompilationProposal({compilationLogicalId:'review.t11.context-correction.compilation.'+id,version:'1',sourceArtifactRef:r.sourceArtifactRef,compilerDefinitionRef:def.ref,proposal:{claims:[{key:row.id,claimType:priorClaim.claimType,assertion:row.proposedAssertion,structured:{predecessorRefs:r,reviewFinding:row.finding,reviewReason:row.reason,proposedBoundedUse:row.proposedBoundedUse,prohibitedExtrapolation:row.prohibitedExtrapolation,remaining:row.remaining,qualification:'NOT_ESTABLISHED',targetTransfer:'NOT_ESTABLISHED',unextractedContextNotProofOfAbsence:true},sourceLocator:{kind:'DOCUMENT_COORDINATE',scheme:'JATS_PARAGRAPH_HASH_V1',coordinates:{reviewSelectedParagraphs:evidence,predecessorLocator:priorClaim.sourceLocator}},sourceContext}],runMetadata:{scope:'ISOLATED_REVIEW_ONLY',predecessor:r.compilationResultRef}},audit:audit('compile:'+id)});
 assert.equal(b.claimCandidates.length,1);assert.equal(b.sourceContextCandidates.length,1);
 const successorRefs={compilationResultRef:b.result.ref,claimCandidateRef:b.claimCandidates[0].ref,sourceContextCandidateRef:b.sourceContextCandidates[0].ref,sourceArtifactRef:r.sourceArtifactRef,sourceRef:r.sourceRef};
 assert.notDeepEqual(successorRefs.claimCandidateRef,r.claimCandidateRef);assert.notDeepEqual(successorRefs.sourceContextCandidateRef,r.sourceContextCandidateRef);
 results.push({...row,successorRefs,status:'CORRECTED_K02_CANDIDATE_REVIEW_PENDING'});
}
const snap=ledger.exportSnapshot();
for(const r of prior.records)assert.deepEqual(ledger.resolve(r.ref),r);
const audits=new Set(snap.audit.map(x=>JSON.stringify(x)));assert.ok(prior.audit.every(x=>audits.has(JSON.stringify(x))));
const edges=new Set(snap.lineage.map(x=>JSON.stringify(x)));assert.ok(prior.lineage.every(x=>edges.has(JSON.stringify(x))));
assert.equal(results.filter(x=>x.successorRefs).length,18);assert.equal(results.filter(x=>!x.successorRefs).length,2);
assert.ok(snap.records.every(x=>['Source','SourceArtifact','ScientificCompilerDefinition','ScientificCompilationResult','ClaimCandidate','SourceContextCandidate'].includes(x.ref.kind)));
mkdirSync(out,{recursive:true});
writeFileSync(join(out,'scientific-review-findings.json'),JSON.stringify({...spec,rows:results},null,2));
writeFileSync(join(out,'native-context-successor-ledger.json'),JSON.stringify(snap,null,2));
console.log(JSON.stringify({status:'PASS_T11_REVIEW_CONTEXT_SUCCESSOR_CANDIDATES',preservedRecords:prior.records.length,preservedAudit:prior.audit.length,successors:18,sourceHolds:2,formalScience:0,refs:results.filter(x=>x.successorRefs).map(x=>({id:x.id,...x.successorRefs}))}));
