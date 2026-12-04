import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {join,sep} from 'node:path';
import {tmpdir} from 'node:os';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {ConsultLedger} from '../src/consult/ledger.ts';
import {DatabaseSync} from 'node:sqlite';
import {executeFixtureAttempt,executeOfficialAttempt,runFixtureProcess,fixtureBindingData,persistUnknownObservation,persistQuarantinedObservation,watchHostEvidence} from '../src/consult/claude-cli.ts';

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
test('an unsuccessful observed close permits private bytes without logical success',async()=>{
  const result=await runFixtureProcess('fixture-private',{mode:'exit-nonzero'});
  assert.equal(result.evidence.executionExit,'unsuccessful');assert.equal(result.evidence.exitCode,7);
  assert.equal(result.evidence.localClosure,'observed');assert.match(result.inspect().stdout.toString(),/fixture-private/);
  assert.throws(()=>result.inspect(),/denied/);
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
    assert.equal(event.reason,'cancelled');persistUnknownObservation(ledger,attempt,event);
    const state=ledger.snapshot();assert.deepEqual(state.events.map((x:any)=>x.type),['intent','launch_authorized','observation']);
    assert.equal(state.attempts[0].allocation,1);assert.equal(state.attempts[0].outcome,'unknown');assert.equal(state.attempts[0].remote,'unknown');
    assert.throws(()=>capture.inspect(),/denied/);
  }finally{
    ledger.close();const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});
test('an observed host-evidence change signals cancellation',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-')),path=join(root,'settings.json');writeFileSync(path,'fixture');
  const controller=new AbortController(),close=watchHostEvidence([path],controller);
  try{
    const aborted=new Promise<boolean>(resolve=>{
      const timer=setTimeout(()=>resolve(false),2000);
      controller.signal.addEventListener('abort',()=>{clearTimeout(timer);resolve(true);},{once:true});
    });
    writeFileSync(path,'changed fixture');assert.equal(await aborted,true);
  }finally{
    close();const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});
test('creation of a missing configuration ancestor signals cancellation',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-')),controller=new AbortController();
  const close=watchHostEvidence([join(root,'.claude','settings.json')],controller);
  try{
    const aborted=new Promise<boolean>(resolve=>{
      const timer=setTimeout(()=>resolve(false),2000);
      controller.signal.addEventListener('abort',()=>{clearTimeout(timer);resolve(true);},{once:true});
    });
    mkdirSync(join(root,'.claude'));assert.equal(await aborted,true);
  }finally{
    close();const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});
test('shared quarantined outcome failure discards output and survives restart',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-')),policy={rootBinding:h('root'),capacity:1,authorize:()=>true};
  const ledger=new ConsultLedger(root,'create',policy),db=new DatabaseSync(join(root,'consult.sqlite'));
  const binding={taskId:'quarantine',inputDigest:h('fixture'),artifactDigest:null,resource:'inert-resource',authorityGeneration:1,
    ...fixtureBindingData('invalid-utf8'),model:'inert-model',disclosureDigest:h('disclosure'),recipient:'host',baseline:'baseline',worktree:'worktree',reviewOf:null};
  const original=childProcess.spawn;let launches=0;
  try{
    (childProcess as any).spawn=(...args:any[])=>{
      launches++;db.exec("CREATE TRIGGER injected BEFORE UPDATE ON state BEGIN SELECT RAISE(ABORT,'injected failure'); END");
      return (original as any)(...args);
    };syncBuiltinESMExports();
    const {attempt,capture}=await executeFixtureAttempt(ledger,binding,'fixture',{mode:'invalid-utf8'});assert.ok(capture);
    assert.equal(capture.evidence.localClosure,'observed');assert.equal(persistQuarantinedObservation(ledger,attempt,capture),false);
    assert.throws(()=>capture.inspect(),/denied/);assert.equal(ledger.snapshot().attempts[0].phase,'authorized');
    assert.equal(ledger.snapshot().attempts[0].allocation,1);assert.equal(launches,1);
    db.exec('DROP TRIGGER injected');ledger.close();const resumed=new ConsultLedger(root,'resume',policy);
    try{
      assert.equal(resumed.snapshot().attempts[0].phase,'unknown');assert.equal(resumed.snapshot().attempts[0].allocation,1);
      assert.throws(()=>resumed.begin(binding,1),/duplicate/);assert.throws(()=>resumed.release(attempt,binding,Buffer.from('fake')),/denied/);
    }finally{resumed.close();}
  }finally{
    (childProcess as any).spawn=original;syncBuiltinESMExports();db.close();ledger.close();
    const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});
test('a changed fixture invocation or executable binding is denied before intent',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-')),ledger=new ConsultLedger(root,'create',{rootBinding:h('root'),capacity:1,authorize:()=>true});
  const binding={taskId:'binding',inputDigest:h('fixture'),artifactDigest:null,resource:'inert-resource',authorityGeneration:1,
    ...fixtureBindingData('normal'),model:'inert-model',disclosureDigest:h('disclosure'),recipient:'host',baseline:'baseline',worktree:'worktree',reviewOf:null};
  const original=childProcess.spawn;let launches=0;
  try{
    (childProcess as any).spawn=(...args:any[])=>{launches++;return (original as any)(...args);};syncBuiltinESMExports();
    for(const change of [{executableDigest:h('other')},{argvDigest:h('other')},{configurationDigest:h('other')},{limitsDigest:h('other')}])
      await assert.rejects(()=>executeFixtureAttempt(ledger,{...binding,...change},'fixture'),/denied/);
    assert.equal(launches,0);assert.equal(ledger.snapshot().attempts.length,0);
  }finally{
    (childProcess as any).spawn=original;syncBuiltinESMExports();ledger.close();
    const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});
