// Isolated review ledger, not formal K01 admission or any K03/K04 approval.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {replayAuthorityRecoverySnapshot} from '../../packages/recovery-operations/src/index.mjs';
import {ExactArtifactStore,SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {ScientificCompiler,createDeterministicCompilerDefinition,SOURCE_CONTEXT_FAMILIES} from '../../packages/scientific-compiler/src/index.mjs';
const [input,out,prior]=process.argv.slice(2);assert.ok(input&&out&&prior);
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const manifest=read(new URL('./review-input.json',import.meta.url));
const proposals=read(new URL('../../docs/design_partner/geox-e2e01-wp2/t11-crop-candidates.json',import.meta.url));
const receipt=read(join(input,'receipts.json'));
const frozen={'CORN-LAIDIG-2025-01':'8f1aeb98bef683e9bec8ecf5a150559e4680cbd82194a4124cf7ed693b688020','SOY-SCHOVING-2020-01':'87b3cb21420f4d91678e9c4e512c36a864c8356e4ca35ebd45e6c309d58cb964'};
assert.equal(manifest.length,20);assert.equal(new Set(manifest.map(x=>x.id)).size,20);
assert.equal(receipt.status,'PASS_SOURCE_ACQUISITION_ONLY');assert.equal(receipt.formal_authority_ready,false);
function findFile(dir,name){
 const matches=[];
 for(const e of readdirSync(dir,{withFileTypes:true})){const path=join(dir,e.name);if(e.isDirectory())matches.push(...findFile(path,name));else if(e.isFile()&&e.name===name)matches.push(path);}
 return matches;
}
function priorFile(name){const files=findFile(prior,name);assert.equal(files.length,1,name);return read(files[0]);}
const priorSnapshot=priorFile('native-candidate-ledger.json'),priorIndex=priorFile('central-review-index.json');
assert.equal(priorIndex.nativeCount,16);assert.equal(priorIndex.holdCount,4);assert.equal(priorIndex.formalAuthority,false);
assert.equal(priorIndex.qualification,false);assert.equal(priorIndex.release,false);
assert.equal(priorIndex.review.length,20);
const {ledger,report:recovery}=replayAuthorityRecoverySnapshot(priorSnapshot);
const store=new ExactArtifactStore(),registry=new SourceRegistry({ledger,artifactStore:store}),compiler=new ScientificCompiler({ledger,sourceRegistry:registry});
for(const r of receipt.results){
 assert.equal(r.raw_sha256,frozen[r.candidate_id]);assert.equal(store.put(readFileSync(join(input,r.file))).contentHash,'sha256:'+r.raw_sha256);
}
const timestamp=new Date().toISOString(),audit=id=>({eventId:'t11-review:'+id,occurredAt:timestamp,actor:{type:'SERVICE_ACCOUNT',id:'isolated-t11-candidate-compiler'},details:{scope:'ISOLATED_REVIEW_ONLY',formalAuthority:false}});
const compiled=new Map(),supplemental=new Map(),alt=new Map();
const supplement=read(new URL('./supplemental-input.json',import.meta.url));
const originalIds=new Set(['C01','C10','S02','S03']);
const supplementalIds=new Set(['C09','S01','S04','S05','S09']);
for(const r of priorIndex.review.filter(x=>x.nativeRefs)){
 assert.ok(r.formalAuthority===false&&r.reviewer===null&&r.disposition===null);
 for(const ref of Object.values(r.nativeRefs))ledger.resolve(ref);
 (originalIds.has(r.id)?compiled:supplementalIds.has(r.id)?supplemental:alt).set(r.id,r.nativeRefs);
}
assert.equal(compiled.size,4);assert.equal(supplemental.size,5);assert.equal(alt.size,7);
// Alternative sources are explicitly separate partial claims; never rewrite the old source or claim.
const alternatives=read(new URL('./remaining-input.json',import.meta.url));
const observed=read(join(input,'remaining','remaining-receipts.json'));
assert.equal(alternatives.length,11);assert.equal(new Set(alternatives.map(x=>x.id)).size,11);
assert.equal(observed.length,11);
for(const row of alternatives){
 const r=observed.find(x=>x.id===row.id);
 assert.ok(r&&manifest.some(m=>m.id===row.id&&m.crop===row.crop)&&!compiled.has(row.id)&&!supplemental.has(row.id));
 if(r.status!=='SOURCE_AND_LOCATOR_OBSERVED')continue;
 assert.equal(r.pmcid,row.pmcid);assert.equal(r.file,row.pmcid+'.xml');assert.equal(r.license,'CC-BY-4.0');
 assert.ok(r.coordinates.length===1&&r.formalAuthority===false);
 const bytes=readFileSync(join(input,'remaining',r.file));assert.equal(bytes.length,r.byte_length);assert.equal(sourceContentHash(bytes),'sha256:'+r.raw_sha256);
 if(alt.has(row.id)){
  assert.equal(store.put(bytes).contentHash,'sha256:'+r.raw_sha256);
  assert.deepEqual(registry.readArtifactBytes(alt.get(row.id).sourceArtifactRef),bytes);
  continue;
 }
 const id=row.id.toLowerCase()+'.'+r.raw_sha256.slice(0,24);
 const original=registry.registerSource({logicalId:'review.t11.alternative.source.'+id,version:'1',sourceType:'PUBLICATION',title:r.title,ownership:{organizationId:'isolated-t11-review-workspace'},bibliographic:{doi:r.doi,citation:r.title+' DOI '+r.doi},rights:{license:'CC-BY-4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',attribution:r.title+' DOI '+r.doi+'; candidate paraphrase; data/model rights not inferred'},audit:audit('alt-source:'+id)});
 const artifact=registry.materializeArtifact({logicalId:'review.t11.alternative.artifact.'+id,version:'1',sourceRef:original.ref,bytes,mediaType:'application/xml',materializationIdentity:'sha256:'+r.raw_sha256,acquisition:{method:'PUBLIC_JATS_XML',acquiredAt:timestamp,locator:r.source_url,metadata:{pmcid:r.pmcid,licenseEvidence:r.license_evidence}},audit:audit('alt-artifact:'+id)});
 const def=createDeterministicCompilerDefinition({ledger,logicalId:'review.t11.alternative.compiler.'+id,version:'1',compilerId:'geox.t11.alternative-source-review',implementationVersion:'1',configuration:{mode:'CANDIDATE_ONLY',candidateId:row.id},audit:audit('alt-compiler:'+id)});
 const loc={kind:'DOCUMENT_COORDINATE',scheme:'JATS_PARAGRAPH_HASH_V1',coordinates:{anchor:row.anchor,matches:r.coordinates}};
 const context=Object.fromEntries(SOURCE_CONTEXT_FAMILIES.map(f=>[f,{status:'NOT_REPORTED',dimensions:[]}]));
 context.BIOLOGICAL={status:'REPORTED',dimensions:[{semanticHint:'crop.identity',valueCandidate:row.crop==='MAIZE'?'maize':'soybean',supportClass:'EXPLICIT_SOURCE',sourceLocator:{kind:'WHOLE_ARTIFACT'}}]};
 const b=compiler.materializeCompilationProposal({compilationLogicalId:'review.t11.alternative.compilation.'+id,version:'1',sourceArtifactRef:artifact.ref,compilerDefinitionRef:def.ref,proposal:{claims:[{key:row.id,claimType:'EVALUATION_CLAIM',assertion:row.claim,structured:{proposedUse:row.proposedUse,reviewScope:row.reviewScope,studyDomain:row.domain,remainingGap:row.remaining,qualification:'NOT_ESTABLISHED',targetTransfer:'NOT_ESTABLISHED'},sourceLocator:loc,sourceContext:context}],runMetadata:{scope:'ISOLATED_REVIEW_ONLY',alternativeSource:true}},audit:audit('alt-compile:'+id)});
 alt.set(row.id,{sourceRef:original.ref,sourceArtifactRef:artifact.ref,compilationResultRef:b.result.ref,claimCandidateRef:b.claimCandidates[0].ref,sourceContextCandidateRef:b.sourceContextCandidates[0].ref});
}

const review=manifest.map(row=>({...row,status:compiled.has(row.id)?'NATIVE_CANDIDATE_REVIEW_PENDING':(supplemental.has(row.id)||alt.has(row.id))?'PARTIAL_NATIVE_CANDIDATE_REVIEW_PENDING':'HOLD_EXACT_SOURCE_OR_LOCATOR',nativeRefs:compiled.get(row.id)??supplemental.get(row.id)??alt.get(row.id)??null,supplementalEvidence:supplemental.has(row.id)?supplement.find(x=>x.id===row.id):null,alternativeEvidence:alternatives.find(x=>x.id===row.id)??null,alternativeReceipt:observed.find(x=>x.id===row.id)??null,reviewer:null,disposition:null,formalAuthority:false}));
assert.equal(compiled.size,4);assert.equal(review.filter(x=>x.status.startsWith('HOLD')).length,16-supplemental.size-alt.size);
const snapshot=ledger.exportSnapshot();
for(const r of priorSnapshot.records)assert.deepEqual(ledger.resolve(r.ref),r);
const auditSet=new Set(snapshot.audit.map(x=>JSON.stringify(x)));
assert.ok(priorSnapshot.audit.every(x=>auditSet.has(JSON.stringify(x))));
const lineageSet=new Set(snapshot.lineage.map(x=>JSON.stringify(x)));
assert.ok(priorSnapshot.lineage.every(x=>lineageSet.has(JSON.stringify(x))));
for(const r of priorIndex.review.filter(x=>x.nativeRefs))assert.deepEqual(review.find(x=>x.id===r.id).nativeRefs,r.nativeRefs);
for(const r of review.filter(x=>x.nativeRefs))registry.readArtifactBytes(r.nativeRefs.sourceArtifactRef);
console.log(JSON.stringify({status:'PASS_T11_EXACT_PREDECESSOR_REPLAY',preservedCandidates:16,preservedRecords:priorSnapshot.records.length,preservedAudit:priorSnapshot.audit.length,priorSemanticStateHash:recovery.semanticStateHash,priorArtifact:15348601719}));
assert.ok(snapshot.records.every(x=>['Source','SourceArtifact','ScientificCompilerDefinition','ScientificCompilationResult','ClaimCandidate','SourceContextCandidate'].includes(x.ref.kind)));
mkdirSync(out,{recursive:true});
writeFileSync(join(out,'native-candidate-ledger.json'),JSON.stringify(snapshot,null,2));
writeFileSync(join(out,'central-review-index.json'),JSON.stringify({status:'T11_PARTIAL_NATIVE_CANDIDATES_REVIEW_PENDING',candidateCount:20,nativeCount:4+supplemental.size+alt.size,partialCount:supplemental.size+alt.size,holdCount:16-supplemental.size-alt.size,formalAuthority:false,qualification:false,release:false,review},null,2));
console.log(JSON.stringify({status:'PASS_T11_ISOLATED_NATIVE_CANDIDATE_COMPILATION',nativeCount:4+supplemental.size+alt.size,partialCount:supplemental.size+alt.size,holdCount:16-supplemental.size-alt.size,refs:review.filter(x=>x.nativeRefs).map(x=>({id:x.id,...x.nativeRefs})),formalAuthority:false,release:false}));
