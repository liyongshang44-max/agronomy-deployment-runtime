// Apply just the independently pre-approved, exact artifact DISPLAY_EXCERPT
// right using the existing native policy owner. No role creation or K04 use,
// no request-supplied grant, and no second custody writer.
import {isDeepStrictEqual} from 'node:util';
import {sameAuthorityRef} from '../../packages/contracts/src/authority.mjs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {authorizeKnowledgeInspection,createPrincipal} from '../../packages/authorization/src/index.mjs';
import {sourceReviewResourceId} from '../../packages/knowledge-registry/src/source-faithful.mjs';
import {evaluateRightsReadOnly,publishRightsGrant,validateRightsGrant,validateRightsPolicy} from '../../packages/rights-authority/src/index.mjs';

const usage='CUSTOMER_PRIVATE_PDF_SOURCE_FAITHFUL_REVIEW_TEST_ONLY';
const originalPurpose='CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL';
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const time=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x;
const sameScope=(a,b)=>a?.organizationId===b?.organizationId&&a?.tenantId===b?.tenantId;
const reject=()=>{throw Object.assign(Error('PRIVATE_PDF_APPROVED_EXCERPT_DENIED'),{code:'PRIVATE_PDF_APPROVED_EXCERPT_DENIED'});};
const same=(a,b)=>a!==undefined&&b!==undefined&&sameAuthorityRef(a,b);
const digest=x=>sourceContentHash(Buffer.from(JSON.stringify(x))).slice(7);
export function applyApprovedArtifactExcerptV1({ledger,actor,registration,fieldId,sourceSelection,slotId,result,resolveApprovedArtifactExcerpt,clock=Date.now}){
 if(resolveApprovedArtifactExcerpt===undefined)return false;
 if(typeof resolveApprovedArtifactExcerpt!=='function')return reject();
 const request={actor:structuredClone(actor),fieldId,sourceSelection,slotId,sourceRef:result.sourceRef,originalRef:result.originalRef,originalHash:result.originalHash};
 const read=()=>structuredClone(resolveApprovedArtifactExcerpt(structuredClone(request)));
 const approved=read();if(approved==null)return false;
 const now=new Date(clock()).toISOString();
 if(approved.status!=='ACTIVE_OWNER_APPROVED_SOURCE_FAITHFUL_TEST_ONLY'||!label(approved.approvalRef)||approved.fieldId!==fieldId||approved.sourceSelection!==sourceSelection||
   approved.originalHash!==result.originalHash||!same(approved.sourceRef,result.sourceRef)||!same(approved.originalRef,result.originalRef)||!same(approved.rightsPolicyRef,registration.rightsPolicyRef)||
   !time(approved.validFrom)||!time(approved.validUntil)||Date.parse(approved.validFrom)>Date.parse(now)||Date.parse(approved.validUntil)<=Date.parse(now)||
   Date.parse(approved.validUntil)>Date.parse(registration.validUntil)||!Array.isArray(approved.roleAssignmentRefs)||approved.roleAssignmentRefs.length!==1)return reject();
 const reviewer=createPrincipal(approved.reviewer);
 if(reviewer.type!=='USER'||reviewer.principalId===actor.principalId||!sameScope(reviewer,actor)||reviewer.programIds.length)return reject();
 const policy=validateRightsPolicy({ledger,rightsPolicyRef:registration.rightsPolicyRef});
 const owner=policy.ownerPrincipal;
 if(owner.type!=='USER'||owner.principalId===actor.principalId||owner.principalId===reviewer.principalId||!sameScope(owner,reviewer))return reject();
 const original=ledger.resolve(result.originalRef),p=original.semanticPayload;
 if(original.ref.kind!=='SourceArtifact'||p.mediaType!=='application/pdf'||!same(p.sourceRef,result.sourceRef)||p.contentHash!==result.originalHash||p.materializationIdentity!==slotId)return reject();
 // A separate, preexisting source read grant, exact scoped role and governance
 // must already be current. Issuance cannot manufacture a reviewer.
 evaluateRightsReadOnly({ledger,rightsPolicyRef:registration.rightsPolicyRef,subjectRef:result.sourceRef,actor:reviewer,evaluatorPrincipal:owner,
  operation:'RETAIN_FULLTEXT',purpose:originalPurpose,jurisdiction:registration.jurisdiction,evaluatedAt:now,enforceableObligations:[]});
 const governance=ledger.resolve(approved.reviewPolicyRef),assignment=ledger.resolve(approved.roleAssignmentRefs[0]);
 const role=assignment.semanticPayload,g=governance.semanticPayload;
 if(governance.ref.kind!=='KnowledgeGovernancePolicy'||g.resourceId!==sourceReviewResourceId(result.sourceRef)||!sameScope(g.ownership,reviewer)||
    g.qualificationScope?.length!==0||g.deploymentScope?.length!==0||assignment.ref.kind!=='RoleAssignment'||role.role!=='AGRONOMY_REVIEWER'||
    !sameScope(role.scope,reviewer)||!isDeepStrictEqual(role.principal,reviewer)||!isDeepStrictEqual([...role.permissions].sort(),['knowledge.inspect','source.read'])||
    !authorizeKnowledgeInspection({principal:reviewer,policy:governance,roleAssignments:[assignment],authorizationScope:{organizationId:reviewer.organizationId,tenantId:reviewer.tenantId}}).allowed)return reject();
 const logicalId='owner-test-excerpt-'+digest([approved.approvalRef,result.originalRef,reviewer.principalId]);
 const rule={operation:'DISPLAY_EXCERPT',purposes:[usage],jurisdictions:[registration.jurisdiction],obligations:[]};
 const grantee={organizationId:reviewer.organizationId,tenantId:reviewer.tenantId,principalId:reviewer.principalId};
 const old=ledger.listVersions('RightsGrant',logicalId);
 if(old.length){
  if(old.length!==1||old[0].version!=='1')return reject();
  const record=validateRightsGrant({ledger,rightsGrantRef:old[0]}).record,prior=record.semanticPayload;
  if(!same(prior.subjectRef,result.originalRef)||!same(prior.rightsPolicyRef,registration.rightsPolicyRef)||!isDeepStrictEqual(prior.grantee,grantee)||
      !isDeepStrictEqual(prior.rules,[rule])||prior.validFrom!==approved.validFrom||prior.validUntil!==approved.validUntil)return reject();
  // No overwrite or re-grant of an independently revoked exact grant.
  return true;
 }
 if(!isDeepStrictEqual(read(),approved))return reject();
 publishRightsGrant({ledger,logicalId,version:'1',rightsPolicyRef:registration.rightsPolicyRef,subjectRef:result.originalRef,grantee,rules:[rule],validFrom:approved.validFrom,validUntil:approved.validUntil,grantorPrincipal:owner,
  audit:{eventId:logicalId,occurredAt:now,actor:{type:owner.type,id:owner.principalId},details:{ownerApprovalRef:approved.approvalRef,originalHash:result.originalHash,use:usage}}});
 if(!isDeepStrictEqual(read(),approved))return reject();
 return true;
}
