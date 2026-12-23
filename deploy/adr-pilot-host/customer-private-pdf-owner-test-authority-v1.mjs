// Explicit owner-approved, bounded source-faithfulness TEST_ONLY authority.
// Trusted executable hosts supply a verified owner approval and synchronous
// current-approval reader. This module is not an HTTP endpoint or identity
// provider. It cannot create K04 qualification, deployment, or science rights.
import {isDeepStrictEqual} from 'node:util';
import {AuthorityLedger} from '../../packages/provenance/src/index.mjs';
import {SourceRegistry,sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {publishRightsPolicy,publishRightsGrant} from '../../packages/rights-authority/src/index.mjs';
import {publishBuiltinRoleAssignment,publishKnowledgeGovernancePolicy,createPrincipal} from '../../packages/authorization/src/index.mjs';
import {sourceReviewResourceId} from '../../packages/knowledge-registry/src/source-faithful.mjs';
import {sameAuthorityRef} from '../../packages/contracts/src/authority.mjs';
import {openDurableCustomerSourceStateV1} from './customer-source-durable-state.mjs';
import {deriveRegisteredPdfIdentityV1} from './customer-private-pdf-registration-port-v1.mjs';

const fail=code=>Object.assign(Error(code),{code});
const label=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const sha=x=>typeof x==='string'&&/^sha256:[0-9a-f]{64}$/.test(x);
const time=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x;
const scope=(a,b)=>a?.organizationId===b?.organizationId&&a?.tenantId===b?.tenantId;
const actor=(a,b)=>a?.type==='USER'&&a.principalId===b.principalId&&scope(a,b);
const id=(...x)=>sourceContentHash(Buffer.from(JSON.stringify(x))).slice(7);
const purpose='CUSTOMER_PRIVATE_AGRONOMY_SOURCE_ORIGINAL';
const extraction='CUSTOMER_PRIVATE_PDF_PAGE_EXTRACTION_TEST_ONLY';
const review='CUSTOMER_PRIVATE_PDF_SOURCE_FAITHFUL_REVIEW_TEST_ONLY';
const keys=['mode','status','approvalRef','fieldId','sourceSelection','sourceTitle','jurisdiction','originalHash','originLocator','originEvidenceId','rightsEvidenceHash','rightsEvidenceDescription','rightsOwner','manager','reviewer','validFrom','validUntil'];
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));

function checked({authorization,readCurrentAuthorization,clock=Date.now}){
 if(!exact(authorization,keys)||authorization.mode!=='TEST_ONLY'||authorization.status!=='ACTIVE_OWNER_APPROVED_SOURCE_FAITHFUL_TEST_ONLY'||
    ![authorization.approvalRef,authorization.fieldId,authorization.sourceSelection,authorization.jurisdiction,authorization.originEvidenceId].every(label)||
    !sha(authorization.originalHash)||!sha(authorization.rightsEvidenceHash)||typeof authorization.sourceTitle!=='string'||!authorization.sourceTitle.trim()||
    typeof authorization.rightsEvidenceDescription!=='string'||!authorization.rightsEvidenceDescription.trim()||
    typeof authorization.originLocator!=='string'||!/^https:\/\//.test(authorization.originLocator)||!time(authorization.validFrom)||!time(authorization.validUntil)||
    typeof readCurrentAuthorization!=='function'||typeof clock!=='function'||Date.parse(authorization.validUntil)-Date.parse(authorization.validFrom)>48*3600000)throw fail('OWNER_PDF_TEST_AUTHORIZATION_REQUIRED');
 const a=structuredClone(authorization);
 const identities=[a.rightsOwner,a.manager,a.reviewer];
 for(const who of identities){
  const n=createPrincipal(who);
  if(n.type!=='USER'||!label(n.principalId)||!label(n.organizationId)||!label(n.tenantId)||n.programIds.length||!scope(n,a.manager))throw fail('OWNER_PDF_TEST_IDENTITY_SCOPE');
 }
 if(new Set(identities.map(x=>x.principalId)).size!==3)throw fail('OWNER_PDF_TEST_INDEPENDENT_IDENTITIES_REQUIRED');
 const current=()=>{
  try{const now=clock();return Number.isSafeInteger(now)&&Date.parse(a.validFrom)<=now&&now<Date.parse(a.validUntil)&&isDeepStrictEqual(a,readCurrentAuthorization());}catch{return false;}
 };
 if(!current())throw fail('OWNER_PDF_TEST_AUTHORIZATION_NOT_CURRENT');
 return {a,current,clock};
}

// Exact new private checkpoint only. The host must have already authenticated
// the owner and independently checked the actual publisher/rights evidence.
// No artifact is pre-seeded: the ordinary manager must actually upload it.
export function bootstrapOwnerPrivatePdfTestAuthorityV1({testOnly,statePath,authorization,readCurrentAuthorization,originalBytes,rightsEvidenceBytes,clock=Date.now}={}){
 if(testOnly!==true)throw fail('OWNER_PDF_TEST_MODE_REQUIRED');
 const {a,current}=checked({authorization,readCurrentAuthorization,clock});
 // Merely naming a digest does not prove the approved source/license evidence.
 // Independently received exact bytes are verified locally but the PDF itself
 // is not stored here: ordinary manager upload remains the only intake.
 if(!(originalBytes instanceof Uint8Array)||originalBytes.byteLength<5||originalBytes.byteLength>2*1024*1024||
    !Buffer.from(originalBytes).subarray(0,5).equals(Buffer.from('%PDF-'))||sourceContentHash(originalBytes)!==a.originalHash||
    !(rightsEvidenceBytes instanceof Uint8Array)||rightsEvidenceBytes.byteLength<1||rightsEvidenceBytes.byteLength>256*1024||
    sourceContentHash(rightsEvidenceBytes)!==a.rightsEvidenceHash)throw fail('OWNER_PDF_TEST_EXACT_ORIGIN_EVIDENCE_REQUIRED');
 const ledger=new AuthorityLedger(),registry=new SourceRegistry({ledger});
 const ownership={organizationId:a.manager.organizationId,tenantId:a.manager.tenantId},owner=createPrincipal(a.rightsOwner),reviewer=createPrincipal(a.reviewer);
 const namespace='owner-pdf-test-'+id(ownership,a.fieldId,a.approvalRef,a.originalHash).slice(0,32);
 const audit=name=>({eventId:namespace+'-'+name,occurredAt:new Date(clock()).toISOString(),actor:{type:'USER',id:owner.principalId},details:{ownerApprovalRef:a.approvalRef,scope:'PRIVATE_SOURCE_FAITHFUL_TEST_ONLY'}});
 const ensure=()=>{if(!current())throw fail('OWNER_PDF_TEST_AUTHORIZATION_NOT_CURRENT');};
 ensure();
 const source=registry.registerSource({logicalId:namespace+'-source',version:'1',sourceType:'PROTOCOL',title:a.sourceTitle,ownership,
   originLocator:a.originLocator,metadata:{exactOriginalHash:a.originalHash,originEvidenceId:a.originEvidenceId,sourceJurisdiction:a.jurisdiction,privateTestOnly:true},audit:audit('source')});
 const rightsEvidence=registry.registerSource({logicalId:namespace+'-rights-evidence',version:'1',sourceType:'PROTOCOL',title:'Independently checked source-use evidence for '+a.sourceTitle,ownership,originLocator:a.originLocator,
   metadata:{evidenceHash:a.rightsEvidenceHash,description:a.rightsEvidenceDescription,scope:'PRIVATE_SOURCE_FAITHFUL_TEST_ONLY'},audit:audit('rights-evidence')});
 const policy=publishRightsPolicy({ledger,logicalId:namespace+'-rights',version:'1',ownership,ownerPrincipal:owner,
  basis:{class:'LICENSE',evidenceRefs:[rightsEvidence.ref]},audit:audit('rights')});
 function grant(who,rules,name){
  ensure();return publishRightsGrant({ledger,logicalId:namespace+'-'+name,version:'1',rightsPolicyRef:policy.ref,subjectRef:source.ref,grantorPrincipal:owner,
   grantee:{...ownership,principalId:who.principalId},rules:rules.map(([operation,p])=>({operation,purposes:[p],jurisdictions:[a.jurisdiction],obligations:[]})),
   validFrom:a.validFrom,validUntil:a.validUntil,audit:audit(name)}).ref;
 }
 const managerGrantRef=grant(a.manager,[['ACQUIRE',purpose],['RETAIN_FULLTEXT',purpose],['READ_FOR_EXTRACTION',extraction],['EXTRACT_CLAIM',extraction]],'manager-source-use');
 const reviewerReadGrantRef=grant(a.reviewer,[['RETAIN_FULLTEXT',purpose]],'reviewer-source-read');
 const role=publishBuiltinRoleAssignment({ledger,logicalId:namespace+'-reviewer-role',version:'1',principal:reviewer,role:'AGRONOMY_REVIEWER',scope:ownership,audit:audit('reviewer-role')});
 const governance=publishKnowledgeGovernancePolicy({ledger,logicalId:namespace+'-review-policy',version:'1',ownership,resourceId:sourceReviewResourceId(source.ref),
   visibilityPolicy:[{principalId:a.reviewer.principalId}],qualificationScope:[],deploymentScope:[],audit:audit('review-policy')});
 const refs={namespace,sourceRef:source.ref,rightsPolicyRef:policy.ref,rightsEvidenceRef:rightsEvidence.ref,managerGrantRef,reviewerReadGrantRef,roleAssignmentRefs:[role.ref],reviewPolicyRef:governance.ref};
 ensure();
 const state=openDurableCustomerSourceStateV1({statePath,bootstrapLedger:ledger});
 try{state.withTransaction({write:false,run:({ledger:actual})=>{for(const ref of [refs.sourceRef,refs.rightsPolicyRef,refs.rightsEvidenceRef,refs.managerGrantRef,refs.reviewerReadGrantRef,...refs.roleAssignmentRefs,refs.reviewPolicyRef])actual.resolve(ref);}});}
 finally{state.close();}
 return Object.freeze(refs);
}

// Return only bound native authority ports. The current authenticated owner
// approval must be independently reread on every operation. These callbacks
// cannot authorize any second source, other field, or scientific projection.
export function createOwnerPrivatePdfTestAuthorityV1({testOnly,authorization,readCurrentAuthorization,refs,clock=Date.now}={}){
 if(testOnly!==true||!refs?.sourceRef||!refs?.rightsPolicyRef||!refs?.reviewPolicyRef||!Array.isArray(refs.roleAssignmentRefs)||refs.roleAssignmentRefs.length!==1)throw fail('OWNER_PDF_TEST_NATIVE_REFS_REQUIRED');
 const {a,current}=checked({authorization,readCurrentAuthorization,clock});
 const r=structuredClone(refs);
 const ownership={organizationId:a.manager.organizationId,tenantId:a.manager.tenantId};
 const namespace='owner-pdf-test-'+id(ownership,a.fieldId,a.approvalRef,a.originalHash).slice(0,32);
 const exactRef=(ref,kind,name)=>ref?.kind===kind&&ref.logicalId===namespace+'-'+name&&ref.version==='1'&&sha(ref.semanticHash);
 if(r.namespace!==namespace||!exactRef(r.sourceRef,'Source','source')||!exactRef(r.rightsEvidenceRef,'Source','rights-evidence')||
    !exactRef(r.rightsPolicyRef,'RightsPolicy','rights')||!exactRef(r.managerGrantRef,'RightsGrant','manager-source-use')||
    !exactRef(r.reviewerReadGrantRef,'RightsGrant','reviewer-source-read')||
    !exactRef(r.roleAssignmentRefs[0],'RoleAssignment','reviewer-role')||!exactRef(r.reviewPolicyRef,'KnowledgeGovernancePolicy','review-policy'))
  throw fail('OWNER_PDF_TEST_NATIVE_REFS_REQUIRED');
 const base={organizationId:a.manager.organizationId,tenantId:a.manager.tenantId,fieldId:a.fieldId,sourceSelection:a.sourceSelection,sourceRef:r.sourceRef,rightsPolicyRef:r.rightsPolicyRef,
  rightsEvaluator:createPrincipal(a.rightsOwner),status:'ACTIVE',purpose,admissionId:'owner-test-'+id(a.approvalRef,a.originalHash).slice(0,40),jurisdiction:a.jurisdiction,validFrom:a.validFrom,validUntil:a.validUntil};
 const selection=deriveRegisteredPdfIdentityV1({...base,originalHash:a.originalHash});
 const bound=({fieldId,sourceSelection})=>current()&&fieldId===a.fieldId&&sourceSelection===a.sourceSelection;
 const proofBound=input=>bound(input)&&sameAuthorityRef(input.sourceRef,r.sourceRef)&&input.originalHash===a.originalHash;
 const allowedReader=x=>actor(x,a.manager)||actor(x,a.reviewer);
 const authority={
  authenticateCustomer:()=>null,resolveOriginalAdmission:()=>null,resolveSowingSelection:()=>null,resolvePhosphorusSelection:()=>null,
  resolveRegistration(input){return bound(input)&&actor(input.actor,a.manager)&&input.operation==='REGISTER_APPROVED_SOURCE_PDF_ORIGINAL'?{...base,principalId:a.manager.principalId,operation:input.operation,mediaType:'application/pdf',hashAtIntake:true,originMode:'TRUSTED_SOURCE_PROVENANCE'}:null;},
  async verifySourceOriginal(input){return proofBound(input)&&actor(input.actor,a.manager)&&input.mode==='TRUSTED_SOURCE_PROVENANCE'&&sourceContentHash(input.bytes)===a.originalHash?{status:'VERIFIED',mode:input.mode,sourceRef:r.sourceRef,sourceSelection:a.sourceSelection,fieldId:a.fieldId,originalHash:a.originalHash,organizationId:base.organizationId,tenantId:base.tenantId,principalId:a.manager.principalId,authorityId:a.rightsOwner.principalId,evidenceId:a.originEvidenceId,validUntil:a.validUntil}:null;},
  isSourceProofCurrent(input){return proofBound(input)&&actor(input.uploader??input.actor,a.manager)&&(!input.requestingActor||allowedReader(input.requestingActor))&&input.proof?.mode==='TRUSTED_SOURCE_PROVENANCE'&&input.proof.authorityId===a.rightsOwner.principalId&&input.proof.evidenceId===a.originEvidenceId;},
  resolveReadAdmission(input){return bound(input)&&allowedReader(input.actor)&&input.operation==='READ_REGISTERED_SOURCE_PDF_ORIGINAL'?{...base,principalId:input.actor.principalId,operation:input.operation}:null;},
  resolveReviewSelection(input){return current()&&input.fieldId===a.fieldId&&input.slotId===selection.slotId&&actor(input.actor,a.reviewer)?{...base,principalId:a.reviewer.principalId,slotId:selection.slotId,reviewPolicyRef:r.reviewPolicyRef,roleAssignmentRefs:r.roleAssignmentRefs}:null;},
  resolveApprovedArtifactExcerpt(input){return proofBound(input)&&actor(input.actor,a.manager)&&input.slotId===selection.slotId?{status:'ACTIVE_OWNER_APPROVED_SOURCE_FAITHFUL_TEST_ONLY',approvalRef:a.approvalRef,sourceRef:r.sourceRef,rightsPolicyRef:r.rightsPolicyRef,originalRef:input.originalRef,originalHash:a.originalHash,fieldId:a.fieldId,sourceSelection:a.sourceSelection,reviewer:createPrincipal(a.reviewer),reviewPolicyRef:r.reviewPolicyRef,roleAssignmentRefs:r.roleAssignmentRefs,validFrom:a.validFrom,validUntil:a.validUntil}:null;}
 };
 return Object.freeze({mode:'TEST_ONLY',authority:Object.freeze(authority),sourceSelection:a.sourceSelection,slotId:selection.slotId,binding:Object.freeze({approvalRef:a.approvalRef,fieldId:a.fieldId,sourceSelection:a.sourceSelection,originalHash:a.originalHash,managerPrincipalId:a.manager.principalId,reviewerPrincipalId:a.reviewer.principalId,orgId:base.organizationId,tenantId:base.tenantId,managerGrantRef:Object.freeze(structuredClone(r.managerGrantRef))}),current});
}
