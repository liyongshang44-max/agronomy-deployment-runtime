// Narrow title-evidence vocabulary shared by the TEST_ONLY K02 draft and K03 reviewer.
// English ISO 3166-1 alpha-2 names only; never infers a country from a substring,
// an abbreviation, a map, or the plan's configured target.
const names=new Map();
try{
 const intl=new Intl.DisplayNames('en',{type:'region',style:'long',fallback:'none'});
 const regions='AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
 for(const code of regions){
  const name=intl.of(code);
  if(!name)continue;
  const key=fold(name);
  names.set(key,names.has(key)?null:code); // An ambiguous exact display name remains unknown.
 }
}catch{names.clear();}
function fold(value){return value.normalize('NFC').replace(/\s+/g,' ').trim().toLowerCase();}
export function supportedCropFromTitleEvidence(evidence){
 return typeof evidence==='string'&&/^(?:maize|corn)$/i.test(evidence)?'MAIZE':null;
}
export function documentCountryFromTitleEvidence(evidence){
 if(typeof evidence!=='string'||evidence.length>160)return null;
 const name=/^A Guide to Upland Production in (.+)$/i.exec(evidence)?.[1];
 return name?names.get(fold(name))??null:null;
}
export function parseControlledPdfTitle(lines){
 const cropEvidence=/^Field Crop Manual:\s*(Maize|Corn)$/i.exec(lines[0]??'')?.[1];
 const crop=supportedCropFromTitleEvidence(cropEvidence);
 if(!crop)return {crop:null,cropEvidence:null,region:null,regionEvidence:null};
 const region=documentCountryFromTitleEvidence(lines[1]);
 return {crop,cropEvidence,region,regionEvidence:region?lines[1]:null};
}
