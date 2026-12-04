import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {captureConsultProcess} from '../src/consult/capture.ts';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';

test('concurrent bounded response remains private until host inspection',async(t)=>{
  const child=spawn(process.execPath,['-e',"process.stdout.write('synthetic output');process.stderr.write('synthetic diagnostic')"],{stdio:['ignore','pipe','pipe'],windowsHide:true});
  t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});let permitted=false;
  const capture=await captureConsultProcess(child,{stdoutLimit:100,stderrLimit:100,deadlineMs:5000,cleanupMs:1000,authorize:()=>permitted});
  assert.equal(capture.evidence.executionExit,'successful');assert.equal(capture.evidence.remote,'unknown');
  assert.throws(()=>capture.inspect(),/denied/);permitted=true;const content=capture.inspect();
  assert.equal(content.stdout.toString(),'synthetic output');assert.equal(content.stderr.toString(),'synthetic diagnostic');assert.throws(()=>capture.inspect(),/denied/);
});
test('each stream overflow quarantines output and requests local stop',async(t)=>{
  for(const stream of ['stdout','stderr']){
    const child=spawn(process.execPath,['-e',`process.${stream}.write(Buffer.alloc(5000));setInterval(()=>{},1000)`],{stdio:['ignore','pipe','pipe'],windowsHide:true});
    t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
    const capture=await captureConsultProcess(child,{stdoutLimit:100,stderrLimit:100,deadlineMs:5000,cleanupMs:1000,authorize:()=>true});
    assert.equal(capture.evidence.reason,stream+'_limit');assert.equal(capture.evidence.killRequested,true);assert.throws(()=>capture.inspect(),/denied/);
  }
});
test('timeout and cancellation discard private output',async(t)=>{
  for(const mode of ['timeout','cancelled']){
    const child=spawn(process.execPath,['-e',"process.stdout.write('private');setInterval(()=>{},1000)"],{stdio:['ignore','pipe','pipe'],windowsHide:true});
    t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});const signal=new AbortController();
    const pending=captureConsultProcess(child,{stdoutLimit:100,stderrLimit:100,deadlineMs:mode==='timeout'?100:5000,cleanupMs:1000,signal:signal.signal,authorize:()=>true});
    if(mode==='cancelled')signal.abort();const capture=await pending;
    assert.equal(capture.evidence.reason,mode);assert.equal(capture.evidence.remote,'unknown');assert.throws(()=>capture.inspect(),/denied/);
  }
});
test('missing close remains unknown after bounded cleanup and late events',async()=>{
  const child=new EventEmitter() as any;child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=()=>true;
  const pending=captureConsultProcess(child,{stdoutLimit:100,stderrLimit:100,deadlineMs:20,cleanupMs:30,authorize:()=>true});
  child.emit('spawn');const capture=await pending;
  assert.equal(capture.evidence.localClosure,'unknown');assert.equal(capture.evidence.executionExit,'unknown');
  child.emit('exit',0,null);child.emit('close',0,null);assert.equal(capture.evidence.localClosure,'unknown');assert.throws(()=>capture.inspect(),/denied/);
});
