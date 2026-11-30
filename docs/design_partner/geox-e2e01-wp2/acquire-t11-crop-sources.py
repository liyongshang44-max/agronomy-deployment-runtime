"""Acquire public original full-text XML and exact evidence locators. No authority mutation."""
import hashlib, json, pathlib, re, sys, urllib.request, urllib.error, xml.etree.ElementTree as ET
ROOT=pathlib.Path(__file__).parent
OUT=pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True,exist_ok=True)
pack=json.loads((ROOT/'t11-crop-candidates.json').read_text())
receipts=[]
# Explicit replay mode, not an automatic fallback or fresh acquisition claim.
prior=pathlib.Path(sys.argv[2]) if len(sys.argv)>2 else None
frozen={'CORN-LAIDIG-2025-01':'8f1aeb98bef683e9bec8ecf5a150559e4680cbd82194a4124cf7ed693b688020','SOY-SCHOVING-2020-01':'87b3cb21420f4d91678e9c4e512c36a864c8356e4ca35ebd45e6c309d58cb964'}
if prior:
    retained=json.loads((prior/'receipts.json').read_text())
    assert retained['status']=='PASS_SOURCE_ACQUISITION_ONLY' and retained['formal_authority_ready'] is False
    assert {r['candidate_id'] for r in retained['results']}==set(frozen)

for c in pack['candidates']:
    url='https://www.ebi.ac.uk/europepmc/webservices/rest/'+c['pmcid']+'/fullTextXML'
    rec={'candidate_id':c['id'],'doi':c['doi'],'source_url':url,'status':'HOLD_ORIGINAL_SOURCE_BYTES','scientific_status':'CANDIDATE_ONLY'}
    try:
        if prior:
            old=next(r for r in retained['results'] if r['candidate_id']==c['id'])
            assert old['doi']==c['doi'] and old['source_url']==url and old['file']==c['pmcid']+'.xml'
            assert old['status']=='SOURCE_BYTES_OBSERVED_NOT_ADMITTED'
            data=(prior/old['file']).read_bytes()
            assert len(data)==old['byte_length'] and hashlib.sha256(data).hexdigest()==old['raw_sha256']==frozen[c['id']]
        else:
            req=urllib.request.Request(url,headers={'User-Agent':'GEOX-source-provenance-review/1.0','Accept':'application/xml'})
            with urllib.request.urlopen(req,timeout=40) as response:
                if response.geturl().split('/')[2] not in ('www.ebi.ac.uk','europepmc.org','www.europepmc.org'): raise ValueError('SOURCE_REDIRECT_NOT_ALLOWED')
                data=response.read(20*1024*1024+1)
        if len(data)>20*1024*1024: raise ValueError('SOURCE_SIZE_LIMIT')
        doc=ET.fromstring(data)
        def tag(n): return n.tag.rsplit('}',1)[-1]
        def txt(n): return ' '.join(' '.join(n.itertext()).split())
        if not any(tag(n)=='article-id' and n.attrib.get('pub-id-type')=='doi' and txt(n).lower()==c['doi'].lower() for n in doc.iter()): raise ValueError('DOI_MISMATCH')
        licenses=[n for n in doc.iter() if tag(n)=='license']
        rights=' '.join(txt(n)+' '+str(n.attrib)+' '+ ' '.join(str(x.attrib) for x in n.iter()) for n in licenses)
        if not re.search(r'creativecommons\.org/licenses/by/4\.0|Creative Commons Attribution 4\.0|Creative Commons Attribution License',rights,re.I): raise ValueError('LICENSE_NOT_VERIFIED')
        locations=[]
        for claim in c['claims']:
            anchor=claim['anchor'].lower()
            matches=[]
            for section in doc.iter():
                if tag(section) not in ('sec','abstract'): continue
                title=next((txt(n) for n in section if tag(n)=='title'),'Abstract' if tag(section)=='abstract' else '')
                for para in section:
                    if tag(para)=='p' and anchor in txt(para).lower():
                        matches.append({'section':title,'section_id':section.attrib.get('id'),'paragraph_id':para.attrib.get('id'),'paragraph_sha256':hashlib.sha256(txt(para).encode()).hexdigest()})
            if not matches: raise ValueError('EVIDENCE_ANCHOR_NOT_FOUND:'+claim['anchor'])
            locations.append({'candidate_locator':claim['locator'],'anchor':claim['anchor'],'matches':matches})
        file=OUT/(c['pmcid']+'.xml'); file.write_bytes(data)
        rec.update(status='SOURCE_BYTES_OBSERVED_NOT_ADMITTED',raw_sha256=hashlib.sha256(data).hexdigest(),byte_length=len(data),media_type='application/xml',file=file.name,locations=locations)
        if prior:
            assert rec==old, 'REPLAY_RECEIPT_MISMATCH'
    except Exception as e:
        rec['error']=str(e)[:240]
    receipts.append(rec)
report={'status':'PASS_SOURCE_ACQUISITION_ONLY' if all(x['status']=='SOURCE_BYTES_OBSERVED_NOT_ADMITTED' for x in receipts) else 'HOLD_SOURCE_ACQUISITION','formal_authority_ready':False,'results':receipts}
(OUT/'receipts.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report,indent=2))
if prior and report['status']=='PASS_SOURCE_ACQUISITION_ONLY':
    print(json.dumps({'status':'PASS_T11_FROZEN_SOURCE_REPLAY','original_run':46221660833,'original_artifact':15294052130,'count':len(receipts),'fresh_acquisition':False,'formal_authority_ready':False}))
sys.exit(0 if report['status']=='PASS_SOURCE_ACQUISITION_ONLY' else 1)
