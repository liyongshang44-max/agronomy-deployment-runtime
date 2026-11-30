"""Acquire alternative open original JATS sources, exact identity/rights/location or HOLD."""
import concurrent.futures, hashlib, json, pathlib, re, sys, urllib.request, xml.etree.ElementTree as ET
out=pathlib.Path(sys.argv[1]); out.mkdir(parents=True,exist_ok=True)
rows=json.loads(pathlib.Path(__file__).with_name('remaining-input.json').read_text())
def tag(n): return n.tag.rsplit('}',1)[-1]
def txt(n): return ' '.join(' '.join(n.itertext()).split())
def key(s): return re.sub(r'[^a-z0-9]','',s.casefold())
def get(row):
    url='https://www.ebi.ac.uk/europepmc/webservices/rest/'+row['pmcid']+'/fullTextXML'
    r=dict(id=row['id'],pmcid=row['pmcid'],source_url=url,status='HOLD',formalAuthority=False)
    try:
        req=urllib.request.Request(url,headers={'User-Agent':'GEOX-T11-review/1.0','Accept':'application/xml'})
        with urllib.request.urlopen(req,timeout=35) as response:
            if response.geturl().split('/')[2] not in ('www.ebi.ac.uk','europepmc.org','www.europepmc.org'): raise ValueError('REDIRECT')
            data=response.read(20*1024*1024+1)
        if len(data)>20*1024*1024: raise ValueError('SIZE')
        root=ET.fromstring(data)
        meta=next(n for n in root.iter() if tag(n)=='article-meta')
        title=next(txt(n) for n in meta.iter() if tag(n)=='article-title')
        if key(title)!=key(row['title']): raise ValueError('TITLE_MISMATCH')
        ids=[txt(n) for n in meta if tag(n)=='article-id' and n.attrib.get('pub-id-type')=='doi']
        if len(ids)!=1 or not re.fullmatch(r'10\.\d{4,9}/\S+',ids[0]): raise ValueError('DOI_REQUIRED')
        licenses=[n for n in meta.iter() if tag(n)=='license']
        rights=' '.join(txt(n)+' '+' '.join(str(x.attrib) for x in n.iter()) for n in licenses)
        if not re.search(r'creativecommons\.org/licenses/by/4\.0(?:/|\b)|Creative Commons Attribution 4\.0',rights,re.I): raise ValueError('EXACT_CC_BY_4_NOT_ESTABLISHED')
        digest=hashlib.sha256(data).hexdigest()
        file=row['pmcid']+'.xml'; (out/file).write_bytes(data)
        r.update(title=title,doi=ids[0],file=file,raw_sha256=digest,byte_length=len(data),license='CC-BY-4.0',license_evidence=rights)
        matches=[]
        for section in root.iter():
            if tag(section) not in ('sec','abstract'): continue
            st=next((txt(n) for n in section if tag(n)=='title'),'Abstract' if tag(section)=='abstract' else '')
            for i,para in enumerate(section):
                if tag(para)=='p' and row['anchor'].casefold() in txt(para).casefold():
                    matches.append(dict(section=st,section_id=section.attrib.get('id'),paragraph_id=para.attrib.get('id'),section_child_index=i,paragraph_sha256=hashlib.sha256(txt(para).encode()).hexdigest()))
        if len(matches)!=1: raise ValueError('LOCATOR_NOT_UNIQUE:'+str(len(matches)))
        r.update(status='SOURCE_AND_LOCATOR_OBSERVED',coordinates=matches)
    except Exception as e: r['error']=str(e)[:200]
    return r
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool: receipts=list(pool.map(get,rows))
(out/'remaining-receipts.json').write_text(json.dumps(receipts,indent=2))
print(json.dumps(receipts,indent=2))
