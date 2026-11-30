"""Exact lexical decimal proof for three existing candidates, not new science or unit conversion."""
import hashlib,json,pathlib,re,sys,xml.etree.ElementTree as ET
frozen=pathlib.Path(sys.argv[1]); successor=pathlib.Path(sys.argv[2]); out=pathlib.Path(sys.argv[3])
def find(root,name):
    hits=list(root.rglob(name));assert len(hits)==1,(name,len(hits));return hits[0]
review=json.loads(find(successor,'scientific-review-findings.json').read_text())
spec={
'C07':{'study.ph_change':('0.8','raised soil pH by 0.8 units')},
'S02':{'study.reported_rmse':('5.61','RMSE of 5.61 days')},
'S07':{'study.initial_ph_water':('4.5','pH (H2O) value of 4.5'),'study.exchangeable_acidity':('2.82','exchangeable acidity of 2.82')}
}
def norm(n):return ' '.join(' '.join(n.itertext()).split())
rows=[]
for row in review['rows']:
    if row['id'] not in spec:continue
    path=frozen/row['artifact_file'];data=path.read_bytes()
    assert 'sha256:'+hashlib.sha256(data).hexdigest()==row['sourceArtifactContentHash']
    doc=ET.fromstring(data)
    paragraphs={hashlib.sha256(norm(p).encode()).hexdigest():norm(p) for p in doc.iter() if p.tag.rsplit('}',1)[-1]=='p'}
    for d in row['dimensions']:
        if d['semanticHint'] not in spec[row['id']]:continue
        lex,anchor=spec[row['id']][d['semanticHint']]
        assert isinstance(d['valueCandidate'],float) and str(d['valueCandidate'])==lex
        paragraph=paragraphs[d['paragraph_sha256']]
        assert anchor in paragraph,(row['id'],d['semanticHint'])
        assert re.fullmatch(r'(?:0|[1-9]\d*)\.\d+',lex)
        rows.append(dict(id=row['id'],semanticHint=d['semanticHint'],oldNumber=d['valueCandidate'],lexicalValue=lex,unit=d['unitCandidate'],paragraph_sha256=d['paragraph_sha256'],sourceArtifactContentHash=row['sourceArtifactContentHash']))
assert len(rows)==4
out.write_text(json.dumps(rows,indent=2))
print(json.dumps(dict(status='PASS_T11_EXACT_DECIMAL_SOURCE_LEXEMES',values=4,affectedQuestions=3)))
