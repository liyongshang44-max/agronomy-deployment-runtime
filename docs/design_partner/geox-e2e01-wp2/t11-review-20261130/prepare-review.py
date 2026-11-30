"""Review material only: recover exact candidate refs and verify retained evidence paragraphs; no approvals."""
import hashlib,json,pathlib,sys,xml.etree.ElementTree as ET
root=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
matrix=json.loads(pathlib.Path(__file__).with_name('review-matrix.json').read_text())
def find(name):
    hits=list(root.rglob(name));assert len(hits)==1,(name,len(hits));return hits[0]
ledger=json.loads(find('native-candidate-ledger.json').read_text())
index=json.loads(find('central-review-index.json').read_text())
assert index['nativeCount']==18 and index['holdCount']==2 and not index['formalAuthority']
assert len(ledger['records'])>=70
def resolve(ref):
    hits=[r for r in ledger['records'] if r['ref']==ref];assert len(hits)==1;return hits[0]['semanticPayload']
def walk(v):
    if isinstance(v,dict):
        if 'paragraph_sha256' in v: yield v
        for x in v.values():yield from walk(x)
    elif isinstance(v,list):
        for x in v:yield from walk(x)
def norm(n):return ' '.join(' '.join(n.itertext()).split())
def tag(n):return n.tag.rsplit('}',1)[-1]
xml={}
for p in root.rglob('*.xml'):
    data=p.read_bytes();xml[hashlib.sha256(data).hexdigest()]=p
for row in matrix['review']:
    if row['nativeRefs'] is None:continue
    refs={k:v for k,v in row['nativeRefs'].items() if k!='id'}
    expected=next(x for x in index['review'] if x['id']==row['id'])
    assert refs==expected['nativeRefs'],row['id']
    source=resolve(refs['sourceRef']);artifact=resolve(refs['sourceArtifactRef']);claim=resolve(refs['claimCandidateRef']);context=resolve(refs['sourceContextCandidateRef'])
    sha=artifact['contentHash'].split(':',1)[1];path=xml[sha];data=path.read_bytes();assert len(data)==artifact['byteLength']
    doc=ET.fromstring(data);coords=list(walk(claim));assert coords,row['id']
    passages={}
    for n in doc.iter():
        if tag(n)=='p':
            text=norm(n);passages[hashlib.sha256(text.encode()).hexdigest()]=text
    evidence=[]
    for coord in coords:
        digest=coord['paragraph_sha256'];assert digest in passages,(row['id'],digest)
        evidence.append(dict(locator=coord,originalParagraph=passages[digest]))
    row['sourceRecord']=source;row['sourceArtifactHash']=artifact['contentHash'];row['candidateClaim']=claim;row['candidateContext']=context;row['originalEvidence']=evidence
    row['sourceFaithfulness']='REVIEW_REQUIRED_NOT_AUTOMATICALLY_ACCEPTED'
assert sum('originalEvidence' in r for r in matrix['review'])==18
(out/'review-packet.json').write_text(json.dumps(matrix,ensure_ascii=False,indent=2))
md=['# T11 K03 / K04 集中审核材料','仅供内部候选审核，不是正式科学资格。逐条对照原始段落及上下文；不得自动签署。','来源：精确 CI Artifact '+str(matrix['artifact'])]
for r in matrix['review']:
    md += ['## '+r['id']+' '+r['crop'], '建议：'+r['suggestedDisposition'], '原问题：'+r['originalQuestion'], '候选命题：'+r['claimUnderReview'], '支持域：'+r['supportDomain'], '可考虑用途：'+r['proposedBoundedUse'], '禁止外推：'+r['prohibitedExtrapolation'], '缺口：'+r['remaining'], '原生引用及全文段落：见 review-packet.json；K03、K04 真实裁决均留空。']
(out/'review-packet.zh-CN.md').write_text('\n\n'.join(md))
print(json.dumps(dict(status='PASS_T11_CONCENTRATED_REVIEW_PACKET',native=18,hold=2,formalScience=0)))
