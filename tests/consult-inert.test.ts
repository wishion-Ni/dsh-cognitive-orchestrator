import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {InertConsultRuntime} from '../src/consult/inert-runtime.ts';
import {runStandaloneOfficial as consultOfficial} from '../src/consult/claude-cli.ts';
import {DatabaseSync} from 'node:sqlite';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';

test('inert consultation binds intent and launch before its fixed subprocess and gates release',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));const runtime=new InertConsultRuntime(root,'create');
  try{
    await assert.rejects(()=>runtime.consult({taskId:'bad',text:'x',executable:'claude.exe'} as never),/invalid task/);
    const result=await runtime.consult({taskId:'task-one',text:'public synthetic input'});
    assert.equal(result.status,'usable_inert');assert.equal(result.remote,'unknown');assert.equal(result.usage,'unknown');
    const state=runtime.snapshot();assert.deepEqual(state.events.map((x:any)=>x.type),['intent','launch_authorized','observation']);assert.equal(state.attempts[0].allocation,1);
    const released=runtime.release(result.attempt);assert.equal(released.content,'public synthetic input');assert.equal(released.receipt.resultDigest,result.resultDigest);
    assert.throws(()=>runtime.release(result.attempt),/unavailable/);
    const review=await runtime.consult({taskId:'review',text:'independent synthetic review',reviewOf:'task-one',artifactDigest:result.resultDigest});
    assert.equal(review.status,'usable_inert');assert.equal(runtime.snapshot().attempts.length,2);
    assert.deepEqual(await consultOfficial(),{status:'blocked',reason:'host_admission_denied',launchCount:0});
  }finally{
    runtime.close();assert.equal(lstatSync(root).isSymbolicLink(),false);const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
  }
});

test('failed intent or launch-authorization commit creates zero processes',async()=>{
  for(const fail of ['intent','authorization']){
    const root=mkdtempSync(join(tmpdir(),'dco-consult-'));const runtime=new InertConsultRuntime(root,'create');const db=new DatabaseSync(join(root,'consult.sqlite'));
    let calls=0;const original=childProcess.spawn;
    try{
      const condition=fail==='authorization'?" WHEN NEW.payload LIKE '%\"phase\":\"authorized\"%' ":' ';
      db.exec(`CREATE TRIGGER injected BEFORE UPDATE ON state${condition}BEGIN SELECT RAISE(ABORT,'injected write failure'); END`);
      (childProcess as any).spawn=(...args:any[])=>{calls++;return (original as any)(...args);};syncBuiltinESMExports();
      await assert.rejects(()=>runtime.consult({taskId:'fixture',text:'synthetic'}));assert.equal(calls,0);
      const attempts=runtime.snapshot().attempts;assert.equal(attempts.length,fail==='intent'?0:1);
      if(fail==='authorization')assert.equal(attempts[0].phase,'intent');
    }finally{
      (childProcess as any).spawn=original;syncBuiltinESMExports();db.close();runtime.close();
      assert.equal(lstatSync(root).isSymbolicLink(),false);const actual=realpathSync(root),parent=realpathSync(tmpdir());
      assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
    }
  }
});

test('caller-supplied real-resource claims never reach process creation',async()=>{
  let calls=0;const original=childProcess.spawn;
  try{
    (childProcess as any).spawn=(...args:any[])=>{calls++;return (original as any)(...args);};syncBuiltinESMExports();
    const attempt=consultOfficial as (...args:unknown[])=>ReturnType<typeof consultOfficial>;
    assert.deepEqual(await attempt({authorized:true,resource:'team',executable:'claude.exe',model:'model'}),{status:'blocked',reason:'host_admission_denied',launchCount:0});
    assert.equal(calls,0);
  }finally{(childProcess as any).spawn=original;syncBuiltinESMExports();}
});

test('the pinned fixture is launched only after committed intent and authorization',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));const runtime=new InertConsultRuntime(root,'create');
  const db=new DatabaseSync(join(root,'consult.sqlite'));let launches=0;const original=childProcess.spawn;
  try{
    (childProcess as any).spawn=(executable:any,args:any,options:any)=>{
      launches++;const row=db.prepare('SELECT payload FROM state WHERE id=1').get() as any;const state=JSON.parse(row.payload);
      assert.deepEqual(state.events.map((x:any)=>x.type),['intent','launch_authorized']);
      assert.equal(state.attempts[0].phase,'authorized');assert.equal(state.attempts[0].launchConsumed,true);
      assert.equal(executable,process.execPath);assert.match(args[0],/claude-synthetic\.cjs$/);assert.equal(args[1],'normal');
      assert.equal(args.length,2);assert.equal(options.shell,false);return (original as any)(executable,args,options);
    };syncBuiltinESMExports();
    const result=await runtime.consult({taskId:'ordered',text:'synthetic'});assert.equal(result.status,'usable_inert');assert.equal(launches,1);
    await assert.rejects(()=>runtime.consult({taskId:'ordered',text:'synthetic'}));assert.equal(launches,1);
  }finally{
    (childProcess as any).spawn=original;syncBuiltinESMExports();db.close();runtime.close();
    const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());
    assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
  }
});

test('post-launch journal failure retains the attempt on restart and does not release',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));const runtime=new InertConsultRuntime(root,'create');
  const db=new DatabaseSync(join(root,'consult.sqlite'));let launches=0;const original=childProcess.spawn;
  try{
    (childProcess as any).spawn=(...args:any[])=>{
      launches++;db.exec("CREATE TRIGGER injected BEFORE UPDATE ON state BEGIN SELECT RAISE(ABORT,'injected write failure'); END");
      return (original as any)(...args);
    };syncBuiltinESMExports();
    const result=await runtime.consult({taskId:'write-failure',text:'synthetic'});assert.equal(result.status,'unknown');assert.equal(launches,1);
    assert.equal('content' in result,false);assert.throws(()=>runtime.release(result.attempt),/unavailable/);
    const attempt=runtime.snapshot().attempts[0];assert.equal(attempt.phase,'authorized');assert.equal(attempt.allocation,1);
    db.exec('DROP TRIGGER injected');runtime.close();const resumed=new InertConsultRuntime(root,'resume');
    try{
      const persisted=resumed.snapshot().attempts[0];assert.equal(persisted.phase,'unknown');assert.equal(persisted.allocation,1);
      await assert.rejects(()=>resumed.consult({taskId:'write-failure',text:'synthetic'}));assert.equal(launches,1);
    }finally{resumed.close();}
  }finally{
    (childProcess as any).spawn=original;syncBuiltinESMExports();db.close();runtime.close();
    const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());
    assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
  }
});
