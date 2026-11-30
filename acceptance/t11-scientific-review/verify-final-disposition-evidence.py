"""Validate exact source passages for the two accepted disposition changes, no external fetch."""
import hashlib,json,pathlib,sys,xml.etree.ElementTree as ET
root=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2])
policy=json.loads(pathlib.Path(__file__).with_name('bounded-qualification-input.json').read_text())
def norm(n):return ' '.join(' '.join(n.itertext()).split())
def scan(p):
    raw=p.read_bytes();doc=ET.fromstring(raw)
    return hashlib.sha256(raw).hexdigest(),{hashlib.sha256(norm(n).encode()).hexdigest():norm(n) for n in doc.iter() if n.tag.rsplit('}',1)[-1]=='p'}
result={}
for id,pmcid,expected in [('C02','PMC9037294','b5909361e6a1287ccfa223a7955d9407d97c85afb8cb927b5bc6eeef267613bb'),('S10','PMC9959684','ce875b234f8a4e1bdeba69366d3ccd8c28be8b0edc55eb0627e565fc9b710ff6')]:
    files=list(root.rglob(pmcid+'.xml'));assert len(files)==1
    sha,ps=scan(files[0]);assert sha==expected
    p=next(x for x in policy['proposals'] if x['id']==id)
    if id=='C02':
        for e in p['evidence']:assert e['reportedPeriod'] in ps[e['paragraph_sha256']]
    else:
        e=p['sourceContextCorrection'];assert 'data on protein content was not available for GÜL' in ps[e['paragraph_sha256']]
    result[id]={'sourceArtifactContentHash':'sha256:'+sha,'artifact_file':str(files[0].relative_to(root))}
out.write_text(json.dumps(result,ensure_ascii=False))
print('PASS_T11_C02_S10_EXACT_SOURCE_DELTA')
