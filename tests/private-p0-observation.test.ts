import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {observePrivateP0Process} from '../src/providers/private-p0-observation.ts';

const launch=(t:any,script:string)=>{
  const child=spawn(process.execPath,['-e',script],{stdio:['ignore','pipe','pipe'],windowsHide:true});
  t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
  return child;
};
const fake=()=>{
  const child=new EventEmitter() as any;
  child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>true;
  return child;
};

test('concurrently drains both bounded streams and reports only process facts',async(t)=>{
  const child=launch(t,"process.stdout.write(Buffer.alloc(60000,65));process.stderr.write(Buffer.alloc(15000,66))");
  const r:any=await observePrivateP0Process(child,{deadlineMs:5000,cleanupMs:1000});
  assert.equal(r.stdoutBytes,60000);assert.equal(r.stderrBytes,15000);
  assert.equal(r.localClosure,'observed');assert.equal(r.executionExit,'successful');assert.equal(r.reason,'closed');
  assert.equal(r.logicalCompletion,'unknown');assert.equal(r.remoteQuiescence,'unknown');assert.equal(r.remoteEffects,'unknown');assert.equal(r.usage,'unknown');
  assert.equal('stdout' in r,false);assert.equal('stderr' in r,false);assert.equal('candidate' in r,false);
});

test('each stream overflow requests termination independently',async(t)=>{
  for(const [stream,size,reason] of [['stdout',70000,'stdout_limit'],['stderr',17000,'stderr_limit']] as const){
    const child=launch(t,`process.${stream}.write(Buffer.alloc(${size},65));setInterval(()=>{},1000)`);
    const r:any=await observePrivateP0Process(child,{deadlineMs:5000,cleanupMs:1000});
    assert.equal(r.reason,reason);assert.equal(r.killRequested,true);assert.notEqual(r.executionExit,'successful');
    assert.equal(r.logicalCompletion,'unknown');assert.equal(r.remoteQuiescence,'unknown');
  }
});

test('timeout and cancellation request a local stop without asserting remote stop',async(t)=>{
  const timed=launch(t,'setInterval(()=>{},1000)');
  const a:any=await observePrivateP0Process(timed,{deadlineMs:150,cleanupMs:1000});
  assert.equal(a.reason,'timeout');assert.equal(a.killRequested,true);assert.equal(a.remoteQuiescence,'unknown');
  const child=launch(t,'setInterval(()=>{},1000)'),controller=new AbortController();
  const pending=observePrivateP0Process(child,{deadlineMs:5000,cleanupMs:1000,signal:controller.signal});
  controller.abort();const b:any=await pending;
  assert.equal(b.reason,'cancelled');assert.equal(b.killRequested,true);assert.equal(b.logicalCompletion,'unknown');
});

test('missing close stays unknown and late events cannot change the result',async()=>{
  const child=fake();let kills=0;child.kill=()=>{kills++;return true;};
  const pending=observePrivateP0Process(child,{deadlineMs:20,cleanupMs:30});
  child.emit('spawn');const r:any=await pending;
  assert.equal(r.reason,'timeout');assert.equal(r.localClosure,'unknown');assert.equal(r.executionExit,'unknown');assert.equal(kills,1);
  child.emit('exit',0,null);child.emit('close',0,null);child.emit('error',Error('private'));
  assert.equal(r.localClosure,'unknown');assert.equal(r.executionExit,'unknown');assert.equal(kills,1);
});

test('contradictory or unknown exit and close cannot be successful',async()=>{
  for(const [exitCode,closeCode] of [[0,7],[null,null]] as const){
    const child=fake();const pending=observePrivateP0Process(child,{deadlineMs:1000,cleanupMs:100});
    child.emit('spawn');child.emit('exit',exitCode,null);child.emit('close',closeCode,null);
    const r:any=await pending;assert.equal(r.localClosure,'observed');assert.equal(r.executionExit,'unknown');
  }
});

test('stream failure is sanitized and cancellation cannot be mistaken for success',async()=>{
  const child=fake();const pending=observePrivateP0Process(child,{deadlineMs:1000,cleanupMs:100});
  child.emit('spawn');child.stdout.emit('error',Error('private failure detail'));
  child.emit('exit',0,null);child.emit('close',0,null);
  const r:any=await pending;
  assert.equal(r.reason,'stdout_error');assert.equal(r.localClosure,'observed');assert.equal(r.executionExit,'unsuccessful');
  assert.equal(JSON.stringify(r).includes('private failure detail'),false);assert.equal(r.usage,'unknown');
});

test('synchronous close during stop retains the observed closure',async()=>{
  const child=fake(),controller=new AbortController();
  child.kill=()=>{child.emit('exit',0,null);child.emit('close',0,null);return true;};
  const pending=observePrivateP0Process(child,{deadlineMs:1000,cleanupMs:100,signal:controller.signal});
  child.emit('spawn');controller.abort();const r:any=await pending;
  assert.equal(r.reason,'cancelled');assert.equal(r.localClosure,'observed');assert.equal(r.executionExit,'unsuccessful');
});

test('a matching nonzero exit still records an observed close',async()=>{
  const child=fake();const pending=observePrivateP0Process(child,{deadlineMs:1000,cleanupMs:100});
  child.emit('spawn');child.emit('exit',7,null);child.emit('close',7,null);
  const r:any=await pending;assert.equal(r.localClosure,'observed');assert.equal(r.executionExit,'unsuccessful');
});

test('invalid bounds are rejected before observation starts',()=>{
  for(const options of [{deadlineMs:60001,cleanupMs:1000},{deadlineMs:1,cleanupMs:1001},{deadlineMs:0,cleanupMs:1}]){
    const child=fake();assert.throws(()=>observePrivateP0Process(child,options),/invalid observation boundary/);assert.equal(child.listenerCount('spawn'),0);
  }
});
