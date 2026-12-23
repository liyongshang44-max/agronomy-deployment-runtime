import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createReviewedPdfSowingFieldProjectionV2,PDF_SOWING_FIELD_USES_V2} from '../../deploy/adr-pilot-host/reviewed-pdf-sowing-field-projection-v2.mjs';
import {createDynamicPdfCustomerFixtureV1,makeSowingPreviewPdf} from './customer-private-pdf-dynamic-customer.fixture.mjs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {publishRightsGrant} from '../../packages/rights-authority/src/index.mjs';
import {createPrincipal,publishBuiltinRoleAssignment,publishKnowledgeGovernancePolicy,recordAuthorizationDecision,
 authorizeKnowledgeInspection,authorizeKnowledgeQualification} from '../../packages/authorization/src/index.mjs';
import {SOURCE_CONTEXT_FAMILIES,ScientificCompiler,createDeterministicCompilerDefinition} from '../../packages/scientific-compiler/src/index.mjs';
import {SourceFaithfulReviewService,sourceReviewResourceId} from '../../packages/knowledge-registry/src/source-faithful.mjs';
import {ScientificQualificationService,qualificationResourceId} from '../../packages/knowledge-registry/src/qualification.mjs';
import {SourceRegistry} from '../../packages/source-registry/src/index.mjs';

export const scope={tenant_id:'isolated-tenant',project_id:'isolated-project',group_id:'isolated-group',field_id:'isolated-field'};
export const values={region:'NL',crop_code:'CORN',product_type:'GRAIN_MAIZE',variety_name:'AUTHORED-TEST-VARIETY',
 season_start_date:'2041-04-01',season_end_date:'2041-10-01',soil_texture:'HEAVY_CLAY_LOAM',high_drying_and_anchorage_risk:null};
const facts=[
 ['JURISDICTION_ECONOMIC','document.region.country','Region','NL'],
 ['BIOLOGICAL','crop.code','Crop','CORN'],
 ['BIOLOGICAL','document.product.type','Product','GRAIN_MAIZE'],
 ['BIOLOGICAL','document.variety.name','Variety','AUTHORED-TEST-VARIETY'],
 ['MANAGEMENT','document.season.start','Season start','2041-04-01'],
 ['MANAGEMENT','document.season.end','Season end','2041-10-01'],
 ['OPERATIONAL','document.sowing.method','Sowing method','PRECISION_PLANTING'],
 ['ENVIRONMENTAL','document.soil.texture','Soil texture','HEAVY_CLAY_LOAM'],
 ['ENVIRONMENTAL','document.soil.drying.anchorage.risk','High drying and anchorage risk','NOT_APPLICABLE']
];
const USE='CUSTOMER_INTERNAL_TEST_ONLY_SOWING_REFERENCE';
const sourceAssertions=densityKind=>({density:(densityKind==='ESTABLISHED_PLANTS_PER_HA'?'Established plants':'Sown seeds')+
 ' per hectare: 80000 to 84000',depth_cm:'Planting depth: 3 to 5 cm'});
export const original=makeSowingPreviewPdf({titleLines:[...facts.map(f=>f[2]+': '+f[3]),...Object.values(sourceAssertions())]});
export async function createReviewedPdfSowingProjectionFixtureV2(bytes,{real=false,omitContext=false,wrongLocation=false,automatic=false,densityKind='SOWN_SEEDS_PER_HA',
 assertionOverrides=null,uses=PDF_SOWING_FIELD_USES_V2,rightsPurpose=USE,scope:fieldScope=scope,seasonId='isolated-exact-season',actor:managerActor,fieldGrantRef='isolated-field-grant',
 fieldVersionRef='isolated-field-revision-1',seasonVersionRef='isolated-season-revision-1',boundarySha256='a'.repeat(64)}={}){
 const assertions=assertionOverrides??sourceAssertions(densityKind);
 if(!bytes)bytes=automatic?makeSowingPreviewPdf({width:assertionOverrides?1200:612,titleLines:[...facts.map(f=>f[2]+': '+f[3]),...Object.values(assertions)],includeDefaultClaims:false}):!assertionOverrides&&densityKind==='SOWN_SEEDS_PER_HA'?original:makeSowingPreviewPdf({width:assertionOverrides?1200:612,titleLines:[...facts.map(f=>f[2]+': '+f[3]),...Object.values(assertions)]});
 const manager=managerActor??{principalId:'isolated-projection-manager',type:'USER',organizationId:'isolated-org',tenantId:fieldScope.tenant_id};
 const reviewer=createPrincipal({...manager,principalId:'isolated-k03-reviewer'});
 const fx=createDynamicPdfCustomerFixtureV1({original:bytes,real,actor:manager,reviewerActor:reviewer,fieldId:fieldScope.field_id,targetCountry:'NL'});
 const nativeScope={organizationId:manager.organizationId,tenantId:manager.tenantId};
 const clock=()=>Date.parse('2026-08-18T02:00:00.000Z');
 const audit=(eventId,actor)=>({eventId,occurredAt:new Date(clock()).toISOString(),actor:{id:actor.principalId,type:actor.type}});
 const owner={...manager,principalId:'test-rights-owner'},iam={type:'SERVICE_ACCOUNT',principalId:'isolated-test-iam'};
 const approver=createPrincipal({...manager,principalId:'isolated-k04-approver'});
 const receipt=await fx.registrationPort.registerOriginal({actor:manager,sourceSelection:fx.sourceSelection,
  assertCurrent:async()=>{},readBytes:async()=>bytes});
 const saved={
  status:'ACTIVE',usage:USE,principalId:manager.principalId,organizationId:manager.organizationId,
  scope:fieldScope,season_id:seasonId,valid_from:new Date(clock()).toISOString(),valid_until:'2026-08-19T01:00:00.000Z',
  issued_at:new Date(clock()).toISOString(),field_grant_ref:fieldGrantRef,field_version_ref:fieldVersionRef,sowing_method:'PRECISION_PLANTING',
  season_version_ref:seasonVersionRef,boundary_sha256:boundarySha256,jurisdiction:'NL',
  originalRef:receipt.originalRef,rightsPolicyRef:fx.refs.rightsPolicyRef,rightsEvaluator:owner,saved:values
 };
 function project(patch={},actor=manager){
  return fx.state.withTransaction({write:false,run:({ledger,artifactStore})=>createReviewedPdfSowingFieldProjectionV2({testOnly:true,ledger,artifactStore,
   authenticateCustomer:()=>actor,resolveFieldSelection:()=>({...saved,...patch}),dynamicReadback:fx.dynamicReadback,clock}).project({}, {scope:fieldScope,season_id:saved.season_id})});
 }
 function grantRights(){
  fx.state.withTransaction({write:true,run:({ledger})=>publishRightsGrant({ledger,logicalId:'fixture-reviewed-pdf-exact-use-rights',version:'1',
   rightsPolicyRef:fx.refs.rightsPolicyRef,subjectRef:receipt.originalRef,grantorPrincipal:owner,
   grantee:{...nativeScope,principalId:manager.principalId},rules:['READ_FOR_EXTRACTION','EXTRACT_CLAIM','RETAIN_DERIVED'].map(operation=>({
    operation,purposes:[rightsPurpose],jurisdictions:['NL'],obligations:[]})),validFrom:saved.valid_from,validUntil:saved.valid_until,audit:audit('pdf-exact-rights',owner)})});
 }
 function publishTestChains(){
  const ref=receipt.originalRef;
  const hash=text=>sourceContentHash(Buffer.from(text,'utf8'));
  const page=execFileSync('/usr/bin/pdftotext',['-enc','UTF-8','-raw','-f','1','-l','1','-','-'],{input:bytes,encoding:'utf8',timeout:4000,maxBuffer:32000}).replace(/\s+/g,' ').trim();
  const locator=(text,offset=0)=>{
   const start=page.indexOf(text);
   assert.ok(start>=0,text);
   return {kind:'DOCUMENT_COORDINATE',scheme:'PDF_PAGE_TEXT_V1',coordinates:{page:1,evidenceText:text,start:start+offset,
    endExclusive:start+offset+text.length,pageTextHash:hash(page),offsetUnit:'UTF16_CODE_UNIT',normalizer:'PDFTOTEXT_RAW_UTF8_NORM_SPACE_V1'},evidenceHash:hash(text)};
  };
  const context=Object.fromEntries(SOURCE_CONTEXT_FAMILIES.map(f=>[f,{status:'NOT_REPORTED',dimensions:[]}]));
  for(const [family,id,label,value] of (omitContext?facts.slice(0,-1):facts)){
   const entry=context[family];entry.status='REPORTED';
   entry.dimensions.push({semanticHint:id,valueCandidate:value,supportClass:'EXPLICIT_SOURCE',sourceLocator:locator(label+': '+value)});
  }
  return fx.state.withTransaction({write:true,run:({ledger,artifactStore})=>{
   const registry=new SourceRegistry({ledger,artifactStore}),source=ledger.resolve(receipt.sourceRef);
   const def=createDeterministicCompilerDefinition({ledger,logicalId:'test-sowing-pdf-full-evidence',version:'1',
    compilerId:'isolated-authored-page-exact',implementationVersion:'1',configuration:{testOnly:true},audit:audit('def',iam)});
   const compiler=new ScientificCompiler({ledger,sourceRegistry:registry});
   const compiled=compiler.materializeCompilationProposal({compilationLogicalId:'test-sowing-pdf-full-evidence',version:'1',
    sourceArtifactRef:ref,compilerDefinitionRef:def.ref,audit:audit('compile',iam),proposal:{
     claims:Object.entries(assertions).map(([field,assertion])=>({key:field,claimType:'PARAMETER',assertion,
      sourceLocator:locator(assertion,wrongLocation&&field===Object.keys(assertions)[0]?1:0),sourceContext:context}))}});
   function auth(principal,role,resourceId,use,id){
    const assignment=publishBuiltinRoleAssignment({ledger,logicalId:id+'-role',version:'1',principal,role,scope:nativeScope,audit:audit(id+'-role',iam)});
    const policy=publishKnowledgeGovernancePolicy({ledger,logicalId:id+'-policy',version:'1',resourceId,ownership:nativeScope,
     visibilityPolicy:[{principalId:principal.principalId}],qualificationScope:[use?{use}:{use:'*'}],
     deploymentScope:[{organizationId:nativeScope.organizationId}],audit:audit(id+'-policy',iam)});
    const options={principal,policy,roleAssignments:[assignment],authorizationScope:nativeScope};
    const decision=use?authorizeKnowledgeQualification({...options,qualificationTarget:{use}}):authorizeKnowledgeInspection(options);
    return recordAuthorizationDecision({ledger,decision,audit:audit(id+'-auth',iam)}).ref;
   }
   const inspection=auth(reviewer,'AGRONOMY_REVIEWER',sourceReviewResourceId(source.ref),null,'reviewer');
   return Object.fromEntries(Object.entries(uses).map(([field,use],i)=>{
    const reviewed=new SourceFaithfulReviewService({ledger}).reviewCandidate({
     reviewLogicalId:field+'-review',reviewVersion:'1',compilationResultRef:compiled.result.ref,
     claimCandidateRef:compiled.claimCandidates[i].ref,sourceContextCandidateRef:compiled.sourceContextCandidates[i].ref,
     disposition:'ACCEPT_SOURCE_FAITHFUL',contextAdjudication:Object.fromEntries(Object.entries(context).map(([k,v])=>[k,v.dimensions.map(d=>({
      semanticId:d.semanticHint,valueType:'CATEGORY'}))])),reviewPrincipal:reviewer,authorizationDecisionAuditRef:inspection,
     claimLogicalId:field+'-claim',claimVersion:'1',sourceContextLogicalId:field+'-context',sourceContextVersion:'1',audit:audit(field+'-review',reviewer)});
    const approval=auth(approver,'SCIENTIFIC_APPROVER',qualificationResourceId(reviewed.claim.ref,reviewed.sourceContext.ref),use,field+'-approver');
    const service=new ScientificQualificationService({ledger});
    const decision=service.recordQualificationDecision({decisionLogicalId:field+'-qualify',decisionVersion:'1',claimRef:reviewed.claim.ref,
     sourceContextRef:reviewed.sourceContext.ref,disposition:'QUALIFY_USE',qualificationTarget:{use},approverPrincipal:approver,
     authorizationDecisionAuditRef:approval,audit:audit(field+'-qualify',approver)});
    const knowledge=service.publishQualifiedKnowledge({qualifiedKnowledgeLogicalId:field+'-knowledge',qualifiedKnowledgeVersion:'1',
     qualificationDecisionRefs:[decision.ref],audit:audit(field+'-knowledge',approver)});
    return [field,{qualifiedKnowledgeRef:knowledge.ref}];
   }));
  }});
 }
 async function publishAutomaticTestChains(){
  if(!automatic||real)throw Error('AUTOMATIC_TEST_ONLY_AUTHORED_REQUIRED');
  fx.grantPdfExtraction();const assertCurrent=async()=>{},draft=await fx.draftPort.draftClaims({actor:manager,slotId:receipt.slotId,page:1,assertCurrent});
  assert.equal(draft.claimCandidateRefs.length,Object.keys(uses).length);
  assert.equal(draft.productionAuthority,false);assert.equal(draft.scientificUse,'NOT_GRANTED_BY_DRAFT');
  assert.equal(fx.state.counts().records.QualifiedKnowledge,undefined);fx.grantPdfReview();
  const request={actor:reviewer,slotId:receipt.slotId,compilationRef:draft.compilationRef,assertCurrent},list=await fx.reviewerPort.listCandidates(request),accepted={};
  for(const item of list.candidates){const field=Object.keys(uses).find(k=>item.evidenceText===assertions[k]);assert.ok(field);const contextAdjudication={};assert.equal(item.sourceContextEvidence.length,field==='phosphorus'?1:9);for(const x of item.sourceContextEvidence){(contextAdjudication[x.family]??=[]).push({semanticId:x.semanticId,valueType:x.valueType});}
   if(field==='phosphorus'){assert.deepEqual(contextAdjudication,{JURISDICTION_ECONOMIC:[{semanticId:'document.label.market',valueType:'CATEGORY'}]});
    await assert.rejects(fx.reviewerPort.reviewCandidate({...request,claimCandidateRef:item.claimCandidateRef,disposition:'ACCEPT_SOURCE_FAITHFUL',reasonCodes:[]}),{code:'PRIVATE_PDF_REVIEW_EXPLICIT_CONTEXT_ADJUDICATION_REQUIRED'});}
   const outcome=await fx.reviewerPort.reviewCandidate({...request,claimCandidateRef:item.claimCandidateRef,disposition:'ACCEPT_SOURCE_FAITHFUL',reasonCodes:[],contextAdjudication});assert.ok(outcome.claimRef);accepted[field]=outcome;
  }
  assert.equal(fx.state.counts().records.QualifiedKnowledge,undefined);
  // Only the explicitly isolated independent approver grants each exact use.
  return fx.state.withTransaction({write:true,run:({ledger})=>Object.fromEntries(Object.entries(uses).map(([field,use])=>{
   const outcome=accepted[field],claim=ledger.resolve(outcome.claimRef);const sourceContext=ledger.exportSnapshot().records.find(r=>r.ref.kind==='SourceContext'&&r.semanticPayload.claimRef.semanticHash===claim.ref.semanticHash&&r.semanticPayload.sourceFaithfulReviewRef.semanticHash===outcome.reviewRef.semanticHash);assert.ok(sourceContext);
   const id='automatic-test-'+field,assignment=publishBuiltinRoleAssignment({ledger,logicalId:id+'-role',version:'1',principal:approver,role:'SCIENTIFIC_APPROVER',scope:nativeScope,audit:audit(id+'-role',iam)});
   const resourceId=qualificationResourceId(claim.ref,sourceContext.ref),policy=publishKnowledgeGovernancePolicy({ledger,logicalId:id+'-policy',version:'1',resourceId,ownership:nativeScope,visibilityPolicy:[{principalId:approver.principalId}],qualificationScope:[{use}],deploymentScope:[{organizationId:nativeScope.organizationId}],audit:audit(id+'-policy',iam)});
   const auth=recordAuthorizationDecision({ledger,decision:authorizeKnowledgeQualification({principal:approver,policy,roleAssignments:[assignment],authorizationScope:nativeScope,qualificationTarget:{use}}),audit:audit(id+'-auth',iam)});
   const service=new ScientificQualificationService({ledger}),decision=service.recordQualificationDecision({decisionLogicalId:id+'-qualify',decisionVersion:'1',claimRef:claim.ref,sourceContextRef:sourceContext.ref,disposition:'QUALIFY_USE',qualificationTarget:{use},approverPrincipal:approver,authorizationDecisionAuditRef:auth.ref,audit:audit(id+'-review',approver)});
   const knowledge=service.publishQualifiedKnowledge({qualifiedKnowledgeLogicalId:id+'-knowledge',qualifiedKnowledgeVersion:'1',qualificationDecisionRefs:[decision.ref],audit:audit(id+'-knowledge',approver)});return [field,{qualifiedKnowledgeRef:knowledge.ref}];
  }))});
 }
 return {fx,saved,manager,project,grantRights,publishTestChains,publishAutomaticTestChains,originalRef:receipt.originalRef,slotId:receipt.slotId};
}
