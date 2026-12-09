import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';

// This test loads the installed DSH 0.2.2-rc.5 runtime, its actual
// @deepseek-ai/dsh-skill-filesystem provider, the actual skill tool, and the
// actual cooperative tool. It uses a temporary DSH home and never touches the
// live desktop profile. Set DCO_TEST_DSH to the installed DeepSeek Harness
// executable to enable it.
test('native DSH skill discovery loads dco-cooperative and routes one approved consultation',{skip:!process.env.DCO_TEST_DSH},()=>{
  const exe=realpathSync(process.env.DCO_TEST_DSH!);
  const root=mkdtempSync(join(tmpdir(),'dco-coop-skill-'));
  const guard=resolve('tests/dsh-offline/network-guard.cjs'),host=resolve('tests/dsh-offline/coop-skill.cjs');
  const reviewedDigest=createHash('sha256').update(readFileSync(join(process.cwd(),'skills','dco-cooperative','SKILL.md'))).digest('hex');
  const baseEnv={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:root,USERPROFILE:root,
    APPDATA:root,LOCALAPPDATA:root,TEMP:root,TMP:root,DSH_HOME:root,ELECTRON_RUN_AS_NODE:'1',
    DCO_ASAR_ROOT:join(dirname(exe),'resources','app.asar','dsh'),DCO_R7_SYNTHETIC_CHILD:'1'};
  const run=(mode:string)=>{
    const env={...baseEnv,COOP_SKILL_MODE:mode};
    return spawnSync(exe,['--expose-internals','--require',guard,host],{cwd:process.cwd(),env,encoding:'utf8',
      timeout:60000,windowsHide:true,maxBuffer:262144,shell:false});
  };
  try{
    const fast=run('fast');
    assert.equal(fast.status,0,fast.stderr||fast.stdout);
    const fastOut=JSON.parse(fast.stdout.trim());
    assert.equal(fastOut.nativeSkill,true);assert.equal(fastOut.fastPath,true);assert.equal(fastOut.asked,0);assert.equal(fastOut.backendCalls,0);

    const approve=run('approve');
    assert.equal(approve.status,0,approve.stderr||approve.stdout);
    const approveOut=JSON.parse(approve.stdout.trim());
    assert.equal(approveOut.nativeSkill,true);assert.equal(approveOut.loaded,true);assert.equal(approveOut.proposal,true);
    assert.equal(approveOut.approved,true);assert.equal(approveOut.candidateInContext,true);
    assert.equal(approveOut.asked,1);assert.equal(approveOut.backendCalls,1);
    assert.equal(approveOut.skillDigest,reviewedDigest,'loaded skill content must match the reviewed checkout');

    const reject=run('reject');
    assert.equal(reject.status,0,reject.stderr||reject.stdout);
    const rejectOut=JSON.parse(reject.stdout.trim());
    assert.equal(rejectOut.rejected,true);assert.equal(rejectOut.asked,1);assert.equal(rejectOut.backendCalls,0);
    assert.equal(rejectOut.skillDigest,reviewedDigest);

    const unavailable=run('unavailable');
    assert.equal(unavailable.status,0,unavailable.stderr||unavailable.stdout);
    const unavailableOut=JSON.parse(unavailable.stdout.trim());
    assert.equal(unavailableOut.unavailable,true);assert.equal(unavailableOut.asked,0);assert.equal(unavailableOut.backendCalls,0);
    assert.equal(unavailableOut.skillDigest,reviewedDigest);
  }finally{
    rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:50});
  }
});
