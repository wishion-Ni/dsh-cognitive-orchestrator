import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';

test('three actual SELF-006 bundles compose under native DSH with skill, consultation and stats',{skip:!process.env.DCO_TEST_DSH},()=>{
  const exe=realpathSync(process.env.DCO_TEST_DSH!);
  const root=mkdtempSync(join(tmpdir(),'dco-telemetry-unified-'));
  const guard=resolve('tests/dsh-offline/network-guard.cjs'),host=resolve('tests/dsh-offline/telemetry-unified.cjs');
  const env={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:root,USERPROFILE:root,
    APPDATA:root,LOCALAPPDATA:root,TEMP:root,TMP:root,DSH_HOME:root,ELECTRON_RUN_AS_NODE:'1',
    DCO_ASAR_ROOT:join(dirname(exe),'resources','app.asar','dsh'),DCO_R7_SYNTHETIC_CHILD:'1',
    DCO_TELEMETRY_ROOT:join(root,'telemetry')};
  try{
    const result=spawnSync(exe,['--expose-internals','--require',guard,host],{cwd:process.cwd(),env,encoding:'utf8',
      timeout:90000,windowsHide:true,maxBuffer:524288,shell:false});
    assert.equal(result.status,0,result.stderr||result.stdout);
    const lines=result.stdout.trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
    assert.equal(lines.length,3);
    const approve=lines.find(line=>line.mode==='approve'),reject=lines.find(line=>line.mode==='reject'),fast=lines.find(line=>line.mode==='fast');
    assert.equal(approve.backendCalls,1);assert.equal(approve.asked,1);assert.ok(approve.toolEvents>0);
    assert.match(approve.stats,/completed=1/);assert.match(approve.stats,/latest consultation: proposal=dco-coop-/);
    assert.equal(reject.backendCalls,0);assert.equal(reject.asked,1);assert.match(reject.stats,/declined=1/);
    assert.equal(fast.backendCalls,0);assert.equal(fast.asked,0);assert.match(fast.stats,/observed turns: 1/);
    assert.ok(approve.skillDigest===reject.skillDigest&&reject.skillDigest===fast.skillDigest);
  }finally{rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:50});}
});
