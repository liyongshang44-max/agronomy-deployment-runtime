"""Locate additional review claims in the exact retained JATS bytes; no network or authority writes."""
import hashlib, json, pathlib, sys, xml.etree.ElementTree as ET
base=pathlib.Path(sys.argv[1]); out=pathlib.Path(sys.argv[2])
extra=json.loads(pathlib.Path(__file__).with_name('supplemental-input.json').read_text())
receipt=json.loads((base/'receipts.json').read_text())
frozen={'CORN-LAIDIG-2025-01':'8f1aeb98bef683e9bec8ecf5a150559e4680cbd82194a4124cf7ed693b688020','SOY-SCHOVING-2020-01':'87b3cb21420f4d91678e9c4e512c36a864c8356e4ca35ebd45e6c309d58cb964'}
def tag(n): return n.tag.rsplit('}',1)[-1]
def norm(n): return ' '.join(' '.join(n.itertext()).split())
rows=[]
for claim in extra:
    r=next(x for x in receipt['results'] if x['candidate_id']==claim['sourceCandidate'])
    data=(base/r['file']).read_bytes()
    assert hashlib.sha256(data).hexdigest()==r['raw_sha256']==frozen[claim['sourceCandidate']]
    root=ET.fromstring(data)
    coords=[]
    for anchor in claim['anchors']:
        matches=[]
        for section in root.iter():
            if tag(section) not in ('sec','abstract'): continue
            title=next((norm(n) for n in section if tag(n)=='title'),'Abstract' if tag(section)=='abstract' else '')
            for i,para in enumerate(section):
                if tag(para)=='p' and anchor.casefold() in norm(para).casefold():
                    matches.append(dict(section=title,section_id=section.attrib.get('id'),paragraph_id=para.attrib.get('id'),section_child_index=i,paragraph_sha256=hashlib.sha256(norm(para).encode()).hexdigest()))
        if len(matches)!=1: break
        coords.append(dict(anchor=anchor,match=matches[0]))
    rows.append(dict(id=claim['id'],sourceCandidate=claim['sourceCandidate'],source_sha256=r['raw_sha256'],coordinates=coords if len(coords)==len(claim['anchors']) else [],status='LOCATED' if len(coords)==len(claim['anchors']) else 'HOLD_LOCATOR_NOT_UNIQUE'))
out.write_text(json.dumps(rows,indent=2))
print(json.dumps(rows,indent=2))
