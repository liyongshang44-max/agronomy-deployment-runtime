"""Acquire alternative open original JATS sources, exact identity/rights/location or HOLD."""
import concurrent.futures, hashlib, json, pathlib, re, sys, urllib.request, xml.etree.ElementTree as ET, shutil, socket
out=pathlib.Path(sys.argv[1]); out.mkdir(parents=True,exist_ok=True)
rows=json.loads(pathlib.Path(__file__).with_name('remaining-input.json').read_text())
def tag(n): return n.tag.rsplit('}',1)[-1]
def txt(n): return ' '.join(' '.join(n.itertext()).split())
def key(s): return re.sub(r'[^a-z0-9]','',s.casefold())
# Previous successful receipts are an immutable acquisition input, not a new download.
prior_root=pathlib.Path(sys.argv[2])
prior_files=list(prior_root.rglob('remaining-receipts.json'))
assert len(prior_files)==1, 'PREVIOUS_RECEIPT_REQUIRED'
prior_path=prior_files[0]
previous=json.loads(prior_path.read_text())
frozen={
'C02':'b5909361e6a1287ccfa223a7955d9407d97c85afb8cb927b5bc6eeef267613bb',
'C04':'71eace8c7504e8dede1837de376d37cdd491e40397ab3270a886d8cb662b1811',
'C05':'4cc80e31c1d7f9c08f962e5d31ac8b1ac6d3f93e22e9d24f4d58354932c0670c',
'C06':'ddf4224e2674207a9ee31b5235a7a21775440c10c5e7874624c16d9c53d9e6ad',
'C08':'0c8d4c4d513598364f48272a473e49f0404cd1de01b7df8c70b01d9ca316294f',
'S07':'54d8800f7bf12b85a4b1d7057865038b3aabce0d8ca0870a2ff368511c0896ce',
'S10':'ce875b234f8a4e1bdeba69366d3ccd8c28be8b0edc55eb0627e565fc9b710ff6'}
assert {x['id'] for x in previous if x['status']=='SOURCE_AND_LOCATOR_OBSERVED'}==set(frozen)
def get(row):
    if row['id'] in frozen:
        r=next(x for x in previous if x['id']==row['id'])
        assert r['pmcid']==row['pmcid'] and r['file']==row['pmcid']+'.xml'
        assert r['raw_sha256']==frozen[row['id']] and r['license']=='CC-BY-4.0'
        data=(prior_path.parent/r['file']).read_bytes()
        assert len(data)==r['byte_length'] and hashlib.sha256(data).hexdigest()==frozen[row['id']]
        (out/r['file']).write_bytes(data)
        return r
    url='https://www.ebi.ac.uk/europepmc/webservices/rest/'+row['pmcid']+'/fullTextXML'
    r=dict(id=row['id'],pmcid=row['pmcid'],source_url=url,status='HOLD',formalAuthority=False)
    try:
        req=urllib.request.Request(url,headers={'User-Agent':'GEOX-T11-review/1.0','Accept':'application/xml'})
        for attempt in range(2):
            try:
                with urllib.request.urlopen(req,timeout=65) as response:
                    if response.geturl().split('/')[2] not in ('www.ebi.ac.uk','europepmc.org','www.europepmc.org'): raise ValueError('REDIRECT')
                    data=response.read(20*1024*1024+1)
                break
            except (TimeoutError,socket.timeout):
                if attempt: raise
        r['download_attempts']=attempt+1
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
(out/'prior-receipts.json').write_bytes(prior_path.read_bytes())
print(json.dumps(receipts,indent=2))
