import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {verifyOfficialExecutable} from '../src/consult/official-identity.ts';

test('nonofficial executable paths and a harmless fake binary cannot pass identity verification',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));
  try{
    assert.throws(()=>verifyOfficialExecutable('claude.exe'),/denied/);
    const fake=join(root,'claude.exe');writeFileSync(fake,'inert test file');
    assert.throws(()=>verifyOfficialExecutable(fake),/denied/);
  }finally{
    const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});
