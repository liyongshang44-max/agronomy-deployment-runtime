import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {replayAuthorityRecoverySnapshot} from '../../packages/recovery-operations/src/index.mjs';
const dir=process.argv[2],accepted='497964761e4c22e826aa46c9e6ad5378f9c3c1fa';
execFileSync('git',['merge-base','--is-ancestor',accepted,'HEAD']);
const exact=(file,sha)=>{const b=readFileSync(join(dir,file));assert.equal(createHash('sha256').update(b).digest('hex'),sha);return JSON.parse(b);};
const s=exact('owner-adjudicated-candidate-ledger.json','bcd27ded9d9c60ce7a23c404938626a370f0c1783e80ebd24716a2c82f7aeaa1'),r=exact('owner-adjudication-receipt.json','ed2426291f5d5e31c3a107936bc0976c48c9bf1caee54291dcc1892dfb1ca785');
const {ledger}=replayAuthorityRecoverySnapshot(s);
assert.equal(r.formalScience,16);assert.equal(r.ownerCommentId,7276619633);assert.equal(r.releaseAuthorized,false);
for(const row of r.rows.filter(x=>x.k03)){for(const key of ['k03','k04','claim','sourceContext','k03Authorization','k04Authorization'])ledger.resolve(row[key]);if(row.qualifiedKnowledge)ledger.resolve(row.qualifiedKnowledge);}
assert.equal(s.records.filter(x=>x.ref.kind==='QualifiedKnowledge').length,16);
console.log('PASS_T11_FROZEN_OWNER_ADJUDICATION_REPLAY_NO_NEW_DECISION');
