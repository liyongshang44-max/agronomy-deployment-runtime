// Narrow phosphorus composition declaration, not a recommendation or use authority.
import {isDeepStrictEqual} from 'node:util';
import {SOURCE_CONTEXT_FAMILIES} from '../../packages/scientific-compiler/src/index.mjs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
import {exactSourceLineLocator} from './customer-private-pdf-explicit-sowing-context-v3.mjs';
export const phosphorusLabelRevision='RETAINED_PDF_EXPLICIT_PHOSPHORUS_LABEL_V1';
const prefix='Mineral single phosphorus fertilizer label:';
const marketId='document.label.market';
const family='JURISDICTION_ECONOMIC';
const hash=t=>sourceContentHash(Buffer.from(t,'utf8'));

export function parsePhosphorusLabelLine(line){
 const m=/^Mineral single phosphorus fertilizer label: ([^;]+); label version: ([A-Za-z0-9][A-Za-z0-9._:-]{0,127}); market: NL; N: 0%; P2O5: ([0-9]{1,3}(?:\.[0-9]{1,2})?)%; K2O: 0%$/.exec(line);
 if(!m||m[1]!==m[1].trim()||m[1].length>96||!(Number(m[3])>0&&Number(m[3])<=100))return null;
 return {product_label:m[1],label_version:m[2],n_mass_pct:0,p2o5_mass_pct:Number(m[3]),k2o_mass_pct:0};
}

export function proposePhosphorusLabel(page,pageData){
 const labeled=pageData.lines.filter(line=>line.toLowerCase().startsWith(prefix.toLowerCase()));
 if(!labeled.length)return null; // Preserve all prior compiler identities for ordinary sowing/ACIAR documents.
 const [line]=labeled,composition=labeled.length===1?parsePhosphorusLabelLine(line):null;
 const locator=composition?exactSourceLineLocator(page,pageData,line):null;
 const families=Object.fromEntries(SOURCE_CONTEXT_FAMILIES.map(f=>[f,{status:'NOT_REPORTED',dimensions:[]}]));
 if(locator)families[family]={status:'REPORTED',dimensions:[{semanticHint:marketId,valueCandidate:'NL',supportClass:'EXPLICIT_SOURCE',sourceLocator:locator}]};
 return {context:{families,region:locator?'NL':null,crop:null},claims:locator?[{key:'phosphorus-label',claimType:'PARAMETER',assertion:line,
  structured:composition,sourceLocator:locator,sourceContext:families}]:[],pageTextHash:hash(pageData.text)};
}

export function phosphorusLabelContextForReview(families,metadata,claim){
 const denied={adjudication:null,evidence:[]};
 const locator=claim?.sourceLocator,d=families?.[family]?.dimensions?.[0],c=locator?.coordinates;
 const chemistry=parsePhosphorusLabelLine(c?.evidenceText);
 if(!d||families[family].status!=='REPORTED'||families[family].dimensions.length!==1||d.semanticHint!==marketId||
    d.valueCandidate!=='NL'||d.supportClass!=='EXPLICIT_SOURCE'||!isDeepStrictEqual(d.sourceLocator,locator)||
    claim?.claimType!=='PARAMETER'||!chemistry||!isDeepStrictEqual(chemistry,claim.structured)||metadata.documentRegionHint!=='NL'||c.pageTextHash!==metadata.pageTextHash||
    c.normalizer!=='PDFTOTEXT_RAW_UTF8_NORM_SPACE_V1'||c.offsetUnit!=='UTF16_CODE_UNIT')return denied;
 for(const key of SOURCE_CONTEXT_FAMILIES)if(key!==family&&(families[key]?.status!=='NOT_REPORTED'||families[key]?.dimensions?.length!==0))return denied;
 return {adjudication:{[family]:[{semanticId:marketId,valueType:'CATEGORY'}]},
  evidence:[{family,value:'NL',semanticId:marketId,valueType:'CATEGORY',page:c.page,evidenceText:c.evidenceText,
   evidenceHash:locator.evidenceHash,pageTextHash:c.pageTextHash}]};
}
