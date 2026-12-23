// Explicit source lines only; no inference, qualification or scientific calculation.
import {SOURCE_CONTEXT_FAMILIES} from '../../packages/scientific-compiler/src/index.mjs';
import {sourceContentHash} from '../../packages/source-registry/src/index.mjs';
export const explicitSowingContextRevision='RETAINED_PDF_EXPLICIT_SOWING_CONTEXT_V3';
const normalizer='PDFTOTEXT_RAW_UTF8_NORM_SPACE_V1';
export const explicitSowingSourceFields=Object.freeze([
 ['JURISDICTION_ECONOMIC','document.region.country','Region',v=>/^[A-Z]{2}$/.test(v)&&!!new Intl.DisplayNames(['en'],{type:'region',fallback:'none'}).of(v)],
 ['BIOLOGICAL','crop.code','Crop',v=>v==='CORN'],['BIOLOGICAL','document.product.type','Product',v=>v==='GRAIN_MAIZE'],['BIOLOGICAL','document.variety.name','Variety',v=>v.length>0&&v.length<=256&&v===v.trim()],
 ['MANAGEMENT','document.season.start','Season start',isDay],['MANAGEMENT','document.season.end','Season end',isDay],
 ['OPERATIONAL','document.sowing.method','Sowing method',v=>v==='PRECISION_PLANTING'],
 ['ENVIRONMENTAL','document.soil.texture','Soil texture',v=>['HEAVY_CLAY_LOAM','LIGHT_SAND_LOESS'].includes(v)],['ENVIRONMENTAL','document.soil.drying.anchorage.risk','High drying and anchorage risk',v=>['NOT_APPLICABLE','YES','NO'].includes(v)]
]);
function isDay(v){return /^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;}
const hash=t=>sourceContentHash(Buffer.from(t,'utf8'));
export function exactSourceLineLocator(page,{text,lines},line){let offset=0,start=-1;for(const l of lines){if(l===line){if(start!==-1)return null;start=offset;}offset+=l.length+1;}if(start<0||text.slice(start,start+line.length)!==line)return null;return {kind:'DOCUMENT_COORDINATE',scheme:'PDF_PAGE_TEXT_V1',coordinates:{page,evidenceText:line,start,endExclusive:start+line.length,pageTextHash:hash(text),offsetUnit:'UTF16_CODE_UNIT',normalizer},evidenceHash:hash(line)};}
export function explicitSowingSourceContext(pageData){
 const families=Object.fromEntries(SOURCE_CONTEXT_FAMILIES.map(f=>[f,{status:'NOT_REPORTED',dimensions:[]}])) ,values={};
 for(const [family,id,label,validate] of explicitSowingSourceFields){const matching=pageData.lines.filter(x=>x.startsWith(label+': '));if(matching.length!==1)return null;const line=matching[0],value=line.slice(label.length+2),loc=exactSourceLineLocator(1,pageData,line);if(!validate(value)||!loc)return null;values[id]=value;families[family].status='REPORTED';families[family].dimensions.push({semanticHint:id,valueCandidate:value,supportClass:'EXPLICIT_SOURCE',sourceLocator:loc});}
 return {families,region:values['document.region.country'],crop:'MAIZE',titlePageTextHash:hash(pageData.text)};
}
export function explicitSowingParameterClaims(page,pageData,context){const out=[];for(const [key,kind,unit,regex] of [['density','EXPLICIT_PDF_DENSITY','per/ha',/^(Sown seeds|Established plants) per hectare: ([1-9]\d{0,6}) to ([1-9]\d{0,6})$/],['depth_cm','SOWING_DEPTH','cm',/^(Planting depth): (\d{1,2}(?:\.\d{1,2})?) to (\d{1,2}(?:\.\d{1,2})?) cm$/]]){
 const matches=pageData.lines.map(line=>({line,m:regex.exec(line)})).filter(x=>x.m);if(matches.length!==1)continue;
 // Refuse ambiguous density/depth recommendations even when a strict line exists.
 const competing=pageData.lines.filter(line=>key==='density'?/^(?:Sown seeds|Established plants) per hectare:|\b(?:plant population|plant density|sowing rate|seed rate)\b/i.test(line):/\b(?:planting depth|sowing depth)\b/i.test(line));if(competing.length!==1)continue;
 const {line,m}=matches[0],range=[Number(m[2]),Number(m[3])],locator=exactSourceLineLocator(page,pageData,line);if(!locator||range[0]<=0||range[1]<range[0]||range[1]>(key==='density'?1000000:30))continue;
 out.push({key,claimType:'PARAMETER',assertion:line,structured:{quantity:key==='density'?(m[1]==='Sown seeds'?'SOWING_SEED_DENSITY':'ESTABLISHED_PLANT_DENSITY'):kind,unit:key==='density'?(m[1]==='Sown seeds'?'seeds/ha':'plants/ha'):unit,range},sourceLocator:locator,sourceContext:context.families});
 }return {claims:out,pageTextHash:hash(pageData.text)};}
export function explicitSowingContextForReview(families,metadata){const evidence=[],adjudication={};let count=0;for(const [family,record] of Object.entries(families??{})){if(record.status==='NOT_REPORTED'&&record.dimensions?.length===0){adjudication[family]=[];continue;}if(record.status!=='REPORTED'||!Array.isArray(record.dimensions))return {adjudication:null,evidence:[]};adjudication[family]=[];for(const d of record.dimensions){const rule=explicitSowingSourceFields.find(x=>x[0]===family&&x[1]===d.semanticHint),v=d.valueCandidate,loc=d.sourceLocator,c=loc?.coordinates;if(!rule||adjudication[family].some(x=>x.semanticId===rule[1])||typeof v!=='string'||!rule[3](v)||d.supportClass!=='EXPLICIT_SOURCE'||loc?.kind!=='DOCUMENT_COORDINATE'||loc.scheme!=='PDF_PAGE_TEXT_V1'||c?.page!==1||c.evidenceText!==rule[2]+': '+v||!Number.isSafeInteger(c.start)||c.start<0||c.endExclusive!==c.start+c.evidenceText.length||c.normalizer!==normalizer||c.offsetUnit!=='UTF16_CODE_UNIT'||c.pageTextHash!==metadata.titlePageTextHash||hash(c.evidenceText)!==loc.evidenceHash)return {adjudication:null,evidence:[]};adjudication[family].push({semanticId:rule[1],valueType:'CATEGORY'});evidence.push({family,value:v,semanticId:rule[1],valueType:'CATEGORY',page:1,evidenceText:c.evidenceText,evidenceHash:loc.evidenceHash,pageTextHash:c.pageTextHash});count++;}}
 return count===explicitSowingSourceFields.length?{adjudication,evidence}:{adjudication:null,evidence:[]};}
