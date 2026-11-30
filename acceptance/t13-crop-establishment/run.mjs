import assert from 'node:assert/strict';
import {createDualCropTestWorld,PURPOSE,DECISION} from './fixture.mjs';
import {baseDecisionProblem,publishDecision,executeAuthorizedRetrieval} from '../knowledge-retrieval/fixture.mjs';
import {publishTargetDatum,assess} from '../applicability/fixture.mjs';
import {publishManifest} from '../context-manifest/fixtures.mjs';
const env=createDualCropTestWorld();
const receipts=[];
for(const [label,crop,site] of [['corn','maize',null],['soy','soybean',null],['corn-conflict','maize','TEST_ONLY_OTHER'],['corn-supplement','maize','TEST_ONLY_MATCH']]){
 const decision=publishDecision(env,{logicalId:'decision.t13.'+label,problem:baseDecisionProblem({decisionType:DECISION,usePurpose:PURPOSE,objective:{code:'TEST_ONLY_CROP_ESTABLISHMENT'},actionSpace:[crop]})});
 const retrieval=executeAuthorizedRetrieval(env,{logicalId:'retrieval.t13.'+label,decisionProblem:decision,deployment:env.deployment});
 assert.equal(retrieval.semanticPayload.candidateRefs.length,3);
 const datumRefs=[publishTargetDatum(env,{suffix:label,value:{type:'CATEGORY',category:crop},epistemicClass:'ASSERTION'}).ref];
 if(site)datumRefs.push(publishTargetDatum(env,{suffix:label+'-site',semanticId:'fixture.site.class',value:{type:'CATEGORY',category:site},epistemicClass:'ASSERTION'}).ref);
 const manifest=publishManifest(env.ledger,{logicalId:'manifest.t13.'+label,decisionProblem:decision,datumRefs,evidenceCutoff:'2026-08-20T10:00:00Z',auditOccurredAt:'2026-08-20T10:01:00Z'});
 for(const member of env.members){
  const result=assess({env,retrieval,manifest},{logicalId:'assessment.t13.'+label+'.'+member.key,knowledgeRef:member.knowledgeRef});
  const v=result.semanticPayload;
  const expected=member.crop!==crop?'CONFLICT':member.key!=='corn-missing'?'DIRECTLY_APPLICABLE':site===null?'UNRESOLVED':site==='TEST_ONLY_MATCH'?'DIRECTLY_APPLICABLE':'CONFLICT';
  assert.equal(v.transportStatus,expected,label+' '+member.key);
  if(expected==='UNRESOLVED')assert.ok(v.missingContextSemanticIds.includes('fixture.site.class'));
  if(expected==='CONFLICT')assert.equal(v.runtimeUse,'BLOCKED');
  receipts.push({label,member:member.key,decision:decision.ref,manifest:manifest.ref,retrieval:retrieval.ref,assessment:result.ref,status:v.transportStatus,missing:v.missingContextSemanticIds});
 }
}
const wrong=publishDecision(env,{logicalId:'decision.t13.old-use',problem:baseDecisionProblem()});
assert.throws(()=>executeAuthorizedRetrieval(env,{logicalId:'retrieval.t13.old-use',decisionProblem:wrong,deployment:env.deployment}));
console.log(JSON.stringify({status:'PASS_T13_NATIVE_DUAL_CROP_TEST_ONLY',release:env.release.ref,profile:env.profile.ref,deployment:env.deployment.ref,receipts,formal_science:false,action_authority:false}));
