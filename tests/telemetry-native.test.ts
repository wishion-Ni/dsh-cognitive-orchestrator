import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';

test('native DSH turn telemetry covers reported, missing, retry and multiple sessions',{skip:!process.env.DCO_TEST_DSH},()=>{
  const exe=realpathSync(process.env.DCO_TEST_DSH!);
  const root=mkdtempSync(join(tmpdir(),'dco-telemetry-native-'));
  const guard=resolve('tests/dsh-offline/network-guard.cjs'),host=resolve('tests/dsh-offline/telemetry-native.cjs');
  const env={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:root,USERPROFILE:root,
    APPDATA:root,LOCALAPPDATA:root,TEMP:root,TMP:root,DSH_HOME:root,ELECTRON_RUN_AS_NODE:'1',
    DCO_ASAR_ROOT:join(dirname(exe),'resources','app.asar','dsh'),DCO_R7_SYNTHETIC_CHILD:'1',
    DCO_TELEMETRY_ROOT:join(root,'telemetry')};
  try{
    const result=spawnSync(exe,['--expose-internals','--require',guard,host],{cwd:process.cwd(),env,encoding:'utf8',
      timeout:60000,windowsHide:true,maxBuffer:262144,shell:false});
    assert.equal(result.status,0,result.stderr||result.stdout);
    const lines=result.stdout.trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
    const normal=lines.find(line=>line.mode==='normal');
    const missing=lines.find(line=>line.mode==='missing');
    const retry=lines.find(line=>line.mode==='retry');
    const retryMissing=lines.find(line=>line.mode==='retry-missing');
    const invalid=lines.find(line=>line.mode==='invalid');
    const multiple=lines.find(line=>line.mode==='multiple');
    assert.match(normal.sessions[0].stats,/observed turns: 1/);
    assert.equal(normal.calls,1,'telemetry must not add a model request');
    assert.match(normal.sessions[0].stats,/complete=1 partial=0 missing=0/);
    assert.match(normal.sessions[0].stats,/input=4.*output=2/);
    assert.ok(normal.context&&['provider_anchor','estimate','none'].includes(normal.context.source),'context source');
    assert.notEqual(normal.context.baselineKind,'unknown');
    assert.match(missing.sessions[0].stats,/missing=1/);
    assert.equal(retry.calls,2);
    assert.match(retry.sessions[0].stats,/covered model requests: 2/);
    assert.match(retry.sessions[0].stats,/complete=1 partial=0 missing=0/);
    assert.match(retry.sessions[0].stats,/input=14.*output=7/);
    assert.equal(retryMissing.calls,2);
    assert.match(retryMissing.sessions[0].stats,/partial=1/);
    assert.match(retryMissing.sessions[0].stats,/known subtotal.*input=10.*output=5/);
    assert.equal(invalid.calls,1);
    assert.match(invalid.sessions[0].stats,/missing=1/);
    assert.equal(multiple.sessions.length,2);
    for(const session of multiple.sessions)assert.match(session.stats,/observed turns: 1/);
  }finally{rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:50});}
});
