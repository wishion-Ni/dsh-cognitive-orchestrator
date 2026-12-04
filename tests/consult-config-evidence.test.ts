import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,lstatSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {verifyConfigurationEvidence} from '../src/consult/config-evidence.ts';
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
test('metadata-only configuration evidence detects changes and cannot inspect arbitrary files',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));
  try{
    const path=join(root,'settings.json');writeFileSync(path,'inert configuration');const s=lstatSync(path);
    const evidence={version:1,entries:[{path,exists:true,size:s.size,mtimeMs:s.mtimeMs,ctimeMs:s.ctimeMs}]};
    assert.equal(verifyConfigurationEvidence(evidence,[root],hash(evidence)),true);
    assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash('other')),/denied/);
    const bad={version:1,entries:[{...evidence.entries[0],path:join(root,'credentials.json')}]};
    assert.throws(()=>verifyConfigurationEvidence(bad,[root],hash(bad)),/denied/);
    const absent={version:1,entries:[{path:join(root,'hooks'),exists:false,size:null,mtimeMs:null,ctimeMs:null}]};
    assert.equal(verifyConfigurationEvidence(absent,[root],hash(absent)),true);
    mkdirSync(join(root,'hooks'));assert.throws(()=>verifyConfigurationEvidence(absent,[root],hash(absent)),/denied/);
    writeFileSync(path,'changed inert configuration');assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash(evidence)),/denied/);
  }finally{
    const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});
