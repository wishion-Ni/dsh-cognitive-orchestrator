'use strict';
const assert=require('node:assert/strict'),{mock}=require('node:test'),{EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
const mode=process.argv[2],directory=process.argv[3];let child,kills=0,spawned=false,d;
mock.module('node:child_process',{namedExports:{spawn:()=>{
 if(mode==='exception')throw Error('synthetic indeterminate spawn error');
 child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stderr:new PassThrough(),stdin:new PassThrough(),kill:()=>{kills++;return true;}});
 process.nextTick(()=>child.emit('spawn'));return child;
}}});
const {fixture}=require('../fixtures/synthetic.ts'),{DurableOfflineCoordinator}=require('../src/durable.ts');
const {createR7SyntheticBackend,r7Identity}=require('../src/providers/r7-synthetic.ts');
(async()=>{
 const f=fixture();Object.assign(f.options.host,r7Identity);Object.assign(f.options.grant,r7Identity);
 const {mockOnly,...capability}=f.options.capability;f.options.capability={...capability,provider:r7Identity.provider,adapterVersion:r7Identity.adapterVersion,syntheticProcessOnly:true};
 const backend=createR7SyntheticBackend(mode==='fallback'?'hang':'normal',null,()=>{spawned=true;d.controller().cancel();});
 d=new DurableOfflineCoordinator(directory,{...f.options,syntheticBackend:backend},null,()=>true,'create');
 const result=await d.submit(f.request);assert.equal(result.status,mode==='fallback'?'cancelled':'unknown_in_flight');
 for(let i=0;i<80&&!backend.getProcessEvidence();i++)await new Promise(r=>setTimeout(r,50));
 const e=backend.getProcessEvidence();assert.ok(e);assert.equal(e.creationAttempted,true);assert.equal(e.dispatch,'possibly_sent');assert.equal(e.complete,false);assert.equal(backend.isQuiescent(),false);
 if(mode==='exception')assert.equal(e.reason,'spawn_exception');else{
  assert.equal(spawned,true);assert.equal(e.spawnObserved,true);assert.equal(e.reason,'cancelled');assert.equal(kills,1);
  child.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,stop_reason:'end_turn',terminal_reason:'completed',result:'late synthetic candidate',num_turns:1}));child.emit('exit',0,null);child.emit('close',0,null);await new Promise(r=>setImmediate(r));
  assert.equal(backend.isQuiescent(),false);assert.equal(backend.getProcessEvidence().complete,false);
 }
 const s=d.snapshot(),item=s.items[0];assert.equal(s.reservations,1);assert.throws(()=>d.controller().projectCandidate(item.coreLogicalId,item.coreAttemptId));
 assert.throws(()=>d.reconcile({attemptId:item.attemptId,quiescence:'confirmed',effects:'none',evidence:'synthetic'}),/quiescence/);
 assert.throws(()=>d.submit({...f.request,objective:'another'}),/in-flight|unresolved/);assert.equal(backend.invocations,1);assert.throws(()=>d.close(),/quiescence/);
 console.log('unresolved retained');process.exit(0);
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
