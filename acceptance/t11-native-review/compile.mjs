// Isolated review ledger, not formal K01 admission or any K03/K04 approval.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {AuthorityLedger} from '../../packages/provenance/src/index.mjs';
import {ExactArtifactStore,SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {ScientificCompiler,createDeterministicCompilerDefinition,SOURCE_CONTEXT_FAMILIES} from '../../packages/scientific-compiler/src/index.mjs';
const [input,out]=process.argv.slice(2);assert.ok(input&&out);
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const manifest=read(new URL('./review-input.json',import.meta.url));
const proposals=read(new URL('../../docs/design_partner/geox-e2e01-wp2/t11-crop-candidates.json',import.meta.url));
const receipt=read(join(input,'receipts.json'));
const frozen={'CORN-LAIDIG-2025-01':'8f1aeb98bef683e9bec8ecf5a150559e4680cbd82194a4124cf7ed693b688020','SOY-SCHOVING-2020-01':'87b3cb21420f4d91678e9c4e512c36a864c8356e4ca35ebd45e6c309d58cb964'};
assert.equal(manifest.length,20);assert.equal(new Set(manifest.map(x=>x.id)).size,20);
assert.equal(receipt.status,'PASS_SOURCE_ACQUISITION_ONLY');assert.equal(receipt.formal_authority_ready,false);
const ledger=new AuthorityLedger(),registry=new SourceRegistry({ledger,artifactStore:new ExactArtifactStore()}),compiler=new ScientificCompiler({ledger,sourceRegistry:registry});
const timestamp=new Date().toISOString(),audit=id=>({eventId:'t11-review:'+id,occurredAt:timestamp,actor:{type:'SERVICE_ACCOUNT',id:'isolated-t11-candidate-compiler'},details:{scope:'ISOLATED_REVIEW_ONLY',formalAuthority:false}});
const compiled=new Map(),supplemental=new Map();
const supplement=read(new URL('./supplemental-input.json',import.meta.url));
const located=read(join(input,'supplemental-locations.json'));
for(const source of proposals.candidates){
 const r=receipt.results.find(x=>x.candidate_id===source.id);
 assert.ok(r&&r.status==='SOURCE_BYTES_OBSERVED_NOT_ADMITTED'&&r.raw_sha256===frozen[source.id]&&r.file===source.pmcid+'.xml'&&r.doi===source.doi);
 const bytes=readFileSync(join(input,r.file));assert.equal(bytes.length,r.byte_length);assert.equal(sourceContentHash(bytes),'sha256:'+frozen[source.id]);
 const id=source.id.toLowerCase();
 const original=registry.registerSource({logicalId:'review.t11.source.'+id,version:'1',sourceType:'PUBLICATION',title:source.title,ownership:{organizationId:'isolated-t11-review-workspace'},bibliographic:{doi:source.doi,citation:source.title+' DOI '+source.doi},rights:{license:'CC-BY-4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',attribution:source.title+' DOI '+source.doi+'; candidate paraphrase; underlying data/model rights not inferred'},audit:audit('source:'+id)});
 const artifact=registry.materializeArtifact({logicalId:'review.t11.artifact.'+id,version:'1',sourceRef:original.ref,bytes,mediaType:r.media_type,materializationIdentity:'sha256:'+frozen[source.id],acquisition:{method:'RETAINED_CI_ARTIFACT_IMPORT',acquiredAt:timestamp,locator:r.source_url,metadata:{originalRun:46221660833,originalArtifact:15294052130,originalObservation:r.status}},audit:audit('artifact:'+id)});
 const def=createDeterministicCompilerDefinition({ledger,logicalId:'review.t11.compiler.'+id,version:'1',compilerId:'geox.t11.retained-source-review',implementationVersion:'1',configuration:{mode:'CANDIDATE_ONLY',originalSourceId:source.id},audit:audit('compiler:'+id)});
 const rows=manifest.filter(x=>x.sourceCandidate===source.id);
 const claims=rows.map(row=>{
  const claim=source.claims[row.index],loc=r.locations.find(x=>x.anchor===claim.anchor&&x.candidate_locator===claim.locator);
  assert.ok(loc&&loc.matches.length);
  const locator={kind:'DOCUMENT_COORDINATE',scheme:'JATS_PARAGRAPH_HASH_V1',coordinates:{section:claim.locator,anchor:claim.anchor,matchedParagraphs:loc.matches}};
  const context=Object.fromEntries(SOURCE_CONTEXT_FAMILIES.map(f=>[f,{status:'NOT_REPORTED',dimensions:[]}]));
  context.BIOLOGICAL={status:'REPORTED',dimensions:[{semanticHint:'crop.identity',valueCandidate:row.crop==='MAIZE'?'maize':'soybean',supportClass:'EXPLICIT_SOURCE',sourceLocator:{kind:'WHOLE_ARTIFACT'}}]};
  return {key:row.id,claimType:'EVALUATION_CLAIM',assertion:claim.finding,structured:{originalCandidateId:source.id,originalClaimIndex:row.index,proposedUse:row.proposedUse,requiredTargetContext:source.context_required,limitations:source.limitations,reviewGaps:row.gaps,qualification:'NOT_ESTABLISHED',targetTransfer:'NOT_ESTABLISHED'},sourceLocator:locator,sourceContext:context};
 });
 const bundle=compiler.materializeCompilationProposal({compilationLogicalId:'review.t11.compilation.'+id,version:'1',sourceArtifactRef:artifact.ref,compilerDefinitionRef:def.ref,proposal:{claims,runMetadata:{scope:'ISOLATED_REVIEW_ONLY',originalSourceId:source.id}},audit:audit('compile:'+id)});
 for(let i=0;i<rows.length;i++)compiled.set(rows[i].id,{sourceRef:original.ref,sourceArtifactRef:artifact.ref,compilationResultRef:bundle.result.ref,claimCandidateRef:bundle.claimCandidates[i].ref,sourceContextCandidateRef:bundle.sourceContextCandidates[i].ref});
 const additional=supplement.filter(x=>x.sourceCandidate===source.id&&located.some(l=>l.id===x.id&&l.status==='LOCATED'));
 if(additional.length){
  const supplementalClaims=additional.map(row=>{
   const l=located.find(x=>x.id===row.id);assert.equal(l.source_sha256,frozen[source.id]);assert.equal(l.coordinates.length,row.anchors.length);
   const context=Object.fromEntries(SOURCE_CONTEXT_FAMILIES.map(f=>[f,{status:'NOT_REPORTED',dimensions:[]}]));
   context.BIOLOGICAL={status:'REPORTED',dimensions:[{semanticHint:'crop.identity',valueCandidate:source.crop==='MAIZE'?'maize':'soybean',supportClass:'EXPLICIT_SOURCE',sourceLocator:{kind:'WHOLE_ARTIFACT'}}]};
   return {key:row.id,claimType:'EVALUATION_CLAIM',assertion:row.claim,structured:{originalCandidateId:source.id,proposedUse:'CROP_ESTABLISHMENT_APPLICABILITY',reviewScope:'PARTIAL_EVIDENCE_ONLY',remainingGap:row.remaining,qualification:'NOT_ESTABLISHED',targetTransfer:'NOT_ESTABLISHED'},sourceLocator:{kind:'DOCUMENT_COORDINATE',scheme:'JATS_PARAGRAPH_HASH_V1',coordinates:{matches:l.coordinates}},sourceContext:context};
  });
  const b=compiler.materializeCompilationProposal({compilationLogicalId:'review.t11.supplemental-compilation.'+id,version:'1',sourceArtifactRef:artifact.ref,compilerDefinitionRef:def.ref,proposal:{claims:supplementalClaims,runMetadata:{scope:'ISOLATED_REVIEW_ONLY',originalSourceId:source.id,supplemental:true}},audit:audit('supplemental-compile:'+id)});
  for(let i=0;i<additional.length;i++)supplemental.set(additional[i].id,{sourceRef:original.ref,sourceArtifactRef:artifact.ref,compilationResultRef:b.result.ref,claimCandidateRef:b.claimCandidates[i].ref,sourceContextCandidateRef:b.sourceContextCandidates[i].ref});
 }
}
const review=manifest.map(row=>({...row,status:compiled.has(row.id)?'NATIVE_CANDIDATE_REVIEW_PENDING':supplemental.has(row.id)?'PARTIAL_NATIVE_CANDIDATE_REVIEW_PENDING':'HOLD_EXACT_SOURCE_OR_LOCATOR',nativeRefs:compiled.get(row.id)??supplemental.get(row.id)??null,supplementalEvidence:supplemental.has(row.id)?supplement.find(x=>x.id===row.id):null,reviewer:null,disposition:null,formalAuthority:false}));
assert.equal(compiled.size,4);assert.equal(review.filter(x=>x.status.startsWith('HOLD')).length,16-supplemental.size);
const snapshot=ledger.exportSnapshot();
assert.ok(snapshot.records.every(x=>['Source','SourceArtifact','ScientificCompilerDefinition','ScientificCompilationResult','ClaimCandidate','SourceContextCandidate'].includes(x.ref.kind)));
mkdirSync(out,{recursive:true});
writeFileSync(join(out,'native-candidate-ledger.json'),JSON.stringify(snapshot,null,2));
writeFileSync(join(out,'central-review-index.json'),JSON.stringify({status:'T11_PARTIAL_NATIVE_CANDIDATES_REVIEW_PENDING',candidateCount:20,nativeCount:4+supplemental.size,partialCount:supplemental.size,holdCount:16-supplemental.size,formalAuthority:false,qualification:false,release:false,review},null,2));
console.log(JSON.stringify({status:'PASS_T11_ISOLATED_NATIVE_CANDIDATE_COMPILATION',nativeCount:4+supplemental.size,partialCount:supplemental.size,holdCount:16-supplemental.size,refs:review.filter(x=>x.nativeRefs).map(x=>({id:x.id,...x.nativeRefs})),formalAuthority:false,release:false}));
