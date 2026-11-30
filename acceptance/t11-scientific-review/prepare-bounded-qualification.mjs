// Final review preparation from the exact already-authorized candidate Ledger.
// No formal review, qualification, release or new authorization is published.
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
const [frozen,authorized,deltaPath,lexemes,out]=process.argv.slice(2);assert.ok(out);
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const prior=read(join(authorized,'candidate-authority-ledger.json')),packet=read(join(authorized,'authorized-review-input.json'));
const policy=read(new URL('./bounded-qualification-input.json',import.meta.url)),delta=read(deltaPath),corrections=read(lexemes);
assert.equal(prior.records.length,190);assert.equal(prior.audit.length,196);assert.equal(packet.formalScience,0);
assert.equal(packet.rows.length,20);assert.equal(corrections.length,4);
const {ledger}=replayAuthorityRecoverySnapshot(prior);
const store=new ExactArtifactStore(),registry=new SourceRegistry({ledger,artifactStore:store}),compiler=new ScientificCompiler({ledger,sourceRegistry:registry});
function all(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?all(join(dir,x.name)):[join(dir,x.name)])}
for(const file of all(frozen).filter(x=>x.endsWith('.xml')))store.put(readFileSync(file));
const at=new Date().toISOString(),audit=id=>({eventId:'t11-final-disposition:'+id,occurredAt:at,actor:{type:'SERVICE_ACCOUNT',id:'isolated-t11-final-disposition-preparation'},details:{scope:'CANDIDATE_ONLY',formalAuthority:false}});
const rows=[],guards=[];let mapped=0,verifiedDecimals=0;
const fref=(kind,id)=>makeAuthorityRef({kind,logicalId:'test-only.t11.proposal-probe.'+id,version:'1',semanticHash:'sha256:'+'0'.repeat(64)});
function probe(id,crop,draft,scientificUseStatus,datums,decisionType=policy.decisionType){
 // Pure A08 engine policy-shape probe, no authority publication, no real evaluation.
 const x=buildApplicabilityAssessment({knowledgeRetrievalResultRef:fref('KnowledgeRetrievalResult',id+'.retrieval'),knowledgeRef:fref('QualifiedKnowledge',id+'.knowledge'),knowledgeOriginContextRefs:[fref('SourceContext',id+'.source')],contextManifestRef:fref('ContextManifest',id+'.manifest'),decisionProblemRef:fref('DecisionProblem',id+'.problem'),decisionProblem:{usePurpose:policy.purpose,decisionType},manifestAuthority:{datums},scientificUseStatus,semanticPreconditions:draft.semanticPreconditions,effectModifiers:draft.effectModifiers,transportConstraints:draft.transportConstraints,limitations:draft.limitations});
 return {transportStatus:x.transportStatus,runtimeUse:x.runtimeUse,requiredCalibrationCodes:x.requiredCalibrationCodes,missing:x.missingContextSemanticIds,unsupported:x.unsupportedConstraintCodes};
}

for(const original of packet.rows){
 const row=structuredClone(original);
 if(!row.exactCandidateRefs){assert.ok(policy.sourceHolds.includes(row.id));rows.push({...row,decisionState:'HOLD_SOURCE_RIGHTS',k03Proposal:null,k04Proposal:null});continue}
 const p=policy.proposals.find(x=>x.id===row.id);assert.ok(p);
 const old=row.exactCandidateRefs;
 for(const ref of Object.values(old))ledger.resolve(ref);
 const auth=ledger.resolve(row.k03Proposal.authorizationDecisionAuditRef);
 assert.equal(auth.ref.kind,'AuthorizationDecisionAudit');assert.equal(auth.semanticPayload.operation,'KNOWLEDGE_INSPECT');
 const claim=ledger.resolve(old.claimCandidateRef).semanticPayload,context=structuredClone(ledger.resolve(old.sourceContextCandidateRef).semanticPayload.contextFamilies);
 const bytes=registry.readArtifactBytes(old.sourceArtifactRef);
 assert.ok(bytes.length>0);
 const src=ledger.resolve(old.sourceRef).semanticPayload,artifact=ledger.resolve(old.sourceArtifactRef).semanticPayload;
 row.sourceEvidence={source:src,sourceArtifactContentHash:artifact.contentHash,sourceLocator:claim.sourceLocator,rightsBoundary:'INTERNAL_SCIENTIFIC_REVIEW_ONLY; CUSTOMER_DISPLAY_AND_RELEASE_REQUIRE_SEPARATE_ACTUAL_RIGHTS_AUTHORITY'};
 if(row.id==='C02'){
  assert.equal(p.recommendedDisposition,'HOLD_CLAIM_REVISION');
  assert.equal(delta.C02.sourceArtifactContentHash,artifact.contentHash);
  row.decisionState='HOLD_CLAIM_REVISION';row.status='HOLD_CLAIM_REVISION';
  row.scientificHold={reasonCode:p.reasonCode,rationale:p.rationale,evidence:p.evidence};
  row.k03Proposal=null;row.k04Proposal=null;row.k04AuthorizationState='HOLD_NO_EXECUTABLE_CLAIM_OR_QUALIFICATION';
  row.targetTransfer='NOT_ESTABLISHED';rows.push(row);
  // The old qualification draft is never an executable output; test only unqualified engine behavior.
  const target=c=>[{semanticPayload:{semanticId:'crop.code',value:{type:'CATEGORY',category:c}}}];
  const draft=original.k04Proposal;
  for(const [name,datums,decision] of [['match',target('maize'),policy.decisionType],['cross',target('soybean'),policy.decisionType],['missing',[],policy.decisionType],['unqualified',target('maize'),policy.decisionType],['wrongPurposeDecision',target('maize'),'IRRIGATION']]){
    const x=probe(row.id,'maize',draft,'UNQUALIFIED',datums,decision);assert.equal(x.runtimeUse,'BLOCKED');guards.push({id:row.id,name,...x});
  }
  mapped+=Object.values(row.contextAdjudication).flat().length;continue;
 }
 assert.ok(['QUALIFY_USE','PROHIBIT_USE'].includes(p.recommendedDisposition));assert.equal(row.k04Proposal.disposition,p.recommendedDisposition);
 if(row.id==='S10'){
  const e=p.sourceContextCorrection;
  assert.equal(delta.S10.sourceArtifactContentHash,artifact.contentHash);
  const loc=context.MEASUREMENT.dimensions.find(x=>x.semanticHint==='study.endpoints').sourceLocator;
  assert.equal(loc.coordinates.paragraph_sha256,e.paragraph_sha256);
  context.MEASUREMENT.dimensions.push({semanticHint:e.semanticHint,valueCandidate:e.valueCandidate,supportClass:'EXPLICIT_SOURCE',sourceLocator:loc});
  const assertion=claim.assertion+' '+e.sourceAssertion;
  const def=createDeterministicCompilerDefinition({ledger,logicalId:'review.t11.final-disposition.compiler.s10',version:'1',compilerId:'geox.t11.source-missingness-correction',implementationVersion:'1',configuration:{predecessor:old.sourceContextCandidateRef,reviewOnly:true},audit:audit('compiler:s10')});
  const b=compiler.materializeCompilationProposal({compilationLogicalId:'review.t11.final-disposition.compilation.s10',version:'1',sourceArtifactRef:old.sourceArtifactRef,compilerDefinitionRef:def.ref,proposal:{claims:[{key:'S10',claimType:claim.claimType,assertion,structured:{...claim.structured,missingnessCorrectionPredecessor:old,missingnessEvidence:loc,qualification:'NOT_ESTABLISHED',targetTransfer:'NOT_ESTABLISHED'},sourceLocator:claim.sourceLocator,sourceContext:context}],runMetadata:{scope:'ISOLATED_REVIEW_ONLY',predecessor:old.compilationResultRef}},audit:audit('compile:s10')});
  row.predecessorRefs=old;
  row.exactCandidateRefs={...old,compilationResultRef:b.result.ref,claimCandidateRef:b.claimCandidates[0].ref,sourceContextCandidateRef:b.sourceContextCandidates[0].ref};
  for(const [from,to,kind] of [[row.exactCandidateRefs.claimCandidateRef,old.claimCandidateRef,'claim'],[row.exactCandidateRefs.sourceContextCandidateRef,old.sourceContextCandidateRef,'context']])ledger.addLineage({relation:'derived_from',from,to,details:{scope:'GUL_PROTEIN_MISSINGNESS_ONLY'},audit:audit('lineage:'+kind)});
  row.claim=assertion;
  row.contextAdjudication.MEASUREMENT.push({semanticId:e.semanticHint,valueType:'STRING'});
  row.sourceOnlySemanticIds.push(e.semanticHint);
  Object.assign(row.k03Proposal,{compilationResultRef:b.result.ref,claimCandidateRef:b.claimCandidates[0].ref,sourceContextCandidateRef:b.sourceContextCandidates[0].ref,contextAdjudication:row.contextAdjudication});
  row.k04Proposal.limitations.push(p.additionalLimitation);
  row.k04Proposal.transportConstraints.push({type:'CALIBRATION_REQUIRED',code:p.additionalCalibrationCode});
  row.k04Proposal.reasonCodes.push(p.additionalCalibrationCode);
  row.k04Proposal.rationale=p.rationale;
  row.sourceEvidence.missingnessLocator=loc;
 }
 const refs=row.exactCandidateRefs;
 const actual=ledger.resolve(refs.sourceContextCandidateRef).semanticPayload.contextFamilies;
 const normalized={};
 for(const family of SOURCE_CONTEXT_FAMILIES){
  const c=actual[family],m=row.contextAdjudication[family];assert.equal(c.dimensions.length,m.length);
  normalized[family]={status:c.status,dimensions:c.dimensions.map((d,i)=>normalizeSourceFaithfulDimension({candidate:d,adjudication:m[i]}))};
  mapped+=m.length;
 }
 if(row.id!=='S10')assert.deepEqual(normalized,original.previewNormalizedSourceContext);
 row.previewNormalizedSourceContext=normalized;
 for(const f of corrections.filter(x=>x.id===row.id)){
  const d=Object.values(actual).flatMap(x=>x.dimensions).find(x=>x.semanticHint===f.semanticHint);
  assert.equal(d.valueCandidate,f.lexicalValue);assert.equal(d.unitCandidate,f.unit);assert.equal(d.sourceLocator.coordinates.paragraph_sha256,f.paragraph_sha256);verifiedDecimals++;
 }
 assert.equal(row.k03Proposal.reviewResourceId,sourceReviewResourceId(refs.sourceRef));
 assert.equal(row.k04Proposal.authorizationDecisionAuditRef,null);
 const draft=row.k04Proposal,crop=draft.semanticPreconditions[0].value;
 assert.ok(draft.semanticPreconditions.every(x=>x.semanticId==='crop.code'));
 const target=c=>[{semanticPayload:{semanticId:'crop.code',value:{type:'CATEGORY',category:c}}}];
 const hypothetical=p.recommendedDisposition==='QUALIFY_USE'?'QUALIFIED':'PROHIBITED';
 const match=probe(row.id,crop,draft,hypothetical,target(crop)),cross=probe(row.id,crop,draft,hypothetical,target(crop==='maize'?'soybean':'maize')),missing=probe(row.id,crop,draft,hypothetical,[]),unqualified=probe(row.id,crop,draft,'UNQUALIFIED',target(crop)),wrong=probe(row.id,crop,draft,hypothetical,target(crop),'IRRIGATION');
 assert.equal(match.transportStatus,'CALIBRATION_REQUIRED');assert.equal(match.runtimeUse,hypothetical==='QUALIFIED'?'CONDITIONAL':'BLOCKED');assert.equal(cross.transportStatus,'CONFLICT');assert.equal(missing.transportStatus,'UNRESOLVED');
 for(const x of [cross,missing,unqualified,wrong])assert.equal(x.runtimeUse,'BLOCKED');
 for(const x of [match,cross,missing,unqualified,wrong])assert.equal(x.unsupported.length,0);
 if(row.id==='S10')assert.ok(match.requiredCalibrationCodes.includes(p.additionalCalibrationCode));
 for(const [name,x] of Object.entries({match,cross,missing,unqualified,wrong}))guards.push({id:row.id,name,...x});
 row.decisionState='OWNER_SCIENTIFIC_DECISION_PENDING';row.formalAuthority=false;rows.push(row);
}
const snap=ledger.exportSnapshot();
for(const r of prior.records)assert.deepEqual(ledger.resolve(r.ref),r);
const audits=new Set(snap.audit.map(x=>JSON.stringify(x))),edges=new Set(snap.lineage.map(x=>JSON.stringify(x)));
assert.ok(prior.audit.every(x=>audits.has(JSON.stringify(x))));assert.ok(prior.lineage.every(x=>edges.has(JSON.stringify(x))));
assert.equal(snap.records.length,194);assert.equal(verifiedDecimals,4);assert.equal(mapped,87);assert.equal(guards.length,90);
assert.equal(rows.filter(x=>x.k04Proposal?.disposition==='QUALIFY_USE').length,16);assert.equal(rows.filter(x=>x.k04Proposal?.disposition==='PROHIBIT_USE').length,1);
assert.equal(rows.filter(x=>x.decisionState==='HOLD_CLAIM_REVISION').length,1);assert.equal(rows.filter(x=>x.decisionState==='HOLD_SOURCE_RIGHTS').length,2);
assert.ok(rows.filter(x=>x.id!=='S10'&&x.exactCandidateRefs).every(x=>JSON.stringify(x.exactCandidateRefs)===JSON.stringify(packet.rows.find(y=>y.id===x.id).exactCandidateRefs)));
assert.ok(!snap.records.some(x=>['Claim','SourceContext','SourceFaithfulReviewDecision','ScientificQualificationDecision','QualifiedKnowledge','KnowledgeRelease','RuntimeProfile','Deployment','RightsGrant'].includes(x.ref.kind)));
mkdirSync(out,{recursive:true});
const result={...packet,status:'FINAL_UNSIGNED_CONCENTRATED_SCIENTIFIC_ADJUDICATION',predecessorArtifact:15354818864,rows,guards,distribution:policy.acceptedDistribution,authorityBlocker:'OWNER_SCIENTIFIC_DECISION_REQUIRED; K04_EXACT_K03_OUTPUT_AND_AUTHORIZATION_REQUIRED; K06_RIGHTS_AND_RELEASE_AUTHORITY_REQUIRED',formalScience:0};
writeFileSync(join(out,'final-owner-adjudication.json'),JSON.stringify(result,null,2));
writeFileSync(join(out,'final-candidate-authority-ledger.json'),JSON.stringify(snap,null,2));
console.log(JSON.stringify({status:'PASS_T11_FINAL_SCIENCE_DISPOSITION_ALIGNMENT',positiveProposals:16,prohibitProposals:1,claimRevisionHold:1,sourceHolds:2,mappedDimensions:mapped,pureA08Probes:guards.length,preservedRecords:prior.records.length,preservedAudit:prior.audit.length,s10Successor:rows.find(x=>x.id==='S10').exactCandidateRefs,formalScience:0}));
