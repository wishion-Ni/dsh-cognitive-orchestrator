import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {SyntheticReleaseAuthority} from '../../src/dsh/release.ts';
import {createManagedDcoToolPlugin} from '../../src/dsh/managed-tool.ts';
import {createDcoProvider} from '../../src/dsh/provider.ts';
import {OfflineController} from '../../src/run.ts';
import {fixture} from '../../fixtures/synthetic.ts';

function setup(scenario='success') {
  const f=fixture(scenario),events=[],session={id:'session-1',snapshotEvents:()=>events.slice()},agent={session};
  const h=f.options.host,g=f.options.grant,expectedBinding={taskId:h.taskId,resourceId:h.resourceId,provider:h.provider,adapterVersion:h.adapterVersion,purpose:h.purpose,audience:h.audience,classification:h.classification,grantId:g.id,baseline:h.baseline,inputHashes:g.inputHashes,generation:0};
  let cwd='root',config='fixed',now=10,controller,tool;
  const provider=createDcoProvider(()=>controller=new OfflineController(f.options));provider.bindParent(agent);
  const authority=new SyntheticReleaseAuthority({agent,session,task:'task-synthetic',route:{provider:'dco-scripted',model:'synthetic'},
    cwd,config,readCwd:()=>cwd,readConfig:()=>config,now:()=>now,releaseExpires:100,executionExpires:100,classification:'synthetic',expectedBinding,allowedTargets:['session-history','result-observer','coordinator']});
  provider.bindManagedAuthority(authority);
  const managed=createManagedDcoToolPlugin(provider.toolProvider,x=>x,()=>authority);
  managed.apply({tools:{register:t=>{tool=t;}}});
  const abort=new AbortController(),exec={agent,signal:abort.signal,token:Symbol('exec')},args={request:JSON.stringify(f.request)};
  return {f,agent,session,provider,authority,managed,abort,exec,args,tool,controller:()=>controller,
    setCwd:value=>{cwd=value;events.push({type:'working-directory/change',seq:events.length});},
    setConfig:value=>config=value,setTime:value=>now=value};
}

test('managed Provider handle exposes status and staging but no candidate plaintext accessor',async()=>{
  const x=setup();x.authority.admit({agent:x.agent,session:x.session,task:'task-synthetic',token:x.exec.token,signal:x.abort.signal});
  const run=await x.provider.toolProvider.startManaged({parent:x.agent,signal:x.abort.signal,prompt:[{type:'text',text:JSON.stringify(x.f.request)}]},x.authority,x.exec.token);
  assert.equal(run.projectAfterDispose,undefined);assert.equal(run.bindingAfterDispose,undefined);
  const out=await run.result;assert.deepEqual(JSON.parse(out.output[0].text),{status:'completed'});
  await run.dispose();assert.deepEqual(run.stage(),{ready:true});
  assert.equal(x.authority.pending(),true);x.authority.dispose();
});
test('managed dispatch rejects missing, wrong, foreign and consumed admissions before Mock',async()=>{
  const x=setup(),req={parent:x.agent,signal:x.abort.signal,prompt:[{type:'text',text:JSON.stringify(x.f.request)}]};
  await assert.rejects(x.provider.toolProvider.startManaged(req,x.authority,x.exec.token),/admission/);
  assert.equal(x.controller(),undefined);
  x.authority.admit({agent:x.agent,session:x.session,task:'task-synthetic',token:x.exec.token,signal:x.abort.signal});
  await assert.rejects(x.provider.toolProvider.startManaged(req,x.authority,Symbol('wrong')),/admission/);
  await assert.rejects(x.provider.toolProvider.startManaged({...req,signal:new AbortController().signal},x.authority,x.exec.token),/admission/);
  await assert.rejects(x.provider.toolProvider.startManaged({...req,parent:{session:x.session}},x.authority,x.exec.token),/admission/);
  const foreign=setup();await assert.rejects(x.provider.toolProvider.startManaged(req,foreign.authority,x.exec.token),/authority/);
  assert.equal(x.controller(),undefined);assert.equal(x.authority.pending(),true);
  const run=await x.provider.toolProvider.startManaged(req,x.authority,x.exec.token);await run.result;await run.dispose();run.stage();
  x.authority.publish({agent:x.agent,session:x.session,token:x.exec.token});
  await assert.rejects(x.provider.toolProvider.startManaged(req,x.authority,x.exec.token),/admission/);
  assert.equal(x.controller().snapshot().providerCalls,1);foreign.authority.dispose();x.authority.dispose();
});
test('changed cwd after admission denies managed dispatch before controller creation',async()=>{
  const x=setup(),req={parent:x.agent,signal:x.abort.signal,prompt:[{type:'text',text:JSON.stringify(x.f.request)}]};
  x.authority.admit({agent:x.agent,session:x.session,task:'task-synthetic',token:x.exec.token,signal:x.abort.signal});
  x.setCwd('other');await assert.rejects(x.provider.toolProvider.startManaged(req,x.authority,x.exec.token),/context changed|admission/);
  assert.equal(x.controller(),undefined);x.authority.dispose();
});

for(const scenario of ['success','partial'])test('managed '+scenario+' result is released once with exact receipt',async()=>{
  const x=setup(scenario);assert.deepEqual(await x.tool.execute(x.args,x.exec),{ready:true});
  const out=x.tool.finalizeContent(x.exec,{isError:false}),json=out[0].text,parsed=JSON.parse(json);
  assert.equal(parsed.status,scenario==='partial'?'partial':'completed');
  assert.equal(parsed.text,'synthetic result');assert.equal(parsed.accepted,false);
  if(scenario==='partial')assert.deepEqual(parsed.remaining,['finish remaining synthetic work']);
  assert.equal(x.authority.receipts().length,1);assert.equal(x.authority.receipts()[0].sha256,createHash('sha256').update(json).digest('hex'));
  assert.equal(JSON.parse(x.tool.finalizeContent(x.exec,{isError:false})[0].text).status,'quarantined');
  assert.equal(x.authority.receipts().length,1);x.managed.dispose();x.authority.dispose();
});
for(const [name,change] of [
 ['cancel',x=>x.abort.abort()],['release revoke',x=>x.authority.revokeRelease()],['expiry',x=>x.setTime(100)],
 ['cwd',x=>x.setCwd('other')],['cwd change and restore',x=>{x.setCwd('other');x.setCwd('root');}],['config',x=>x.setConfig('other')],
 ['input',x=>x.controller().changeInput('note','changed')],['revision',x=>x.controller().changeBaseline('changed')],
])test('managed finalizer denies '+name,async()=>{
  const x=setup();await x.tool.execute(x.args,x.exec);change(x);
  assert.equal(JSON.parse(x.tool.finalizeContent(x.exec,{isError:false})[0].text).status,'quarantined');
  assert.equal(x.authority.receipts().length,0);x.managed.dispose();x.authority.dispose();
});
test('unauthorized directory and forged token deny before or at release',async()=>{
  const x=setup();x.setCwd('other');await assert.rejects(x.tool.execute(x.args,x.exec),/context changed/);assert.equal(x.controller(),undefined);
  const y=setup();await y.tool.execute(y.args,y.exec);
  assert.equal(JSON.parse(y.tool.finalizeContent({...y.exec,token:Symbol('fake')},{isError:false})[0].text).status,'quarantined');
  assert.equal(y.authority.receipts().length,0);assert.equal(JSON.parse(y.tool.finalizeContent(y.exec,{isError:false})[0].text).status,'completed');
});
test('omitted finalizer disposal clears slot without publishing',async()=>{
  const x=setup();await x.tool.execute(x.args,x.exec);assert.equal(x.managed.pending(),true);x.managed.dispose();assert.equal(x.managed.pending(),false);
  assert.equal(x.authority.pending(),false);assert.equal(x.authority.receipts().length,0);
  assert.equal(JSON.parse(x.tool.finalizeContent(x.exec,{isError:false})[0].text).status,'quarantined');
});
test('error finalization clears and fences the candidate without receipt',async()=>{
  const x=setup();await x.tool.execute(x.args,x.exec);
  assert.equal(JSON.parse(x.tool.finalizeContent(x.exec,{isError:true})[0].text).status,'quarantined');
  assert.equal(x.authority.pending(),false);assert.equal(x.authority.receipts().length,0);
  assert.throws(()=>x.controller().integrate('logical-1'),/fenced|stale/);
});
test('concurrent request cannot claim release or controller slot',async()=>{
  const x=setup('manual'),first=x.tool.execute(x.args,x.exec);
  await assert.rejects(x.tool.execute(x.args,{...x.exec,token:Symbol('other')}),/unavailable/);
  x.controller().resolveMock();await first;assert.equal(x.controller().snapshot().providerCalls,1);
  assert.equal(JSON.parse(x.tool.finalizeContent(x.exec,{isError:false})[0].text).status,'completed');
});
for(const timing of ['before-handle','after-handle'])test('cleanup fences the exact running attempt '+timing,async()=>{
  const x=setup('manual'),first=x.tool.execute(x.args,x.exec);
  if(timing==='after-handle')await new Promise(resolve=>setImmediate(resolve));
  assert.equal(x.controller().snapshot().providerCalls,1);
  x.managed.dispose();
  await assert.rejects(first,/cancelled|quiescence/);
  assert.equal(x.abort.signal.aborted,false);
  const stopped=x.controller().snapshot();
  assert.equal(stopped.inFlight,true);assert.equal(stopped.currentPhase,'stopped');assert.equal(stopped.reservations,1);
  assert.throws(()=>x.controller().integrate('logical-1'));
  assert.throws(()=>x.controller().handoff('logical-1','missing'));
  assert.throws(()=>x.controller().acceptByHost('logical-1','revision-1'));
  const abortB=new AbortController(),execB={agent:x.agent,signal:abortB.signal,token:Symbol('B')};
  const argsB={request:JSON.stringify({...x.f.request,objective:'different B'})};
  await assert.rejects(x.tool.execute(argsB,execB));
  assert.equal(x.controller().snapshot().providerCalls,1);assert.equal(x.authority.receipts().length,0);
  x.controller().resolveMock();await new Promise(resolve=>setImmediate(resolve));
  const settled=x.controller().snapshot();assert.equal(settled.inFlight,false);assert.equal(settled.reservations,0);
  assert.ok(settled.quarantine.some(q=>q.attemptId==='attempt-1'));assert.throws(()=>x.controller().integrate('logical-1'));
  const retryB={...execB,token:Symbol('B after settlement')};
  const second=x.tool.execute(argsB,retryB);x.controller().resolveMock();await second;
  const out=JSON.parse(x.tool.finalizeContent(retryB,{isError:false})[0].text);
  assert.equal(out.status,'completed');assert.equal(out.attemptId,'attempt-2');
  assert.equal(x.authority.receipts().length,1);assert.equal(x.controller().snapshot().providerCalls,2);
});
test('directory change and restore during delegation denies before release',async()=>{
  const x=setup('manual'),first=x.tool.execute(x.args,x.exec);x.setCwd('other');x.setCwd('root');x.controller().resolveMock();
  await assert.rejects(first,/invalidated/);assert.equal(x.authority.receipts().length,0);assert.equal(x.managed.pending(),false);
});
test('cancelled ready candidate cannot integrate and old finalizer cannot disturb a newer task',async()=>{
  const x=setup();await x.tool.execute(x.args,x.exec);x.abort.abort();
  assert.throws(()=>x.controller().integrate('logical-1'),/fenced|stale/);
  const abortB=new AbortController(),execB={agent:x.agent,signal:abortB.signal,token:Symbol('new')};
  const argsB={request:JSON.stringify({...x.f.request,objective:'different synthetic objective'})};
  await x.tool.execute(argsB,execB);const before=x.controller().snapshot();
  assert.equal(JSON.parse(x.tool.finalizeContent(x.exec,{isError:false})[0].text).status,'quarantined');
  assert.equal(JSON.parse(x.tool.finalizeContent(execB,{isError:false})[0].text).status,'completed');
  const after=x.controller().snapshot();assert.equal(after.providerCalls,2);assert.equal(after.reservations,before.reservations);assert.equal(x.authority.receipts().length,1);
});
