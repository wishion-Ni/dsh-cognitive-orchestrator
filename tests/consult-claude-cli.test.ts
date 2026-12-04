import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {join,sep} from 'node:path';
import {tmpdir} from 'node:os';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {ConsultLedger} from '../src/consult/ledger.ts';
import {executeFixtureAttempt,executeOfficialAttempt,runFixtureProcess,fixtureBindingData} from '../src/consult/claude-cli.ts';

const h=(s:string)=>createHash('sha256').update(s).digest('hex');
test('forged official capability cannot create a process',async()=>{
  let launches=0;const original=childProcess.spawn;
  try{
    (childProcess as any).spawn=(...args:any[])=>{launches++;return (original as any)(...args);};syncBuiltinESMExports();
    for(const capability of [{},{authorized:true,resource:'team',executable:'claude.exe'},Object.freeze({fixture:true})])
      await assert.rejects(()=>executeOfficialAttempt(capability),/denied/);
    assert.equal(launches,0);
  }finally{(childProcess as any).spawn=original;syncBuiltinESMExports();}
});
test('shared creator captures both bounded fixture streams privately',async()=>{
  const result=await runFixtureProcess('fixture-private',{mode:'stderr'});
  assert.equal(result.evidence.executionExit,'successful');assert.equal(result.evidence.localClosure,'observed');
  const content=result.inspect();assert.match(content.stdout.toString(),/fixture-private/);
  assert.equal(content.stderr.toString(),'synthetic diagnostic');assert.throws(()=>result.inspect(),/denied/);
});
test('shared creator bounds overflow, deadline and cancellation',async()=>{
  for(const mode of ['overflow-out','overflow-err'] as const){
    const result=await runFixtureProcess('fixture',{mode});
    assert.equal(result.evidence.reason,mode==='overflow-out'?'stdout_limit':'stderr_limit');assert.throws(()=>result.inspect(),/denied/);
  }
  const timed=await runFixtureProcess('fixture',{mode:'hang',deadlineMs:50});assert.equal(timed.evidence.reason,'timeout');
  const controller=new AbortController();const pending=runFixtureProcess('fixture',{mode:'hang',signal:controller.signal});
  setTimeout(()=>controller.abort(),50);const cancelled=await pending;assert.equal(cancelled.evidence.reason,'cancelled');
  assert.throws(()=>cancelled.inspect(),/denied/);
});
test('shared durable path retains a cancelled fixture attempt',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));const ledger=new ConsultLedger(root,'create',{rootBinding:h('root'),capacity:1,authorize:()=>true});
  const binding={taskId:'cancelled',inputDigest:h('fixture'),artifactDigest:null,resource:'inert-resource',authorityGeneration:1,
    ...fixtureBindingData('hang'),model:'inert-model',
    disclosureDigest:h('disclosure'),recipient:'host',baseline:'baseline',worktree:'worktree',reviewOf:null};
  try{
    const controller=new AbortController();const pending=executeFixtureAttempt(ledger,binding,'fixture',{mode:'hang',signal:controller.signal});
    setTimeout(()=>controller.abort(),50);const {attempt,capture}=await pending;assert.ok(capture);const event=capture.evidence;
    assert.equal(event.reason,'cancelled');ledger.observe(attempt,{localClosure:event.localClosure,outcome:'unknown',resultDigest:null,
      spawnObserved:event.spawnObserved,exitObserved:event.exitObserved,closeObserved:event.closeObserved,exitCode:event.exitCode,signal:event.signal,reason:event.reason});
    const state=ledger.snapshot();assert.deepEqual(state.events.map((x:any)=>x.type),['intent','launch_authorized','observation']);
    assert.equal(state.attempts[0].allocation,1);assert.equal(state.attempts[0].outcome,'unknown');assert.equal(state.attempts[0].remote,'unknown');
    assert.throws(()=>capture.inspect(),/denied/);
  }finally{
    ledger.close();const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});
