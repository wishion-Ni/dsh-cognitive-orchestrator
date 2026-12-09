import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';

test('actual DSH Loader composes SELF-006 daily, coop and telemetry bundles',{skip:!process.env.DCO_TEST_DSH},()=>{
  const exe=realpathSync(process.env.DCO_TEST_DSH!);
  const root=mkdtempSync(join(tmpdir(),'dco-telemetry-loader-'));
  const guard=resolve('tests/dsh-offline/network-guard.cjs'),host=resolve('tests/dsh-offline/telemetry-loader.cjs');
  const env={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:root,USERPROFILE:root,
    APPDATA:root,LOCALAPPDATA:root,TEMP:root,TMP:root,DSH_HOME:root,ELECTRON_RUN_AS_NODE:'1',
    DCO_ASAR_ROOT:join(dirname(exe),'resources','app.asar','dsh'),DCO_R7_SYNTHETIC_CHILD:'1'};
  try{
    const result=spawnSync(exe,['--expose-internals','--require',guard,host],{cwd:process.cwd(),env,encoding:'utf8',
      timeout:60000,windowsHide:true,maxBuffer:262144,shell:false});
    assert.equal(result.status,0,result.stderr||result.stdout);
    const output=JSON.parse(result.stdout.trim());
    assert.equal(output.skipped,0);
    assert.deepEqual(output.layers.map((layer:any)=>layer.name),['@dco/dsh-daily','@dco/dsh-coop','@dco/dsh-telemetry']);
    for(const name of ['dco-daily','dco-coop','dco-telemetry'])assert.ok(output.links[name].toLowerCase().includes(name));
  }finally{rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:50});}
});
