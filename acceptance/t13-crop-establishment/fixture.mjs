// TEST_ONLY. No published science, no production deployment.
import assert from 'node:assert/strict';
import {makeQualifiedKnowledge} from '../derived-knowledge/fixture.mjs';
import {createRetrievalEnvironment} from '../knowledge-retrieval/fixture.mjs';
import {publishKnowledgeGovernancePolicy,recordAuthorizationDecision} from '../../packages/authorization/src/index.mjs';
import {authorizeKnowledgeRelease} from '../../packages/knowledge-registry/src/release-authorization.mjs';
import {KnowledgeReleaseService,releaseMemberResourceId} from '../../packages/knowledge-release/src/index.mjs';
import {RELEASE_TARGET,baseProfile,publishAuthorizedProfile,audit} from '../runtime-profile/fixture.mjs';
import {baseDeployment,publishAuthorizedDeployment} from '../deployment/fixture.mjs';
export const PURPOSE='CROP_ESTABLISHMENT_APPLICABILITY', DECISION='CROP_SELECTION';
export function createDualCropTestWorld(label='t13',{environment,effectiveInterval,sitePredicate,sourceFixtureForMember}={}){
 const env=environment??createRetrievalEnvironment(label);
 const members=[];
 for(const [key,crop,extra] of [['corn','maize',[]],['soy','soybean',[]],['corn-missing','maize',[sitePredicate??{semanticId:'fixture.site.class',operator:'EQUALS',value:'TEST_ONLY_MATCH'}]]]){
  const q=makeQualifiedKnowledge(env,{label:label+'-'+({corn:'a',soy:'b','corn-missing':'c'}[key]),assertion:'TEST_ONLY '+crop+' establishment condition; no agricultural recommendation.',crop,sourceFixture:sourceFixtureForMember?.(label+'-'+key)??null,useTarget:{use:PURPOSE},semanticPreconditions:[{semanticId:'crop.code',operator:'EQUALS',value:crop},...extra]});
  const policy=publishKnowledgeGovernancePolicy({ledger:env.ledger,logicalId:'policy.t13.'+label+'.'+key,version:'1',resourceId:releaseMemberResourceId(q.knowledge.ref),ownership:q.knowledge.semanticPayload.ownership,visibilityPolicy:[{principalId:env.releaseManager.principalId}],qualificationScope:[{use:PURPOSE}],deploymentScope:[RELEASE_TARGET],audit:audit(env.releaseManager.principalId)});
  const d=authorizeKnowledgeRelease({principal:env.releaseManager,policy,roleAssignments:[env.releaseManagerRole],releaseTarget:RELEASE_TARGET});assert.equal(d.allowed,true);
  const auth=recordAuthorizationDecision({ledger:env.ledger,decision:d,audit:audit('iam-engine','SERVICE_ACCOUNT')});
  members.push({key,crop,knowledgeRef:q.knowledge.ref,policyRef:policy.ref,authorizationDecisionAuditRef:auth.ref});
 }
 const release=new KnowledgeReleaseService({ledger:env.ledger}).publishRelease({logicalId:'release.t13.'+label,version:'1',memberEntitlements:members.map(({knowledgeRef,policyRef,authorizationDecisionAuditRef})=>({knowledgeRef,policyRef,authorizationDecisionAuditRef})),publisherPrincipal:env.releaseManager,releaseTarget:RELEASE_TARGET,audit:audit(env.releaseManager.principalId)}).release;
 const profile=publishAuthorizedProfile(env,{logicalId:'profile.t13.'+label,profile:baseProfile(env,{knowledgeReleaseRef:release.ref,contextRequirements:{requiredSemanticIds:['crop.code'],epistemicConstraints:{'crop.code':['ASSERTION','OBSERVATION']}},allowedUseDeploymentConstraints:{...baseProfile(env).allowedUseDeploymentConstraints,usePurposes:[PURPOSE]}})});
 const original=baseDeployment(env);
 const deployment=publishAuthorizedDeployment(env,{logicalId:'deployment.t13.'+label,deployment:{...original,runtimeProfileRef:profile.ref,...(effectiveInterval?{effectiveInterval}:{}),deploymentScope:{...original.deploymentScope,crops:['maize','soybean'],decisionTypes:[DECISION]},authorizedUse:{usePurposes:[PURPOSE],useClasses:['ADVISORY']}}});
 return {...env,release,profile,deployment,members};
}
