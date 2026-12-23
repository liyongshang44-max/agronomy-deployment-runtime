// Same-origin isolated review UI. Identity/roles are supplied by the existing
// authenticated reviewer host. No credential input, storage, or role issuance.
const api='/test-only/customer-sources/private-pdf/reviewer/';
const sessionGateway=false;
const $=id=>document.getElementById(id),make=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
const status=text=>{$('status').textContent=text;};
let generation=0,slot=null,compiled=null,busy=false;
const clear=id=>{$(id).replaceChildren();$(id).hidden=true;};
const btn=(text,fn,primary=false)=>{const b=make('button',text);b.type='button';if(primary)b.className='primary';b.onclick=fn;return b;};
const same=(a,b)=>a&&b&&a.kind===b.kind&&a.logicalId===b.logicalId&&a.version===b.version&&a.semanticHash===b.semanticHash;
const ref=(value,kind)=>value&&value.kind===kind&&typeof value.logicalId==='string'&&typeof value.version==='string'&&/^sha256:[a-f0-9]{64}$/.test(value.semanticHash);
async function sessionCsrf(){
 const session=await fetch('/api/session',{credentials:'same-origin',cache:'no-store',redirect:'error'});
 const current=session.ok?await session.json():null;
 if(current?.authenticated!==true||typeof current.csrf!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(current.csrf))throw Error('当前审核授权不可用。');
 return current.csrf;
}
async function request(path,body){
 const headers={'content-type':'application/json'};
 if(sessionGateway){
  headers['x-fdw-csrf']=await sessionCsrf();headers['idempotency-key']=crypto.randomUUID();
 }
 const r=await fetch(api+path,{method:'POST',credentials:'same-origin',cache:'no-store',headers,body:JSON.stringify(body)});if(!r.ok)throw Error(r.status===401||r.status===403||r.status===404?'当前审核授权不可用。':'未能确认审核状态，请重新读取。');return r.json();}
function unavailable(e){generation++;slot=null;compiled=null;busy=false;for(const id of ['sources','versions','candidates'])clear(id);status(e.message??'暂不能读取独立审核。');}
async function listOriginals(){if(busy)return;const current=++generation;slot=null;compiled=null;for(const id of ['sources','versions','candidates'])clear(id);busy=true;status('正在读取有权审核的原件。');try{const res=await request('originals',{});if(current!==generation)return;const rows=Array.isArray(res)?res:res.originals;if(!Array.isArray(rows)||rows.length>64||!rows.every(x=>/^private-pdf-[a-f0-9]{64}$/.test(x?.slotId)&&/^sha256:[a-f0-9]{64}$/.test(x.originalHash)))throw Error('原件列表未确认。');const target=$('sources');target.hidden=false;target.append(make('h2','有权审核的原件'));rows.forEach((row,i)=>target.append(btn((row.displayName??row.display_name??'PDF 原件 '+(i+1))+' · '+(row.byteLength??'待核对')+' 字节',()=>void listVersions(row),true)));status(rows.length?'请选择一个原件。':'当前授权范围内没有可审核的原件。');}catch(e){if(current===generation)unavailable(e);}finally{if(current===generation)busy=false;}}
async function listVersions(row){if(busy)return;const current=++generation;slot=row;compiled=null;clear('versions');clear('candidates');busy=true;status('正在读取精确候选版本。');try{const r=await request('compilations',{slotId:row.slotId});if(current!==generation)return;if(r?.slotId!==row.slotId||r.originalHash!==row.originalHash||r.productionAuthority!==false||!Array.isArray(r.versions)||r.versions.length>32||!r.versions.every(v=>ref(v.compilationRef,'ScientificCompilationResult')&&Number.isSafeInteger(v.pendingCount)&&Number.isSafeInteger(v.candidateCount)&&v.pendingCount>=0&&v.pendingCount<=v.candidateCount))throw Error('候选版本未确认。');const target=$('versions');target.hidden=false;target.append(make('h2','候选版本（请选择，不自动采用最新版）'));r.versions.forEach((v,i)=>target.append(btn('版本 '+(i+1)+' · '+v.pendingCount+' 条待审核 / '+v.candidateCount+' 条候选 · '+v.compilationRef.semanticHash.slice(7,15),()=>void listCandidates(v.compilationRef),true)));status(r.versions.length?'请选择精确候选版本。':'该原件尚无可审核候选。');}catch(e){if(current===generation)unavailable(e);}finally{if(current===generation)busy=false;}}
async function listCandidates(version){if(busy||!slot)return;const current=++generation;compiled=version;clear('candidates');busy=true;status('正在读取原文及独立审核状态。');try{const r=await request('candidates',{slotId:slot.slotId,compilationRef:version});if(current!==generation)return;if(!same(r?.compilationRef,version)||r.originalHash!==slot.originalHash||r.productionAuthority!==false||!Array.isArray(r.candidates)||r.candidates.length>2||!r.candidates.every(x=>ref(x.claimCandidateRef,'ClaimCandidate')&&Number.isSafeInteger(x.page)&&x.page>0&&typeof x.evidenceText==='string'&&['PENDING_INDEPENDENT_REVIEW','ACCEPT_SOURCE_FAITHFUL','REJECT_SOURCE_FAITHFUL'].includes(x.disposition)))throw Error('候选原文未确认。');const target=$('candidates');target.hidden=false;target.append(make('h2','原文及候选'));for(const item of r.candidates)renderCandidate(target,item,r.targetDisposition);status('独立核对原文及所报告的上下文。');}catch(e){if(current===generation)unavailable(e);}finally{if(current===generation)busy=false;}}
function renderCandidate(parent,candidate,targetDisposition){const card=make('article');const title=make('h3','原件第 '+candidate.page+' 页');card.append(title,make('blockquote',candidate.evidenceText));const trace=make('details');trace.append(make('summary','技术追溯'),make('p','摘录摘要 '+candidate.evidenceHash),make('p','原件页摘要 '+candidate.pageTextHash));card.append(trace);if(targetDisposition==='OUTSIDE_SOURCE_COUNTRY_HINT_NOT_APPLIED')card.append(make('p','地区线索不匹配目标田块。仅审核原文忠实性，不能据此采用。'));const mapping={},checks=[];for(const x of candidate.sourceContextEvidence??[]){const semantic=typeof x.semanticId==='string'&&/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(x.semanticId)&&x.valueType==='CATEGORY'?x.semanticId:x.family==='BIOLOGICAL'?'crop.code':x.family==='JURISDICTION_ECONOMIC'?'document.region.country':null;card.append(make('p','原件第 '+x.page+' 页 · '+x.evidenceText+'（所报告值：'+x.value+'）'));if(!semantic)continue;const label=make('label'),check=make('input');check.type='checkbox';check.disabled=candidate.disposition!=='PENDING_INDEPENDENT_REVIEW';label.append(check,document.createTextNode(' 独立确认上述原文背景与该候选一致'));card.append(label);checks.push({check,family:x.family,semantic});}const state=make('p',candidate.disposition==='PENDING_INDEPENDENT_REVIEW'?'待独立审核':candidate.disposition==='ACCEPT_SOURCE_FAITHFUL'?'原文忠实性已接受；未取得科学应用资格':'原文忠实性已拒绝');state.className='status';card.append(state);if(candidate.disposition==='PENDING_INDEPENDENT_REVIEW'){const reason=make('select');reason.setAttribute('aria-label','拒绝原因');for(const [value,text] of [['','请选择拒绝原因'],['SOURCE_CONTEXT_INCOMPLETE','原文背景缺失'],['SOURCE_EXCERPT_INACCURATE','摘录不准确'],['OTHER_REVIEW_REQUIRED','其他问题需核对']]){const o=make('option',text);o.value=value;reason.append(o);}const accept=btn('接受原文忠实性',()=>{if(checks.some(x=>!x.check.checked)){status('请逐项明确审核已报告的原文背景。');return;}for(const x of checks)(mapping[x.family]??=[]).push({semanticId:x.semantic,valueType:'CATEGORY'});void submit(candidate,'ACCEPT_SOURCE_FAITHFUL',[],mapping);},true);const reject=btn('拒绝',()=>{if(!reason.value){status('请选择拒绝原因。');return;}void submit(candidate,'REJECT_SOURCE_FAITHFUL',[reason.value],{});});card.append(accept,reason,reject);}parent.append(card);}
async function submit(candidate,disposition,reasonCodes,contextAdjudication){if(busy||!slot||!compiled)return;const version=compiled,current=++generation;busy=true;status('正在保存独立审核决定。');try{const r=await request('decision',{slotId:slot.slotId,compilationRef:version,claimCandidateRef:candidate.claimCandidateRef,disposition,reasonCodes,contextAdjudication});if(current!==generation)return;if(r.productionAuthority!==false||r.disposition!==disposition||!ref(r.reviewRef,'SourceFaithfulReviewDecision'))throw Error('审核未确认，请重新核对。');busy=false;await listCandidates(version);}catch(e){if(current===generation)unavailable(e);}finally{if(current===generation)busy=false;}}
if(sessionGateway){
 const logout=$('logout');logout.hidden=false;
 logout.onclick=async()=>{
  try{
   const csrf=await sessionCsrf();
   const r=await fetch('/auth/logout',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'x-fdw-csrf':csrf}});
   const result=r.ok?await r.json():null;
   if(result?.localSessionCleared!==true)throw Error('退出未确认，请重新尝试。');
   unavailable(Error('已退出审核。'));
   $('refresh').disabled=true;logout.disabled=true;
   const end=new URL(result.endSessionUrl);
   if(end.origin==='https://auth.fdw.localhost:18443'&&end.pathname==='/realms/fdw-local/protocol/openid-connect/logout'&&end.searchParams.get('post_logout_redirect_uri')===location.origin+'/auth/logged-out')location.assign(end.toString());
  }catch(e){unavailable(e);}
 };
}
$('refresh').onclick=()=>void listOriginals();void listOriginals();
