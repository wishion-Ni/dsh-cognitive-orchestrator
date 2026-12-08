import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSyntheticMvpGate,classifySyntheticResult} from '../src/dsh/synthetic-mvp-mode.ts';
import {createSyntheticAdapter} from '../src/providers/claude-code.ts';

const host={current:true,allowAuto:true};
const closed=(code=7)=>({dispatch:'possibly_sent',creationAttempted:true,spawnObserved:true,exitObserved:true,complete:true,reason:'closed',signal:null,exitCode:code});
test('off is default; manual and auto require trusted scope and remain synthetic',()=>{
 const gate=createSyntheticMvpGate();
 assert.deepEqual(gate.decide('user',host),{dispatch:false,status:'disabled',fallback:'direct'});
 gate.configure('manual');assert.equal(gate.decide('user',host).dispatch,true);
 assert.equal(gate.decide('auto',host).dispatch,false);
 assert.equal(gate.decide('user',{current:false,allowAuto:true}).dispatch,false);
 gate.configure('auto');assert.equal(gate.decide('auto',{current:true,allowAuto:false}).dispatch,false);
 assert.equal(gate.decide('auto',host).dispatch,true);
 assert.throws(()=>gate.configure('real' as never));
});
test('only explicit synthetic quota fixture suspends; reset needs action and authority',()=>{
 const gate=createSyntheticMvpGate();gate.configure('manual');
 assert.equal(classifySyntheticResult(closed(),null,'fixture:quota'),'quota_exhausted');
 gate.observe('quota_exhausted');assert.equal(gate.decide('user',host).dispatch,false);
 assert.equal(gate.decide('user',host).fallback,'direct');
 assert.throws(()=>gate.observe('available'));assert.throws(()=>gate.resumeQuota('user',false));
 gate.resumeQuota('user',true);assert.equal(gate.decide('user',host).dispatch,true);
 gate.observe('quota_exhausted');gate.resumeQuota('reset_evidence',true);assert.equal(gate.status(),'available');
});
test('synthetic failure codes, missing response and ambiguous status remain distinct',()=>{
 const controls=[['fixture:authentication','authentication_required'],['fixture:temporary','temporarily_unavailable'],
  ['fixture:billing-risk','billing_risk'],['fixture:known-failure','known_failure']];
 for(const [code,status] of controls)assert.equal(classifySyntheticResult(closed(),null,code),status);
 assert.equal(classifySyntheticResult(closed(),null,'unrecognized'),'known_failure');
 assert.equal(classifySyntheticResult(closed(0),null),'known_failure');
 assert.equal(classifySyntheticResult({...closed(0),reason:'timeout'},null,'fixture:quota'),'unknown_in_flight');
 assert.equal(classifySyntheticResult({...closed(0),complete:false},null,'fixture:quota'),'unknown_in_flight');
 assert.equal(classifySyntheticResult({...closed(0),dispatch:'not_sent'},null),'unknown_in_flight');
 const gate=createSyntheticMvpGate();gate.configure('auto');gate.observe('unknown_in_flight');
 assert.equal(gate.decide('auto',host).dispatch,false);assert.throws(()=>gate.observe('available'));
 assert.throws(()=>gate.resumeQuota('user',true));
});
test('reviewed fixture adapter produces bounded synthetic result with no live route',async()=>{
 const r=await createSyntheticAdapter('normal')({text:'public synthetic task'},{timeoutMs:5000});
 assert.equal(r.response?.candidate,'public synthetic task');
 assert.equal(classifySyntheticResult(r.process,r.response),'available');
 assert.equal(r.response?.evidence.publicationAuthorization,false);
 assert.equal(r.response?.usage.cost.actualIncremental,null);
 assert.equal(r.process.remote,'unknown_in_flight');
 assert.throws(()=>createSyntheticAdapter('claude.exe'));
});

test('actual inert timeout and malformed result fail closed without redispatch',async()=>{
 let invocations=0;const adapter=createSyntheticAdapter('hang');
 const run=async()=>{invocations++;return adapter({text:'synthetic'},{timeoutMs:200});};
 const timed=await run(),gate=createSyntheticMvpGate();gate.configure('manual');
 gate.observe(classifySyntheticResult(timed.process,timed.response));
 assert.equal(gate.status(),'unknown_in_flight');assert.equal(gate.decide('user',host).dispatch,false);
 assert.equal(invocations,1);assert.throws(()=>gate.resumeQuota('user',true));
 const invalid=await createSyntheticAdapter('invalid-utf8')({text:'synthetic'},{timeoutMs:5000});
 assert.equal(invalid.response,null);assert.equal(classifySyntheticResult(invalid.process,invalid.response),'known_failure');
 const failed=await createSyntheticAdapter('exit-nonzero')({text:'synthetic'},{timeoutMs:5000});
 assert.equal(failed.response,null);assert.equal(classifySyntheticResult(failed.process,failed.response),'known_failure');
});
