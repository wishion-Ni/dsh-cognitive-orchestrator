import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';

let calls=0, behavior='enoent', raceCancel=()=>{};
const validResponse=JSON.stringify({type:'result',subtype:'success',is_error:false,stop_reason:'end_turn',terminal_reason:'completed',result:'synthetic',num_turns:1});
mock.module('node:child_process',{namedExports:{spawn:()=>{
  calls++;
  if(behavior==='throw')throw Error('indeterminate creation exception');
  const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stderr:new PassThrough(),stdin:new PassThrough(),kill:()=>true});
  process.nextTick(()=>{
    if(behavior==='enoent') child.emit('error',Object.assign(new Error('synthetic absent executable'),{code:'ENOENT'}));
    else if(behavior==='stream-error') {child.emit('spawn');child.stdout.emit('error',new Error('synthetic stream failure'));}
    else if(behavior==='race') {child.emit('spawn');child.emit('exit',0,null);raceCancel();child.stdout.write('late');child.emit('close',0,null);child.emit('close',0,null);return;}
    else if(behavior.startsWith('status-')) {
      child.emit('spawn');child.stdout.write(validResponse);
      if(behavior!=='status-no-exit') child.emit('exit',0,null);
      if(behavior==='status-code') child.emit('close',7,null);
      else if(behavior==='status-signal') child.emit('close',null,'SIGTERM');
      else child.emit('close',0,null);
      return;
    }
    else {child.emit('spawn');child.emit('exit',null,null);}
    child.emit('close',null,null);
  });
  return child;
}}});
const {createSyntheticAdapter}=await import('../src/providers/claude-code.ts');

test('T7 explicit OS not-started error differs from generic spawn exception',async()=>{
  behavior='enoent';const a=await createSyntheticAdapter('normal')({text:'x'},{timeoutMs:5000});assert.equal(a.process.dispatch,'not_sent');assert.equal(a.process.creationAttempted,true);assert.equal(a.process.spawnObserved,false);assert.equal(a.response,null);
  behavior='throw';const b=await createSyntheticAdapter('normal')({text:'x'},{timeoutMs:5000});assert.equal(b.process.dispatch,'possibly_sent');assert.equal(b.process.complete,false);assert.equal(b.response,null);
});
test('T4 null exit remains unknown after close',async()=>{behavior='unknown';const r=await createSyntheticAdapter('normal')({text:'x'},{timeoutMs:5000});assert.equal(r.process.exitCode,null);assert.equal(r.response,null);});
test('F2 matching exit and close accept valid stdout; contradictions fail closed',async()=>{
  for(const [mode,expectedReason,expectedCandidate] of [
    ['status-ok','closed','synthetic'],['status-code','status_mismatch',null],
    ['status-signal','status_mismatch',null],['status-no-exit','closed',null]
  ]){
    behavior=mode;const r=await createSyntheticAdapter('normal')({text:'x'},{timeoutMs:5000});
    assert.equal(r.process.stdout.toString(),validResponse);assert.equal(r.process.reason,expectedReason);
    assert.equal(r.response?.candidate ?? null,expectedCandidate);
    assert.equal(r.process.dispatch,'possibly_sent');assert.equal(r.process.remote,'unknown_in_flight');
  }
});
test('T6 stream error cannot produce a candidate',async()=>{behavior='stream-error';const r=await createSyntheticAdapter('normal')({text:'x'},{timeoutMs:5000});assert.equal(r.process.reason,'stdout_error');assert.equal(r.response,null);});
test('T8 cancellation between exit and close fences late output and duplicate close',async()=>{
  behavior='race';const before=calls;const controller=new AbortController();raceCancel=()=>controller.abort();const promise=createSyntheticAdapter('normal')({text:'x'},{timeoutMs:5000,signal:controller.signal});
  const r=await promise;assert.equal(calls,before+1);assert.equal(r.process.reason,'cancelled');assert.equal(r.response,null);assert.equal(r.process.stdout.length,0);
});
test('T12 unauthorized real path and extra request fields cause zero process creation attempts',async()=>{
  const before=calls;assert.throws(()=>createSyntheticAdapter('claude.exe'));await assert.rejects(()=>createSyntheticAdapter('normal')({text:'x',cwd:'x'} as never,{timeoutMs:5000}));assert.equal(calls,before);
});
