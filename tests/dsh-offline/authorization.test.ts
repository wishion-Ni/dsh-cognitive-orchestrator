import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {SyntheticReleaseAuthority} from '../../src/dsh/release.ts';

function setup(options={}) {
  let cwd='synthetic-root',config='fixed-profile',now=10,events=[];
  const session={id:'synthetic-session',snapshotEvents:()=>events.slice()},agent={session},signal=new AbortController();
  const binding={taskId:'task-synthetic',resourceId:'mock-resource',provider:'mock',adapterVersion:'mock-v1',purpose:'offline-test',audience:'synthetic',classification:'synthetic',grantId:'grant-1',baseline:'revision-1',inputHashes:{note:'synthetic'},generation:0};
  const authority=new SyntheticReleaseAuthority({agent,session,task:'task-synthetic',route:{provider:'dco-scripted',model:'synthetic'},
    cwd,config,readCwd:()=>cwd,readConfig:()=>config,now:()=>now,releaseExpires:100,executionExpires:100,
    classification:'synthetic',expectedBinding:binding,allowedTargets:['session-history','result-observer','coordinator','compaction'],...options});
  const token=Symbol('invocation'),candidate=(extra={})=>JSON.stringify({status:'completed',logicalId:'l1',attemptId:'a1',
    text:'synthetic',remaining:[],manifest:{sha256:'text-only'},accepted:false,...extra});
  const admit=()=>{authority.admit({agent,session,task:'task-synthetic',token,signal:signal.signal});authority.claimDispatch({agent,session,token,signal:signal.signal});};
  const stage=(json=candidate(),validate=()=>binding)=>authority.stage({token,logicalId:'l1',attemptId:'a1',json,binding,validate});
  const publish=()=>authority.publish({agent,session,token});
  const execute=()=>authority.checkExecution({agent,session,provider:'dco-scripted',model:'synthetic',purpose:'coordinator',signal:signal.signal});
  return {authority,agent,session,signal,token,candidate,admit,stage,publish,execute,binding,
    setCwd:v=>{cwd=v;events.push({type:'working-directory/change',seq:events.length});},setConfig:v=>config=v,setTime:v=>now=v};
}

for(const status of ['completed','partial'])test('single exact release for '+status,()=>{
  const x=setup(),json=x.candidate({status,remaining:status==='partial'?['界\nwork']:[]});
  x.admit();x.stage(json);const out=x.publish();
  assert.equal(out.json,json);assert.equal(out.receipt.sha256,createHash('sha256').update(json).digest('hex'));
  assert.equal(out.receipt.bytes,Buffer.byteLength(json));assert.equal(out.receipt.task,'task-synthetic');
  assert.equal(x.authority.receipts().length,1);assert.throws(()=>x.publish(),/unavailable/);x.authority.dispose();
});
test('a consumed execution token cannot be readmitted for a second release',()=>{
  const x=setup();x.admit();x.stage();x.publish();assert.throws(()=>x.admit(),/slot unavailable/);assert.equal(x.authority.receipts().length,1);
});
test('byte limit applies to complete UTF-8 JSON and releases exact boundary',()=>{
  const x=setup(),overhead=Buffer.byteLength(x.candidate({text:''}));x.admit();
  const json=x.candidate({text:'x'.repeat(8192-overhead)});assert.equal(Buffer.byteLength(json),8192);x.stage(json);assert.equal(x.publish().json,json);
  const y=setup();y.admit();assert.throws(()=>y.stage(y.candidate({remaining:['界'.repeat(3000)]})),/too large/);assert.equal(y.authority.pending(),false);
  x.authority.dispose();y.authority.dispose();
});
for(const [name,change] of [
 ['revoke',x=>x.authority.revokeRelease()],['cancel',x=>x.signal.abort()],['expiry',x=>x.setTime(100)],
 ['cwd',x=>x.setCwd('other')],['cwd change and restore',x=>{x.setCwd('other');x.setCwd('synthetic-root');}],
 ['config',x=>x.setConfig('other')],
])test('release rejects '+name+' before publication',()=>{
  const x=setup();x.admit();x.stage();change(x);assert.throws(()=>x.publish());assert.equal(x.authority.receipts().length,0);x.authority.dispose();
});
test('directory changes during delegation invalidate before candidate stage',()=>{
  const x=setup();x.admit();x.setCwd('other');x.setCwd('synthetic-root');assert.throws(()=>x.stage(),/invalidated/);assert.equal(x.authority.pending(),false);
});
test('forged token, wrong task or other session cannot use a release',()=>{
  const x=setup();assert.throws(()=>x.authority.admit({agent:x.agent,session:x.session,task:'other',token:x.token,signal:x.signal.signal}),/invalid/);
  x.admit();x.stage();assert.throws(()=>x.authority.publish({agent:x.agent,session:x.session,token:Symbol('forged')}),/unavailable/);
  assert.equal(JSON.parse(x.publish().json).logicalId,'l1');
  const y=setup();assert.throws(()=>y.authority.admit({agent:y.agent,session:{id:'other'},task:'task-synthetic',token:y.token,signal:y.signal.signal}),/identity/);
});
test('old or foreign token cannot clear a newer staged candidate',()=>{
  const x=setup();x.admit();x.stage();x.authority.cancelToken(x.token);
  const current=Symbol('current');
  x.authority.admit({agent:x.agent,session:x.session,task:'task-synthetic',token:current,signal:x.signal.signal});
  assert.throws(()=>x.authority.claimDispatch({agent:x.agent,session:x.session,token:x.token,signal:x.signal.signal}),/admission/);
  assert.equal(x.authority.pending(),true);
  x.authority.claimDispatch({agent:x.agent,session:x.session,token:current,signal:x.signal.signal});
  x.authority.stage({token:current,logicalId:'l1',attemptId:'a1',json:x.candidate(),binding:x.binding,validate:()=>x.binding});
  assert.throws(()=>x.authority.stage({token:x.token,logicalId:'l1',attemptId:'a1',json:x.candidate(),binding:x.binding,validate:()=>x.binding}),/invalid/);
  assert.throws(()=>x.authority.publish({agent:x.agent,session:x.session,token:x.token}),/unavailable/);
  assert.throws(()=>x.authority.publish({agent:{session:x.session},session:x.session,token:current}),/unavailable/);
  assert.equal(x.authority.pending(),true);
  assert.equal(JSON.parse(x.authority.publish({agent:x.agent,session:x.session,token:current}).json).logicalId,'l1');
  assert.equal(x.authority.receipts().length,1);x.authority.dispose();
});
test('invalid core validation or reentrant revocation consumes without receipt',()=>{
  const x=setup();x.admit();x.stage(x.candidate(),()=>{x.authority.revokeRelease();return x.binding;});
  assert.throws(()=>x.publish(),/invalidated/);assert.equal(x.authority.receipts().length,0);
});
test('core is checked again after trusted context reader mutates the core view',()=>{
  let armed=false,mutated=false;
  const x=setup({readConfig:()=>{if(armed)mutated=true;return 'fixed-profile';}});
  x.admit();x.stage(x.candidate(),()=>{if(mutated)return {...x.binding,baseline:'changed'};armed=true;return x.binding;});
  assert.throws(()=>x.publish(),/candidate validation failed/);assert.equal(x.authority.receipts().length,0);
});
test('wrong provider binding or changed grant cannot be staged or published',()=>{
  const x=setup();x.admit();
  assert.throws(()=>x.authority.stage({token:x.token,logicalId:'l1',attemptId:'a1',json:x.candidate(),binding:{...x.binding,grantId:'other'},validate:()=>x.binding}),/binding mismatch/);
  assert.equal(x.authority.pending(),false);
  const y=setup();y.admit();y.stage(y.candidate(),()=>({...y.binding,grantId:'other'}));assert.throws(()=>y.publish(),/validation failed/);assert.equal(y.authority.receipts().length,0);
});
test('newly admitted reconciled core generation is bound in the receipt',()=>{
  const x=setup();x.admit();const binding={...x.binding,generation:1};
  x.authority.stage({token:x.token,logicalId:'l1',attemptId:'a1',json:x.candidate(),binding,validate:()=>binding});
  assert.equal(x.publish().receipt.coreGeneration,1);
});
test('execution grant is separate from a release receipt',()=>{
  const x=setup();x.admit();x.stage();x.publish();assert.equal(x.execute(),true);
  x.authority.revokeExecution();assert.throws(()=>x.execute(),/execution grant/);assert.equal(x.authority.receipts().length,1);
});
test('execution denies wrong target, expired grant, cancellation and changed context',()=>{
  let x=setup();assert.throws(()=>x.authority.checkExecution({agent:x.agent,session:x.session,provider:'other',model:'synthetic',purpose:'coordinator',signal:x.signal.signal}),/execution grant/);
  assert.throws(()=>x.authority.checkExecution({agent:x.agent,session:x.session,provider:'dco-scripted',model:'synthetic',purpose:'other',signal:x.signal.signal}),/execution grant/);
  x.setTime(100);assert.throws(()=>x.execute(),/execution grant/);
  x=setup();x.signal.abort();assert.throws(()=>x.execute(),/execution grant/);
  x=setup();x.setConfig('other');assert.throws(()=>x.execute(),/context changed/);
  x=setup();x.setCwd('other');x.setCwd('synthetic-root');assert.throws(()=>x.execute(),/execution grant/);
});
test('restricted and unknown classifications and nonapproved destinations cannot construct synthetic authority',()=>{
  for(const classification of ['restricted','unknown','unverified'])assert.throws(()=>setup({classification}),/invalid synthetic host authority/);
  for(const allowedTargets of [['session-history','result-observer','external'],['session-history','result-observer','coordinator','other-session']])assert.throws(()=>setup({allowedTargets}),/invalid synthetic host authority/);
});
test('omitted finalizer expires a bounded pending slot and disposal clears it',async()=>{
  const x=setup({pendingTtlMs:10});x.admit();x.stage();await new Promise(r=>setTimeout(r,30));assert.equal(x.authority.pending(),false);
  assert.throws(()=>x.publish(),/unavailable/);const y=setup();y.admit();y.stage();y.authority.dispose();assert.equal(y.authority.pending(),false);assert.throws(()=>y.publish());
});
