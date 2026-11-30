// Review preparation only. Do not create a reviewer/approver identity or any K03/K04 authority.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {replayAuthorityRecoverySnapshot} from '../../packages/recovery-operations/src/index.mjs';
import {ExactArtifactStore,SourceRegistry} from '../../packages/source-registry/src/index.mjs';
import {ScientificCompiler,createDeterministicCompilerDefinition,SOURCE_CONTEXT_FAMILIES} from '../../packages/scientific-compiler/src/index.mjs';
import {normalizeSourceFaithfulDimension} from '../../packages/contracts/src/context-semantic.mjs';
import {buildApplicabilityAssessment} from '../../packages/applicability/src/engine.mjs';
import {makeAuthorityRef} from '../../packages/contracts/src/authority.mjs';
import {sourceReviewResourceId} from '../../packages/knowledge-registry/src/source-faithful.mjs';
const [frozen,successor,lexemes,out]=process.argv.slice(2);assert.ok(frozen&&successor&&lexemes&&out);
const read=p=>JSON.parse(readFileSync(p,'utf8'));
function find(dir,name){return readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?find(join(dir,x.name),name):x.name===name?[join(dir,x.name)]:[])}
function unique(dir,name){const hits=find(dir,name);assert.equal(hits.length,1,name);return hits[0]}
const prior=read(unique(successor,'native-context-successor-ledger.json')),findings=read(unique(successor,'scientific-review-findings.json'));
assert.equal(prior.records.length,154);assert.equal(prior.audit.length,154);
const corrections=read(lexemes),policy=read(new URL('./bounded-qualification-input.json',import.meta.url));
assert.equal(corrections.length,4);assert.equal(policy.proposals.length,18);
const {ledger}=replayAuthorityRecoverySnapshot(prior);
const store=new ExactArtifactStore(),registry=new SourceRegistry({ledger,artifactStore:store}),compiler=new ScientificCompiler({ledger,sourceRegistry:registry});
const at=new Date().toISOString(),audit=id=>({eventId:'t11-semantic-prep:'+id,occurredAt:at,actor:{type:'SERVICE_ACCOUNT',id:'isolated-t11-semantic-preparation'},details:{formalAuthority:false,scope:'CANDIDATE_ONLY'}});
const rows=[],guards=[];let mapped=0,decimalFixes=0,revised=0;
const fref=(kind,id)=>makeAuthorityRef({kind,logicalId:'test-only.t11.proposal-probe.'+id,version:'1',semanticHash:'sha256:'+'0'.repeat(64)});
function probe(id,crop,draft,scientificUseStatus,datums,decisionType=policy.decisionType){
 // Pure A08 engine policy-shape probe, no authority publication, no real evaluation.
 const x=buildApplicabilityAssessment({knowledgeRetrievalResultRef:fref('KnowledgeRetrievalResult',id+'.retrieval'),knowledgeRef:fref('QualifiedKnowledge',id+'.knowledge'),knowledgeOriginContextRefs:[fref('SourceContext',id+'.source')],contextManifestRef:fref('ContextManifest',id+'.manifest'),decisionProblemRef:fref('DecisionProblem',id+'.problem'),decisionProblem:{usePurpose:policy.purpose,decisionType},manifestAuthority:{datums},scientificUseStatus,semanticPreconditions:draft.semanticPreconditions,effectModifiers:draft.effectModifiers,transportConstraints:draft.transportConstraints,limitations:draft.limitations});
 return {transportStatus:x.transportStatus,runtimeUse:x.runtimeUse,requiredCalibrationCodes:x.requiredCalibrationCodes,missing:x.missingContextSemanticIds,unsupported:x.unsupportedConstraintCodes};
}
for(const row of findings.rows){
 if(!row.successorRefs){assert.ok(policy.sourceHolds.includes(row.id));rows.push({id:row.id,status:'HOLD_SOURCE_RIGHTS',formalAuthority:false});continue}
 const old=row.successorRefs;for(const ref of Object.values(old))ledger.resolve(ref);
 const bytes=readFileSync(join(frozen,row.artifact_file));assert.equal(store.put(bytes).contentHash,row.sourceArtifactContentHash);
 assert.deepEqual(registry.readArtifactBytes(old.sourceArtifactRef),bytes);
 const oldClaim=ledger.resolve(old.claimCandidateRef).semanticPayload,oldContext=ledger.resolve(old.sourceContextCandidateRef).semanticPayload;
 const context=structuredClone(oldContext.contextFamilies),fix=corrections.filter(x=>x.id===row.id);
 let refs=old;
 if(fix.length){
  for(const f of fix){
   const found=Object.values(context).flatMap(x=>x.dimensions).filter(x=>x.semanticHint===f.semanticHint);assert.equal(found.length,1);
   const d=found[0];assert.equal(d.valueCandidate,f.oldNumber);assert.equal(d.unitCandidate,f.unit);assert.equal(d.sourceLocator.coordinates.paragraph_sha256,f.paragraph_sha256);
   assert.equal(f.sourceArtifactContentHash,row.sourceArtifactContentHash);
   // K03 rejects floating-point DECIMAL values: revise only the source lexical representation.
   assert.throws(()=>normalizeSourceFaithfulDimension({candidate:d,adjudication:{semanticId:d.semanticHint,valueType:'DECIMAL',unit:d.unitCandidate}}),e=>e.code==='SOURCE_VALUE_TYPE_MISMATCH');
   d.valueCandidate=f.lexicalValue;decimalFixes++;
  }
  const id=row.id.toLowerCase(),def=createDeterministicCompilerDefinition({ledger,logicalId:'review.t11.decimal-lexeme.compiler.'+id,version:'1',compilerId:'geox.t11.exact-decimal-lexeme',implementationVersion:'1',configuration:{predecessor:old.sourceContextCandidateRef,reviewOnly:true},audit:audit('compiler:'+id)});
  const b=compiler.materializeCompilationProposal({compilationLogicalId:'review.t11.decimal-lexeme.compilation.'+id,version:'1',sourceArtifactRef:old.sourceArtifactRef,compilerDefinitionRef:def.ref,proposal:{claims:[{key:row.id,claimType:oldClaim.claimType,assertion:oldClaim.assertion,structured:{...oldClaim.structured,exactLexicalCorrectionPredecessor:old,corrections:fix},sourceLocator:oldClaim.sourceLocator,sourceContext:context}],runMetadata:{scope:'ISOLATED_REVIEW_ONLY',predecessor:old.compilationResultRef}},audit:audit('compile:'+id)});
  refs={...old,compilationResultRef:b.result.ref,claimCandidateRef:b.claimCandidates[0].ref,sourceContextCandidateRef:b.sourceContextCandidates[0].ref};
  assert.equal(b.claimCandidates[0].semanticPayload.assertion,oldClaim.assertion);
  for(const [from,to,kind] of [[refs.claimCandidateRef,old.claimCandidateRef,'claim'],[refs.sourceContextCandidateRef,old.sourceContextCandidateRef,'context']])ledger.addLineage({relation:'derived_from',from,to,details:{scope:'EXACT_DECIMAL_LEXEME_CORRECTION_ONLY'},audit:audit('lineage:'+id+':'+kind)});
  revised++;
 }
 const candidate=ledger.resolve(refs.sourceContextCandidateRef).semanticPayload.contextFamilies;
 assert.deepEqual(Object.keys(candidate).sort(),[...SOURCE_CONTEXT_FAMILIES].sort());
 const mapping={},normalized={};
 for(const family of SOURCE_CONTEXT_FAMILIES){
  const x=candidate[family];const ids=new Set();
  mapping[family]=x.dimensions.map(d=>{
   const corrected=fix.find(f=>f.semanticHint===d.semanticHint);
   const crop=d.semanticHint==='crop.identity';
   assert.ok(crop||d.semanticHint.startsWith(policy.sourceOnlyNamespace));
   const valueType=crop?'CATEGORY':corrected?'DECIMAL':Number.isSafeInteger(d.valueCandidate)?'INTEGER':'STRING';
   assert.ok(valueType!=='STRING'||typeof d.valueCandidate==='string');
   const adj={semanticId:crop?'crop.code':d.semanticHint,valueType,...(d.unitCandidate?{unit:d.unitCandidate}:{})};
   assert.ok(!ids.has(adj.semanticId));ids.add(adj.semanticId);
   mapped++;
   return adj;
  });
  normalized[family]={status:x.status,dimensions:x.dimensions.map((d,i)=>normalizeSourceFaithfulDimension({candidate:d,adjudication:mapping[family][i]}))};
  if(x.status==='NOT_REPORTED')assert.equal(mapping[family].length,0);
 }
 const crop=row.crop==='MAIZE'?'maize':'soybean';
 assert.equal(normalized.BIOLOGICAL.dimensions.find(x=>x.semanticId==='crop.code').value.category,crop);
 const p=policy.proposals.find(x=>x.id===row.id);assert.ok(p);
 const limitations=[{code:'SOURCE_STUDY_DOMAIN_ONLY',description:row.prohibitedExtrapolation},{code:'UNRESOLVED_TARGET_TRANSFER',description:row.remaining},{code:'BOUNDED_SCIENTIFIC_USE_ONLY',description:row.proposedBoundedUse}];
 const draft={qualificationTarget:{use:policy.purpose},disposition:p.recommendedDisposition,semanticPreconditions:[{semanticId:'crop.code',operator:'EQUALS',value:crop}],effectModifiers:[],transportConstraints:[{type:'DECISION_TYPE_IN',decisionTypes:[policy.decisionType]},{type:'CALIBRATION_REQUIRED',code:p.reasonCode}],limitations,reasonCodes:[p.reasonCode],rationale:p.rationale,approverPrincipal:null,authorizationDecisionAuditRef:null,claimRef:null,sourceContextRef:null};
 // Do not copy study conditions into target datums or turn trial levels into operational cutoffs.
 assert.ok(draft.semanticPreconditions.every(x=>x.semanticId==='crop.code'));
 const target=c=>[{semanticPayload:{semanticId:'crop.code',value:{type:'CATEGORY',category:c}}}];
 const hypothetical=p.recommendedDisposition==='QUALIFY_USE'?'QUALIFIED':'PROHIBITED';
 const match=probe(row.id,crop,draft,hypothetical,target(crop));
 const cross=probe(row.id,crop,draft,hypothetical,target(crop==='maize'?'soybean':'maize'));
 const missing=probe(row.id,crop,draft,hypothetical,[]);
 const unqualified=probe(row.id,crop,draft,'UNQUALIFIED',target(crop));
 const wrongPurposeDecision=probe(row.id,crop,draft,hypothetical,target(crop),'IRRIGATION');
 assert.equal(match.transportStatus,'CALIBRATION_REQUIRED');assert.equal(match.runtimeUse,hypothetical==='QUALIFIED'?'CONDITIONAL':'BLOCKED');
 assert.equal(cross.transportStatus,'CONFLICT');assert.equal(cross.runtimeUse,'BLOCKED');
 assert.equal(missing.transportStatus,'UNRESOLVED');assert.equal(missing.runtimeUse,'BLOCKED');
 assert.equal(unqualified.runtimeUse,'BLOCKED');assert.equal(wrongPurposeDecision.runtimeUse,'BLOCKED');
 for(const x of [match,cross,missing,unqualified,wrongPurposeDecision])assert.equal(x.unsupported.length,0);
 guards.push({id:row.id,match,cross,missing,unqualified,wrongPurposeDecision,authorityClaim:'PURE_ENGINE_PROBE_ONLY'});
 rows.push({id:row.id,status:'UNSIGNED_K03_K04_REVIEW_READY',predecessorRefs:old,exactCandidateRefs:refs,claim:oldClaim.assertion,contextAdjudication:mapping,previewNormalizedSourceContext:normalized,sourceOnlySemanticIds:Object.values(mapping).flat().filter(x=>x.semanticId.startsWith('study.')).map(x=>x.semanticId),k03Proposal:{compilationResultRef:refs.compilationResultRef,claimCandidateRef:refs.claimCandidateRef,sourceContextCandidateRef:refs.sourceContextCandidateRef,reviewResourceId:sourceReviewResourceId(refs.sourceRef),proposedDisposition:'ACCEPT_SOURCE_FAITHFUL',reviewPrincipal:null,authorizationDecisionAuditRef:null,contextAdjudication:mapping},k04Proposal:draft,formalAuthority:false,targetTransfer:'NOT_ESTABLISHED'});
}
const snap=ledger.exportSnapshot();
for(const r of prior.records)assert.deepEqual(ledger.resolve(r.ref),r);
const auditSet=new Set(snap.audit.map(x=>JSON.stringify(x)));assert.ok(prior.audit.every(x=>auditSet.has(JSON.stringify(x))));
const lineageSet=new Set(snap.lineage.map(x=>JSON.stringify(x)));assert.ok(prior.lineage.every(x=>lineageSet.has(JSON.stringify(x))));
assert.equal(rows.length,20);assert.equal(guards.length,18);assert.equal(revised,3);assert.equal(decimalFixes,4);
assert.equal(rows.filter(x=>x.k04Proposal?.disposition==='QUALIFY_USE').length,17);
assert.equal(rows.filter(x=>x.k04Proposal?.disposition==='PROHIBIT_USE').length,1);
assert.ok(snap.records.every(x=>['Source','SourceArtifact','ScientificCompilerDefinition','ScientificCompilationResult','ClaimCandidate','SourceContextCandidate'].includes(x.ref.kind)));
mkdirSync(out,{recursive:true});
writeFileSync(join(out,'unsigned-k03-k04-review-packet.json'),JSON.stringify({status:'UNSIGNED_K03_K04_REVIEW_READY',sourceCandidateArtifact:15353369978,formalScience:0,rows,guards,authorityBlocker:'AUTHORIZED_REVIEW_PRINCIPAL_AND_QUALIFICATION_AUTHORIZATION_NOT_PROVISIONED_IN_CANDIDATE_LEDGER'},null,2));
writeFileSync(join(out,'native-lexical-correction-ledger.json'),JSON.stringify(snap,null,2));
console.log(JSON.stringify({status:'PASS_T11_NATIVE_SEMANTIC_MAPPING_AND_BOUNDED_QUALIFICATION_PROPOSALS',mappedQuestions:18,mappedDimensions:mapped,lexicalCorrections:decimalFixes,revisedQuestions:revised,positiveProposals:17,prohibitProposals:1,sourceHolds:2,pureA08Probes:90,preservedRecords:prior.records.length,preservedAudit:prior.audit.length,formalScience:0}));
