import assert from 'node:assert/strict';
import {readNlGrainMaizeReferenceV1 as read} from './nl-grain-maize-reference-v1.mjs';
const input={test_only:true,region:'NL',crop_code:'CORN',product_type:'GRAIN_MAIZE',reference_edition:2027};
const cases=['KWS Tisento','BRV1210B','Amalkeo','Farmtron'].map(label_name=>read({...input,label_name}));
for(const c of cases){assert.equal(c.status,'SOURCE_NAME_MATCH_ONLY');assert.equal(c.field_suitability,'NOT_ESTABLISHED');assert.equal(c.seed_identity,'NOT_ESTABLISHED');assert.equal(c.action_authority,false);}
assert.equal(read(input).status,'SEED_LABEL_REQUIRED');
assert.equal(read({...input,label_name:'KWS-Tisento'}).status,'NOT_FOUND_IN_BOUNDED_SOURCE');
assert.equal(read({...input,label_name:'unknown'}).status,'NOT_FOUND_IN_BOUNDED_SOURCE');
assert.equal(read({...input,label_name:'BRV1210B',region:'US-DE'}).status,'REFERENCE_SCOPE_NOT_APPLICABLE');
assert.equal(read({...input,label_name:'BRV1210B',product_type:'SILAGE_MAIZE'}).status,'REFERENCE_SCOPE_NOT_APPLICABLE');
assert.equal(read({...input,label_name:'BRV1210B',reference_edition:2026}).status,'REFERENCE_SCOPE_NOT_APPLICABLE');
assert.equal(read({...input,label_name:'BRV1210B',test_only:false}).status,'REFERENCE_SCOPE_NOT_APPLICABLE');
console.log(JSON.stringify({node:process.version,test_only:true,actual_field_input:false,assertions:'PASS',cases},null,2));
