import test from 'node:test';
import assert from 'node:assert/strict';
import fs,{mkdtempSync,writeFileSync,openSync,closeSync,realpathSync,rmSync,lstatSync,existsSync,unlinkSync} from 'node:fs';
import {join,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {performance} from 'node:perf_hooks';
import {syncBuiltinESMExports} from 'node:module';
import childProcess from 'node:child_process';
import {createHash} from 'node:crypto';
import {acquirePrivateConsole,verifyConsoleDescriptor} from '../src/consult/private-console.ts';
import {cancelFirst} from '../src/consult/cancellation.ts';
import {captureConsultProcess} from '../src/consult/capture.ts';
import {watchHostEvidence,runFixtureProcess,executeFixtureAttempt,fixtureBindingData,persistQuarantinedObservation} from '../src/consult/claude-cli.ts';
import {ConsultLedger} from '../src/consult/ledger.ts';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
function cleanup(root:string){const actual=realpathSync(root),parent=realpathSync(tmpdir());
  assert.ok(actual.toLowerCase().startsWith((parent+sep).toLowerCase()));assert.match(actual.slice(parent.length+1),/^dco-incident-[A-Za-z0-9]+$/);
  rmSync(actual,{recursive:true,force:true});}
function fixtureChild(){const child=new EventEmitter() as any;child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new EventEmitter();
  child.stdin.end=()=>{};child.kill=()=>{queueMicrotask(()=>{child.emit('exit',null,'SIGTERM');child.emit('close',null,'SIGTERM');});return true;};return child;}

test('ordinary files and unapproved or redirected endpoints cannot be a console',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-incident-')),path=join(root,'inert.txt'),previous=process.cwd();writeFileSync(path,'unchanged');
  const special=(process.platform==='win32'?'\\\\?\\':'')+join(root,'CONOUT$');
  const fd=openSync(path,'r+');try{
    process.chdir(root);assert.equal(existsSync(special),false);assert.throws(()=>acquirePrivateConsole(false),/denied/);assert.equal(existsSync(special),false);
    writeFileSync(special,'inert sentinel',{flag:'wx'});
    assert.throws(()=>verifyConsoleDescriptor(fd),/denied/);assert.throws(()=>acquirePrivateConsole(false),/denied/);
    if(!process.stdin.isTTY||!process.stdout.isTTY)assert.throws(()=>acquirePrivateConsole(true),/denied/);
    assert.equal(fs.readFileSync(path,'utf8'),'unchanged');assert.equal(fs.readFileSync(special,'utf8'),'inert sentinel');
  }finally{process.chdir(previous);closeSync(fd);if(existsSync(special))unlinkSync(special);cleanup(root);}
});

test('console denial precedes inert durable intent and subprocess creation',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-incident-')),ledger=new ConsultLedger(root,'create',{rootBinding:hash('root'),capacity:1,authorize:()=>true});
  const binding={taskId:'console-denied',inputDigest:hash('inert'),artifactDigest:null,resource:'inert-resource',authorityGeneration:1,...fixtureBindingData('normal'),
    model:'inert-model',disclosureDigest:hash('disclosure'),recipient:'host',baseline:'baseline',worktree:'worktree',reviewOf:null};
  const original=childProcess.spawn;let launches=0;
  try{
    (childProcess as any).spawn=(...args:any[])=>{launches++;return (original as any)(...args);};syncBuiltinESMExports();
    await assert.rejects(async()=>{const output=acquirePrivateConsole(false);try{await executeFixtureAttempt(ledger,binding,'inert');}finally{output.close();}},/denied/);
    assert.equal(ledger.snapshot().attempts.length,0);assert.equal(launches,0);
  }finally{(childProcess as any).spawn=original;syncBuiltinESMExports();ledger.close();cleanup(root);}
});

test('first cancellation cause is bounded and preserves no arbitrary details',async()=>{
  for(const source of ['approval_expired','host_signal','configuration_invalidated','watcher_error','ambiguous_fs_event','stdin_failure','unknown']){
    const child=fixtureChild(),controller=new AbortController(),started=performance.now();
    const pending=captureConsultProcess(child,{stdoutLimit:100,stderrLimit:100,deadlineMs:5000,cleanupMs:1000,signal:controller.signal,authorize:()=>true});
    child.emit('spawn');cancelFirst(controller,source,started,'entry','rename');cancelFirst(controller,'host_signal',started);
    const result=await pending;assert.equal(result.evidence.reason,'cancelled');assert.equal(result.evidence.cancellation.source,source);
    assert.deepEqual(Object.keys(result.evidence.cancellation).sort(),['elapsedMs','event','item','origin','source']);
    assert.ok(result.evidence.cancellation.elapsedMs>=0&&result.evidence.cancellation.elapsedMs<=600000);assert.throws(()=>result.inspect(),/denied/);
  }
  const child=fixtureChild(),controller=new AbortController();
  const pending=captureConsultProcess(child,{stdoutLimit:100,stderrLimit:100,deadlineMs:5000,cleanupMs:1000,signal:controller.signal,authorize:()=>true});
  child.emit('spawn');controller.abort({privatePath:'not retained'});const result=await pending;
  assert.equal(result.evidence.cancellation.source,'unknown');assert.equal(JSON.stringify(result.evidence).includes('privatePath'),false);
});

test('synchronous stdin failure records its cause through the shared creator',async()=>{
  const original=childProcess.spawn;const fake=fixtureChild();fake.stdin.end=()=>{throw Error('private detail');};
  try{(childProcess as any).spawn=()=>fake;syncBuiltinESMExports();queueMicrotask(()=>fake.emit('spawn'));
    const capture=await runFixtureProcess('inert');assert.equal(capture.evidence.reason,'cancelled');
    assert.equal(capture.evidence.cancellation.source,'stdin_failure');assert.equal(JSON.stringify(capture.evidence).includes('private detail'),false);
  }finally{(childProcess as any).spawn=original;syncBuiltinESMExports();}
});

test('unrelated sibling activity is ignored after revalidation; relevant creation cancels',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-incident-')),target=join(root,'missing','settings.json'),controller=new AbortController();
  let rechecks=0;const stop=watchHostEvidence([target],controller,()=>{rechecks++;try{lstatSync(join(root,'missing'));throw Error('changed');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}});
  try{
    writeFileSync(join(root,'unrelated.txt'),'inert');await new Promise(r=>setTimeout(r,250));
    assert.ok(rechecks>0);assert.equal(controller.signal.aborted,false);
    fs.mkdirSync(join(root,'missing'));await new Promise<void>((resolve,reject)=>{if(controller.signal.aborted)return resolve();
      const timer=setTimeout(()=>reject(Error('missing event')),2000);controller.signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});});
    assert.equal(controller.signal.reason.source,'configuration_invalidated');assert.equal(controller.signal.reason.item,'entry');
  }finally{stop();cleanup(root);}
});

test('missing filename, watcher errors and expiration fail closed with distinct causes',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-incident-')),path=join(root,'settings.json');writeFileSync(path,'inert');
  const original=fs.watch;let listener:any,watcher:any;
  try{
    (fs as any).watch=(_path:any,callback:any)=>{listener=callback;watcher=new EventEmitter();watcher.close=()=>{};return watcher;};syncBuiltinESMExports();
    for(const mode of ['missing','error','expired'] as const){
      const controller=new AbortController(),stop=watchHostEvidence([path],controller,()=>{if(mode==='expired')throw Error('expired');},performance.now(),mode==='expired'?0:Infinity);
      if(mode==='error')watcher.emit('error',Error('private detail'));else listener('change',mode==='missing'?null:'settings.json');
      assert.equal(controller.signal.reason.source,mode==='error'?'watcher_error':mode==='expired'?'approval_expired':'ambiguous_fs_event');
      assert.equal(JSON.stringify(controller.signal.reason).includes('private detail'),false);stop();
    }
  }finally{(fs as any).watch=original;syncBuiltinESMExports();cleanup(root);}
});

test('inert cancellation cause and retained allocation survive durable restart',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-incident-')),policy={rootBinding:hash('root'),capacity:1,authorize:()=>true};
  const ledger=new ConsultLedger(root,'create',policy),controller=new AbortController();
  const binding={taskId:'incident',inputDigest:hash('inert'),artifactDigest:null,resource:'inert-resource',authorityGeneration:1,...fixtureBindingData('hang'),
    model:'inert-model',disclosureDigest:hash('disclosure'),recipient:'host',baseline:'baseline',worktree:'worktree',reviewOf:null};
  try{
    const pending=executeFixtureAttempt(ledger,binding,'inert',{mode:'hang',signal:controller.signal});
    setTimeout(()=>cancelFirst(controller,'configuration_invalidated',performance.now(),'entry','change'),50);
    const {attempt,capture}=await pending;assert.equal(capture.evidence.cancellation.source,'configuration_invalidated');
    assert.equal(persistQuarantinedObservation(ledger,attempt,capture),true);capture.discard();ledger.close();
    const resumed=new ConsultLedger(root,'resume',policy);try{const state=resumed.snapshot(),a=state.attempts[0];
      assert.equal(a.processObservation.cancellation.source,'configuration_invalidated');assert.equal(a.allocation,1);assert.equal(a.outcome,'unknown');
      assert.equal(a.remote,'unknown');assert.throws(()=>resumed.begin(binding,1),/duplicate|capacity/);
    }finally{resumed.close();}
  }finally{ledger.close();cleanup(root);}
});

test('real watcher fences changed evidence during an inert durable attempt',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-incident-')),path=join(root,'settings.json');writeFileSync(path,'original');
  const original=lstatSync(path),controller=new AbortController(),started=performance.now();
  const revalidate=()=>{const current=lstatSync(path);if(current.size!==original.size||current.mtimeMs!==original.mtimeMs||current.ctimeMs!==original.ctimeMs)throw Error('changed');};
  const stop=watchHostEvidence([path],controller,revalidate,started),policy={rootBinding:hash('root'),capacity:1,authorize:()=>true};
  const ledgerRoot=join(root,'ledger');fs.mkdirSync(ledgerRoot);const ledger=new ConsultLedger(ledgerRoot,'create',policy);
  const binding={taskId:'watcher-incident',inputDigest:hash('inert'),artifactDigest:null,resource:'inert-resource',authorityGeneration:1,...fixtureBindingData('hang'),
    model:'inert-model',disclosureDigest:hash('disclosure'),recipient:'host',baseline:'baseline',worktree:'worktree',reviewOf:null};
  try{
    writeFileSync(join(root,'unrelated.txt'),'inert');await new Promise(r=>setTimeout(r,250));assert.equal(controller.signal.aborted,false);
    const pending=executeFixtureAttempt(ledger,binding,'inert',{mode:'hang',signal:controller.signal});
    setTimeout(()=>writeFileSync(path,'changed evidence'),100);
    const {attempt,capture}=await pending;assert.ok(capture);assert.equal(capture.evidence.reason,'cancelled');
    assert.equal(capture.evidence.cancellation.source,'configuration_invalidated');assert.equal(persistQuarantinedObservation(ledger,attempt,capture),true);
    const state=ledger.snapshot();assert.equal(state.attempts[0].processObservation.cancellation.source,'configuration_invalidated');
    assert.equal(state.attempts[0].allocation,1);assert.equal(state.attempts[0].remote,'unknown');assert.equal(state.releases.length,0);
    assert.throws(()=>capture.inspect(),/denied/);
  }finally{stop();ledger.close();cleanup(root);}
});
