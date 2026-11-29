"""Acquire public original full-text XML and exact evidence locators. No authority mutation."""
import hashlib, json, pathlib, re, sys, urllib.request, urllib.error, xml.etree.ElementTree as ET
ROOT=pathlib.Path(__file__).parent
OUT=pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True,exist_ok=True)
pack=json.loads((ROOT/'t11-crop-candidates.json').read_text())
receipts=[]
for c in pack['candidates']:
    url='https://www.ebi.ac.uk/europepmc/webservices/rest/'+c['pmcid']+'/fullTextXML'
    rec={'candidate_id':c['id'],'doi':c['doi'],'source_url':url,'status':'HOLD_ORIGINAL_SOURCE_BYTES','scientific_status':'CANDIDATE_ONLY'}
    try:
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
    except Exception as e:
        rec['error']=str(e)[:240]
    receipts.append(rec)
report={'status':'PASS_SOURCE_ACQUISITION_ONLY' if all(x['status']=='SOURCE_BYTES_OBSERVED_NOT_ADMITTED' for x in receipts) else 'HOLD_SOURCE_ACQUISITION','formal_authority_ready':False,'results':receipts}
(OUT/'receipts.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report,indent=2))
sys.exit(0 if report['status']=='PASS_SOURCE_ACQUISITION_ONLY' else 1)
