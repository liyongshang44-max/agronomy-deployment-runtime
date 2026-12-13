// TEST_ONLY source-reference helper. Not a cultivar catalog, qualification or recommendation.
// Facts from the CSAR press announcement of 2026-12-04, page 2 (not its trial tables).
const source = Object.freeze({publisher:'CSAR',edition:2027,published_on:'2026-12-04',url:'https://rassenlijst.info/NL/Persberichten/Persbericht/953/',document_url:'https://rassenlijst.info/ajax_frontoffice/filemanager/files/2026/Persbericht-mais-RL2027.pdf',locator:'page 2: Korrelmaïs en corn cob mix',coverage:'NEWLY_RECOMMENDED_GRAIN_MAIZE_AND_CCM_ONLY'});
const names = Object.freeze(['KWS Tisento','BRV1210B','Amalkeo','Farmtron']);
export function readNlGrainMaizeReferenceV1(input={}) {
  const base={source,test_only:true,field_suitability:'NOT_ESTABLISHED',seed_identity:'NOT_ESTABLISHED',maturity_calibration:'NOT_ESTABLISHED',action_authority:false};
  if(input?.test_only!==true||input.region!=='NL'||input.crop_code!=='CORN'||input.product_type!=='GRAIN_MAIZE'||input.reference_edition!==2027) return {...base,status:'REFERENCE_SCOPE_NOT_APPLICABLE',reference:null};
  if(typeof input.label_name!=='string'||!input.label_name.trim()) return {...base,status:'SEED_LABEL_REQUIRED',reference:null};
  const name=names.find(n=>n===input.label_name);
  if(!name) return {...base,status:'NOT_FOUND_IN_BOUNDED_SOURCE',reference:null};
  return {...base,status:'SOURCE_NAME_MATCH_ONLY',reference:{name,source_category:'GRAIN_MAIZE_AND_CCM',listing:'NEWLY_RECOMMENDED'}};
}
