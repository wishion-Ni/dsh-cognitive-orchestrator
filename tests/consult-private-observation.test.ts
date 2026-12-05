import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {runFixtureProcess,makePrivateObservation,deliverPrivateObservation} from '../src/consult/claude-cli.ts';

test('expiry during synchronous final revalidation denies observation and discards bytes',async()=>{
  const capture=await runFixtureProcess('inert diagnostic');let now=1000,calls=0;const original=Date.now;
  try{
    Date.now=()=>now;
    const observation=makePrivateObservation(capture,{expiresAt:1001,revalidate:()=>{calls++;now=1001;}});
    assert.throws(()=>observation.inspect(),/denied/);assert.equal(calls,1);
    assert.throws(()=>capture.inspect(),/denied/);
  }finally{Date.now=original;capture.discard();}
});

test('expiry before inspection and observed cancellation deny and discard',async()=>{
  for(const mode of ['expired','cancelled-before','cancelled-during'] as const){
    const capture=await runFixtureProcess('inert diagnostic'),controller=new AbortController();const original=Date.now;let calls=0;
    try{
      Date.now=()=>1000;if(mode==='cancelled-before')controller.abort();
      const observation=makePrivateObservation(capture,{expiresAt:mode==='expired'?1000:1001,signal:controller.signal,
        revalidate:()=>{calls++;if(mode==='cancelled-during')controller.abort();}});
      assert.throws(()=>observation.inspect(),/denied/);assert.equal(calls,mode==='cancelled-during'?1:0);
      assert.throws(()=>capture.inspect(),/denied/);
    }finally{Date.now=original;capture.discard();}
  }
});

test('expiry immediately before private inspection denies and discards',async()=>{
  const capture=await runFixtureProcess('inert diagnostic'),original=Date.now;let reads=0;
  try{
    Date.now=()=>++reads<3?1000:1001;
    const observation=makePrivateObservation(capture,{expiresAt:1001,revalidate:()=>{}});
    assert.throws(()=>observation.inspect(),/denied/);assert.equal(reads,3);
    assert.throws(()=>capture.inspect(),/denied/);
  }finally{Date.now=original;capture.discard();}
});

test('contradictory process evidence denies and discards the actual capture',async()=>{
  const capture=await runFixtureProcess('inert diagnostic');
  const contradictory={...capture,evidence:{...capture.evidence,exitCode:7,executionExit:'successful'}};
  const observation=makePrivateObservation(contradictory,{expiresAt:Date.now()+10000,revalidate:()=>{}});
  assert.throws(()=>observation.inspect(),/denied/);assert.throws(()=>capture.inspect(),/denied/);
});

test('a consistent unsuccessful close remains privately observable',async()=>{
  const capture=await runFixtureProcess('inert diagnostic',{mode:'exit-nonzero'});
  const observation=makePrivateObservation(capture,{expiresAt:Date.now()+10000,revalidate:()=>{}});
  try{const content=observation.inspect();assert.match(content.stdout.toString('utf8'),/inert diagnostic/);content.stdout.fill(0);content.stderr.fill(0);}
  finally{observation.discard();}
});

test('expiry or observed cancellation before console delivery writes nothing and clears buffers',async()=>{
  for(const mode of ['expired','cancelled'] as const){
    const capture=await runFixtureProcess('inert diagnostic'),controller=new AbortController();const originalClock=Date.now,originalWrite=fs.writeSync;
    let now=1000,writes=0,content:{stdout:Buffer;stderr:Buffer}|undefined;
    try{
      Date.now=()=>now;(fs as any).writeSync=()=>{writes++;return 1;};syncBuiltinESMExports();
      const plan={expiresAt:1001,signal:controller.signal,revalidate:()=>{}};
      const observation=makePrivateObservation(capture,plan);
      const delayed={inspect(){content=observation.inspect();if(mode==='expired')now=1001;else controller.abort();return content;},discard:observation.discard};
      assert.throws(()=>deliverPrivateObservation(delayed,plan,{fd:123,verify(){}}),/denied/);assert.equal(writes,0);
      assert.ok(content);assert.ok(content.stdout.every(x=>x===0));assert.ok(content.stderr.every(x=>x===0));
      assert.throws(()=>capture.inspect(),/denied/);
    }finally{Date.now=originalClock;(fs as any).writeSync=originalWrite;syncBuiltinESMExports();capture.discard();}
  }
});

test('current approval permits one private observation and lossless console delivery',async()=>{
  const capture=await runFixtureProcess('inert diagnostic'),originalClock=Date.now,originalWrite=fs.writeSync,writes:Buffer[]=[];
  try{
    Date.now=()=>1000;
    (fs as any).writeSync=(_fd:number,bytes:Buffer,offset:number,length:number)=>{writes.push(Buffer.from(bytes.subarray(offset,offset+length)));return length;};syncBuiltinESMExports();
    const plan={expiresAt:1001,revalidate:()=>{}};const observation=makePrivateObservation(capture,plan);
    deliverPrivateObservation(observation,plan,{fd:123,verify(){}});
    const text=Buffer.concat(writes).toString('ascii'),stdout=text.match(/Private stdout \(exact bytes, hex\):\r\n([0-9a-f]*)\r\n/);
    assert.ok(stdout);assert.match(Buffer.from(stdout[1],'hex').toString('utf8'),/inert diagnostic/);
    assert.throws(()=>observation.inspect(),/denied/);assert.throws(()=>capture.inspect(),/denied/);
  }finally{Date.now=originalClock;(fs as any).writeSync=originalWrite;syncBuiltinESMExports();capture.discard();}
});

test('expiry during a partial console write fences the remaining bytes',async()=>{
  const capture=await runFixtureProcess('inert diagnostic'),originalClock=Date.now,originalWrite=fs.writeSync;let now=1000,writes=0;
  try{
    Date.now=()=>now;
    (fs as any).writeSync=()=>{writes++;now=1001;return 1;};syncBuiltinESMExports();
    const plan={expiresAt:1001,revalidate:()=>{}};const observation=makePrivateObservation(capture,plan);
    assert.throws(()=>deliverPrivateObservation(observation,plan,{fd:123,verify(){}}),/denied/);assert.equal(writes,1);
    assert.throws(()=>capture.inspect(),/denied/);
  }finally{Date.now=originalClock;(fs as any).writeSync=originalWrite;syncBuiltinESMExports();capture.discard();}
});

test('invalid console denies private inspection and discards captured bytes',async()=>{
  const capture=await runFixtureProcess('inert diagnostic');let writes=0;const originalWrite=fs.writeSync;
  try{
    (fs as any).writeSync=()=>{writes++;return 1;};syncBuiltinESMExports();
    const plan={expiresAt:Date.now()+10000,revalidate:()=>{}},observation=makePrivateObservation(capture,plan);
    assert.throws(()=>deliverPrivateObservation(observation,plan,{fd:123,verify(){throw Error('invalid console');}}),/denied/);
    assert.equal(writes,0);assert.throws(()=>capture.inspect(),/denied/);
  }finally{(fs as any).writeSync=originalWrite;syncBuiltinESMExports();capture.discard();}
});
