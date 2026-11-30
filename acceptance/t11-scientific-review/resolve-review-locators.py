"""Resolve reviewer-selected exact paragraph hashes from accepted JATS artifact. No external fetch."""
import json, hashlib, pathlib, sys, xml.etree.ElementTree as ET
root=pathlib.Path(sys.argv[1]); out=pathlib.Path(sys.argv[2])
spec=json.loads(pathlib.Path(__file__).with_name('review-findings.json').read_text())
def find(n):
    p=list(root.rglob(n)); assert len(p)==1,(n,len(p)); return p[0]
ledger=json.loads(find('native-candidate-ledger.json').read_text())
index=json.loads(find('central-review-index.json').read_text())
assert index['nativeCount']==18 and index['holdCount']==2
def tag(n):return n.tag.rsplit('}',1)[-1]
def txt(n):return ' '.join(' '.join(n.itertext()).split())
xml={hashlib.sha256(p.read_bytes()).hexdigest():p for p in root.rglob('*.xml')}
def resolve(ref):
    m=[r for r in ledger['records'] if r['ref']==ref];assert len(m)==1;return m[0]['semanticPayload']
for row in spec['rows']:
    if row.get('predecessorRefs') is None: continue
    old=next(x for x in index['review'] if x['id']==row['id'])
    assert row['predecessorRefs']==old['nativeRefs']
    artifact=resolve(row['predecessorRefs']['sourceArtifactRef'])
    path=xml[artifact['contentHash'].split(':')[1]]
    assert path.stat().st_size==artifact['byteLength']
    doc=ET.fromstring(path.read_bytes())
    coords={}
    for sec in doc.iter():
        if tag(sec) not in ('sec','abstract'):continue
        title=next((txt(n) for n in sec if tag(n)=='title'),'Abstract')
        for i,p in enumerate(sec):
            if tag(p)!='p':continue
            digest=hashlib.sha256(txt(p).encode()).hexdigest()
            coords.setdefault(digest,[]).append(dict(section=title,section_id=sec.attrib.get('id'),paragraph_id=p.attrib.get('id'),section_child_index=i,paragraph_sha256=digest))
    for d in row['dimensions']:
        match=coords[d['paragraph_sha256']];assert len(match)==1,(row['id'],d['paragraph_sha256'],len(match))
        d['sourceLocator']=dict(kind='DOCUMENT_COORDINATE',scheme='JATS_PARAGRAPH_HASH_V1',coordinates=match[0])
    row['artifact_file']=str(path.relative_to(root))
    row['sourceArtifactContentHash']=artifact['contentHash']
out.write_text(json.dumps(spec,ensure_ascii=False,indent=2))
print(json.dumps(dict(status='PASS_T11_REVIEW_SELECTED_EVIDENCE_LOCATORS',rows=18)))
