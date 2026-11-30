// Execute the exact Owner-delegated adjudication through existing native K03/K04 services.
// This is a one-batch candidate-Ledger operation, not a new authority service or K06 publication.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {execFileSync} from 'node:child_process';
import {replayAuthorityRecoverySnapshot} from '../../packages/recovery-operations/src/index.mjs';
import {publishKnowledgeGovernancePolicy,authorizeKnowledgeQualification,recordAuthorizationDecision} from '../../packages/authorization/src/index.mjs';
import {SourceFaithfulReviewService} from '../../packages/knowledge-registry/src/source-faithful.mjs';
import {ScientificQualificationService,qualificationResourceId} from '../../packages/knowledge-registry/src/qualification.mjs';
const [input,out]=process.argv.slice(2);assert.ok(input&&out);
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const b=read(new URL('./owner-adjudication-binding.json',import.meta.url));
assert.equal(b.scope,'CANDIDATE_LEDGER_ONLY');assert.equal(b.releaseAuthorized,false);
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GITHUB_EVENT_NAME,'pull_request');assert.equal(process.env.GITHUB_REPOSITORY,b.repository);
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(process.env.GITHUB_ACTOR_ID,String(b.ownerId));assert.equal(process.env.GITHUB_ACTOR,b.ownerLogin);
const event=read(process.env.GITHUB_EVENT_PATH);
assert.equal(event.repository.owner.id,b.ownerId);assert.equal(event.sender.id,b.ownerId);assert.equal(event.pull_request.number,b.pr);assert.equal(event.pull_request.draft,true);assert.equal(event.pull_request.head.ref,b.branch);assert.equal(event.pull_request.head.repo.full_name,b.repository);
assert.equal(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),event.pull_request.head.sha);
assert.equal(execFileSync('git',['rev-parse','HEAD^'],{encoding:'utf8'}).trim(),'4253c67e2e7c912cc56c7ab8c9bd91a647316c92');
assert.equal(execFileSync('git',['rev-parse','HEAD^^'],{encoding:'utf8'}).trim(),'353c0760cc3e624e9e643f0237f6203690fcfe39');
assert.equal(execFileSync('git',['rev-parse','HEAD^^^'],{encoding:'utf8'}).trim(),b.predecessorHead);
assert.deepEqual(execFileSync('git',['diff','--name-only',b.predecessorHead,'HEAD'],{encoding:'utf8'}).trim().split('\n').sort(),['.github/workflows/t11-owner-adjudication.yml','acceptance/t11-scientific-review/execute-owner-adjudication.mjs','acceptance/t11-scientific-review/owner-adjudication-binding.json'].sort());
assert.ok(process.env.GITHUB_TOKEN);
const response=await fetch('https://api.github.com/repos/'+b.repository+'/issues/comments/'+b.ownerCommentId,{headers:{authorization:'Bearer '+process.env.GITHUB_TOKEN,accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},redirect:'error'});
assert.equal(response.status,200,'OWNER_COMMENT_READBACK_REQUIRED');
const comment=await response.json();
assert.equal(comment.id,b.ownerCommentId);assert.equal(comment.user.id,b.ownerId);assert.equal(comment.user.login,b.ownerLogin);
assert.equal(comment.issue_url,'https://api.github.com/repos/'+b.repository+'/issues/'+b.pr);
assert.equal(comment.created_at,b.commentCreatedAt);assert.equal(comment.updated_at,b.commentCreatedAt);assert.equal(comment.body,b.commentBody);
function exact(name,sha){const bytes=readFileSync(join(input,name));assert.equal(createHash('sha256').update(bytes).digest('hex'),sha,name);return JSON.parse(bytes);}
const packet=exact('final-owner-adjudication.json',b.packetSha256),prior=exact('final-candidate-authority-ledger.json',b.ledgerSha256);
assert.equal(packet.status,'FINAL_UNSIGNED_CONCENTRATED_SCIENTIFIC_ADJUDICATION');assert.equal(packet.formalScience,0);assert.equal(prior.records.length,194);assert.equal(prior.audit.length,202);
assert.deepEqual(packet.distribution,{qualify:16,prohibit:1,claimRevisionHold:1,sourceHolds:2,formalScience:0});
assert.equal(packet.rows.length,20);assert.equal(new Set(packet.rows.map(r=>r.id)).size,20);
assert.deepEqual(packet.rows.filter(r=>r.k04Proposal?.disposition==='QUALIFY_USE').map(r=>r.id).sort(),b.qualify.slice().sort());
assert.deepEqual(packet.rows.filter(r=>r.k04Proposal?.disposition==='PROHIBIT_USE').map(r=>r.id),b.prohibit);
assert.deepEqual(packet.rows.filter(r=>!r.k04Proposal).map(r=>r.id).sort(),b.hold.slice().sort());
const {ledger}=replayAuthorityRecoverySnapshot(prior);
const principal=packet.ownerPrincipal;assert.equal(principal.principalId,'github:'+b.ownerId);assert.equal(principal.type,'USER');assert.equal(principal.organizationId,'isolated-t11-review-workspace');
const roles=packet.roles.map(r=>ledger.resolve(r));assert.equal(roles.length,2);
for(const r of roles)assert.deepEqual(r.semanticPayload.principal,principal);
const reviewer=roles.find(r=>r.semanticPayload.role==='AGRONOMY_REVIEWER'),approver=roles.find(r=>r.semanticPayload.role==='SCIENTIFIC_APPROVER');assert.ok(reviewer&&approver);
const reviewService=new SourceFaithfulReviewService({ledger}),qualification=new ScientificQualificationService({ledger});
const at=b.commentCreatedAt;
const audit=(id,inputRefs=[])=>({eventId:'t11-owner-adjudication:'+b.ownerCommentId+':'+id,occurredAt:at,actor:{type:principal.type,id:principal.principalId},inputRefs,details:{executionMode:'OWNER_EXPLICITLY_DELEGATED_ASSISTANT_EXECUTION',executor:'github-actions:t11-concentrated-adjudication',ownerCommentId:b.ownerCommentId,authorizationPacketSha256:b.packetSha256,predecessorLedgerSha256:b.ledgerSha256,scope:b.scope,independentHumanScientificReviewClaim:false,releaseAuthorized:false}});
const output=[],negative=[];
for(const row of packet.rows){
 if(b.hold.includes(row.id)){assert.equal(row.k03Proposal,null);assert.equal(row.k04Proposal,null);output.push({id:row.id,status:row.decisionState,scientificAuthority:false});continue;}
 const k=row.k03Proposal,d=row.k04Proposal,r=row.exactCandidateRefs,id=row.id.toLowerCase();
 assert.equal(k.proposedDisposition,'ACCEPT_SOURCE_FAITHFUL');assert.deepEqual(k.reviewPrincipal,principal);assert.deepEqual(d.approverPrincipal,principal);assert.equal(d.authorizationDecisionAuditRef,null);assert.equal(d.claimRef,null);assert.equal(d.sourceContextRef,null);
 for(const key of ['compilationResultRef','claimCandidateRef','sourceContextCandidateRef'])assert.deepEqual(k[key],r[key]);
 for(const ref of Object.values(r))ledger.resolve(ref);
 const claimCandidate=ledger.resolve(r.claimCandidateRef);assert.equal(claimCandidate.semanticPayload.assertion,row.claim);
 const source=ledger.resolve(r.sourceRef),ownership=source.semanticPayload.ownership;assert.deepEqual(ownership,{organizationId:principal.organizationId});
 const sourceAuth=ledger.resolve(k.authorizationDecisionAuditRef);assert.equal(sourceAuth.semanticPayload.allowed,true);assert.deepEqual(sourceAuth.semanticPayload.assignmentRefs,[reviewer.ref]);
 assert.equal(d.qualificationTarget.use,b.purpose);assert.ok(d.transportConstraints.some(x=>x.type==='CALIBRATION_REQUIRED'));
 assert.ok(d.semanticPreconditions.every(x=>x.semanticId==='crop.code'));
 const result=reviewService.reviewCandidate({reviewLogicalId:'science.t11.owner.k03.'+id,reviewVersion:'1',compilationResultRef:k.compilationResultRef,claimCandidateRef:k.claimCandidateRef,sourceContextCandidateRef:k.sourceContextCandidateRef,disposition:k.proposedDisposition,reasonCodes:['CONCENTRATED_SOURCE_FAITHFUL_REVIEW'],rationale:'Owner-authorized bounded source-faithfulness adjudication of exact final packet; scientific use separately decided at K04. '+row.claim,contextAdjudication:k.contextAdjudication,reviewPrincipal:principal,authorizationDecisionAuditRef:k.authorizationDecisionAuditRef,claimLogicalId:'science.t11.owner.claim.'+id,claimVersion:'1',sourceContextLogicalId:'science.t11.owner.source-context.'+id,sourceContextVersion:'1',audit:audit(id+':k03')});
 assert.ok(result.claim&&result.sourceContext);assert.deepEqual(result.sourceContext.semanticPayload.contextFamilies,row.previewNormalizedSourceContext);assert.equal(result.claim.semanticPayload.assertion,row.claim);
 const policy=publishKnowledgeGovernancePolicy({ledger,logicalId:'policy.t11.owner.qualification.'+id,version:'1',resourceId:qualificationResourceId(result.claim.ref,result.sourceContext.ref),ownership,visibilityPolicy:[{principalId:principal.principalId,organizationId:principal.organizationId}],qualificationScope:[{use:b.purpose}],deploymentScope:[],audit:audit(id+':qualification-policy',[result.claim.ref,result.sourceContext.ref,approver.ref])});
 const args={principal,policy,roleAssignments:[approver],qualificationTarget:d.qualificationTarget,authorizationScope:ownership};
 const allowed=authorizeKnowledgeQualification(args);assert.equal(allowed.allowed,true);
 assert.equal(authorizeKnowledgeQualification({...args,roleAssignments:[reviewer]}).allowed,false);
 assert.equal(authorizeKnowledgeQualification({...args,qualificationTarget:{use:'IRRIGATION'}}).allowed,false);
 assert.equal(authorizeKnowledgeQualification({...args,principal:{...principal,principalId:'unrelated-principal'}}).allowed,false);
 negative.push({id:row.id,reviewerCannotQualify:true,wrongUseDenied:true,unrelatedPrincipalDenied:true});
 const auth=recordAuthorizationDecision({ledger,decision:allowed,audit:audit(id+':qualification-auth',[policy.ref,result.claim.ref,result.sourceContext.ref])});
 const decision=qualification.recordQualificationDecision({...d,decisionLogicalId:'science.t11.owner.k04.'+id,decisionVersion:'1',claimRef:result.claim.ref,sourceContextRef:result.sourceContext.ref,approverPrincipal:principal,authorizationDecisionAuditRef:auth.ref,audit:audit(id+':k04')});
 assert.equal(decision.semanticPayload.disposition,d.disposition);assert.deepEqual(decision.semanticPayload.limitations,d.limitations);assert.deepEqual(decision.semanticPayload.transportConstraints,d.transportConstraints);assert.deepEqual(decision.semanticPayload.semanticPreconditions,d.semanticPreconditions);
 let knowledge=null;
 if(b.qualify.includes(row.id)){
  assert.equal(d.disposition,'QUALIFY_USE');
  knowledge=qualification.publishQualifiedKnowledge({qualifiedKnowledgeLogicalId:'science.t11.owner.qualified.'+id,qualifiedKnowledgeVersion:'1',qualificationDecisionRefs:[decision.ref],audit:audit(id+':qualified')});
  assert.equal(qualification.qualifiedUseStatus({qualifiedKnowledgeRef:knowledge.ref,qualificationTarget:d.qualificationTarget}),'QUALIFIED');
  assert.equal(qualification.qualifiedUseStatus({qualifiedKnowledgeRef:knowledge.ref,qualificationTarget:{use:'IRRIGATION'}}),'UNQUALIFIED');
  assert.deepEqual(knowledge.semanticPayload.allowedUses,[d.qualificationTarget]);
  // Native K04 aggregates each value together with its exact qualification-decision reference.
  for(const field of ['transportConstraints','semanticPreconditions','limitations','effectModifiers']){
   const actual=knowledge.semanticPayload[field],expected=d[field];
   assert.equal(actual.length,expected.length);
   for(const item of actual)assert.deepEqual(item.qualificationDecisionRef,decision.ref);
   const remaining=actual.map(x=>x.value);
   for(const value of expected){const i=remaining.findIndex(x=>isDeepStrictEqual(x,value));assert.ok(i>=0,field+' lost an approved value');remaining.splice(i,1);}
   assert.equal(remaining.length,0);
  }
 }else{
  assert.equal(row.id,'S02');assert.equal(d.disposition,'PROHIBIT_USE');
  assert.throws(()=>qualification.publishQualifiedKnowledge({qualifiedKnowledgeLogicalId:'science.t11.owner.qualified.s02',qualifiedKnowledgeVersion:'1',qualificationDecisionRefs:[decision.ref],audit:audit(id+':prohibited-publication')}),e=>e.code==='QUALIFIED_USE_REQUIRED');
 }
 output.push({id:row.id,k03:result.review.ref,claim:result.claim.ref,sourceContext:result.sourceContext.ref,k03Authorization:k.authorizationDecisionAuditRef,k04Authorization:auth.ref,k04:decision.ref,disposition:d.disposition,qualifiedKnowledge:knowledge?.ref??null,qualificationTarget:d.qualificationTarget,releaseAuthorized:false});
}
const snap=ledger.exportSnapshot();
for(const r of prior.records)assert.deepEqual(ledger.resolve(r.ref),r);
for(const field of ['audit','lineage']){const set=new Set(snap[field].map(x=>JSON.stringify(x)));assert.ok(prior[field].every(x=>set.has(JSON.stringify(x))));}
const count=kind=>snap.records.filter(r=>r.ref.kind===kind).length;
assert.equal(count('SourceFaithfulReviewDecision'),17);assert.equal(count('Claim'),17);assert.equal(count('SourceContext'),17);assert.equal(count('ScientificQualificationDecision'),17);assert.equal(count('QualifiedKnowledge'),16);assert.equal(count('AuthorizationDecisionAudit'),28);assert.equal(count('RoleAssignment'),2);
for(const kind of ['KnowledgeRelease','RuntimeProfile','Deployment','RightsGrant'])assert.equal(count(kind),0);
assert.equal(negative.length,17);assert.equal(output.filter(r=>r.qualifiedKnowledge).length,16);
const recovered=replayAuthorityRecoverySnapshot(snap),restored=recovered.ledger.exportSnapshot();
// The recovery implementation publishes records before lineage, so the audit array order
// is not an authority invariant. Compare every complete event by exact identity, not order.
for(const [field,key] of [['audit','eventHash'],['lineage','lineageHash']]){
 const actual=new Map(restored[field].map(x=>[x[key],x]));
 assert.equal(actual.size,snap[field].length);assert.equal(restored[field].length,snap[field].length);
 for(const x of snap[field])assert.deepEqual(actual.get(x[key]),x);
}
assert.equal(restored.records.length,snap.records.length);
for(const r of snap.records)assert.deepEqual(recovered.ledger.resolve(r.ref),r);
mkdirSync(out,{recursive:true});
const receipt={status:'PASS_T11_OWNER_AUTHORIZED_NATIVE_K03_K04_ADJUDICATION',ownerCommentId:b.ownerCommentId,predecessorPacketSha256:b.packetSha256,scope:b.scope,k03Accepted:17,k04Qualified:16,k04Prohibited:1,qualifiedKnowledge:16,holds:3,formalScience:16,negativeChecks:negative.length*3+1,preservedRecords:prior.records.length,preservedAudit:prior.audit.length,records:snap.records.length,audit:snap.audit.length,releaseAuthorized:false,productionAuthorized:false,actionAuthorized:false,rows:output,negative};
writeFileSync(join(out,'owner-adjudicated-candidate-ledger.json'),JSON.stringify(snap,null,2));
writeFileSync(join(out,'owner-adjudication-receipt.json'),JSON.stringify(receipt,null,2));
console.log(JSON.stringify({...receipt,rows:undefined,negative:undefined}));
