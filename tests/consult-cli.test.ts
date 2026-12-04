import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,realpathSync,rmSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';

test('host CLI supports fixed inert consultation and denies other routes',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));
  try{
    const environment={SystemRoot:process.env.SystemRoot??'C:\\Windows',WINDIR:process.env.WINDIR??'C:\\Windows',DCO_CONSULT_INERT_ROOT:root};
    const denied=spawnSync(process.execPath,['--no-warnings','src/consult/cli.ts','consult'],{encoding:'utf8',env:environment,timeout:10000});
    assert.equal(denied.status,0);assert.equal(JSON.parse(denied.stdout).status,'blocked');
    const initialize=spawnSync(process.execPath,['--no-warnings','src/consult/cli.ts','consult-init'],{encoding:'utf8',env:environment,timeout:10000});
    assert.equal(initialize.status,0);assert.equal(JSON.parse(initialize.stdout).status,'blocked');
    const ok=spawnSync(process.execPath,['--no-warnings','src/consult/cli.ts','consult-inert'],{input:JSON.stringify({taskId:'fixture',text:'synthetic'}),encoding:'utf8',env:environment,timeout:10000});
    assert.equal(ok.status,0,ok.stderr);const result=JSON.parse(ok.stdout);assert.equal(result.status,'usable_inert');assert.equal(result.remote,'unknown');assert.equal('content' in result,false);
  }finally{
    assert.equal(lstatSync(root).isSymbolicLink(),false);const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
  }
});
