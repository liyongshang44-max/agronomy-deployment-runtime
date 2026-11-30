"""Read exact archived JATS, no source re-acquisition; article-text attribution only."""
import json,hashlib,sys,pathlib,re,xml.etree.ElementTree as ET
root=pathlib.Path(sys.argv[1]); adjudicated=pathlib.Path(sys.argv[2]);out=pathlib.Path(sys.argv[3])
cfg=json.loads(pathlib.Path(__file__).with_name('release-input.json').read_text())
ledger=json.loads((adjudicated/'owner-adjudicated-candidate-ledger.json').read_text())
receipt=json.loads((adjudicated/'owner-adjudication-receipt.json').read_text())
def resolve(ref):
    hits=[r for r in ledger['records'] if r['ref']==ref];assert len(hits)==1;return hits[0]['semanticPayload']
def tag(n):return n.tag.rsplit('}',1)[-1]
def txt(n):return ' '.join(' '.join(n.itertext()).split())
xml={hashlib.sha256(p.read_bytes()).hexdigest():p for p in root.rglob('*.xml')}
sources={}
for row in receipt['rows']:
    if not row.get('qualifiedKnowledge'):continue
    claim=resolve(row['claim']);artifact=resolve(claim['sourceArtifactRef']);source=resolve(claim['sourceRef'])
    sha=artifact['contentHash'].split(':')[1];path=xml[sha];data=path.read_bytes()
    assert len(data)==artifact['byteLength']
    doc=ET.fromstring(data);meta=next(x for x in doc.iter() if tag(x)=='article-meta')
    doi=next(txt(x) for x in meta if tag(x)=='article-id' and x.attrib.get('pub-id-type')=='doi')
    assert doi==source['bibliographic']['doi']
    lic=[x for x in meta.iter() if tag(x)=='license'];assert lic
    license_text=' '.join(txt(x) for x in lic)
    link_evidence=' '.join(license_text.split())+' '+' '.join(str(n.attrib) for l in lic for n in l.iter())
    assert source['rights']['license']=='CC-BY-4.0'
    assert not re.search(r'creativecommons.org/licenses/by-(?:nc|nd|sa)/|CC BY-NC|CC BY-ND|CC BY-SA',link_evidence,re.I)
    supplemental=None
    if not re.search(r'creativecommons.org/licenses/by/4.0|Creative Commons Attribution 4.0',link_evidence,re.I):
        supplemental=cfg['schovingLicenseEvidence']
        assert doi==supplemental['doi'] and sha==supplemental['sourceSha256'] and 'CC BY' in license_text
        assert supplemental['observedCopyrightLink']=='https://creativecommons.org/licenses/by/4.0/'
    authors=[]
    for group in meta:
        if tag(group)!='contrib-group':continue
        for contrib in group:
            if tag(contrib)!='contrib' or contrib.attrib.get('contrib-type','author')!='author':continue
            name=next((x for x in contrib if tag(x) in ('name','collab')),None)
            if name is not None:authors.append(txt(name))
    assert authors,(doi,'missing authors')
    attribution={'authors':authors,'title':source['title'],'doi':doi,'sourceUrl':'https://doi.org/'+doi,'licenseUrl':'https://creativecommons.org/licenses/by/4.0/','copyrightNotices':[txt(x) for x in meta.iter() if tag(x) in ('copyright-statement','copyright-holder','copyright-year')],'licenseNotice':license_text,'adaptationNotice':'GEOX scientific claim is a bounded paraphrase/adaptation, not endorsement. No third-party figures, datasets or model rights inferred.','publisherEvidence':supplemental}
    sources[sha]={'sourceRef':claim['sourceRef'],'artifactRef':claim['sourceArtifactRef'],'contentHash':artifact['contentHash'],'attribution':attribution,'qualifiedIds':sources.get(sha,{}).get('qualifiedIds',[])+[row['id']]}
assert len(sources)==10
assert sum(len(x['qualifiedIds']) for x in sources.values())==16
out.write_text(json.dumps(list(sources.values()),ensure_ascii=False,indent=2))
print('PASS_T11_EXACT_LICENSE_AND_ATTRIBUTION_10_SOURCES')
