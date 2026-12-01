
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDcoProvider,createDcoProviderPlugin} from '../../src/dsh/provider.ts';
import {OfflineController} from '../../src/run.ts';
import {fixture} from '../../fixtures/synthetic.ts';

function setup(scenario='success',mutate=()=>{}) {
  const f=fixture(scenario);mutate(f);let created=0,instance;
  const adapter=createDcoProvider(()=>{created++;instance=new OfflineController(f.options);return instance;});
  const start=(r=f.request,signal=new AbortController().signal)=>adapter.provider.start({prompt:[{type:'text',text:JSON.stringify(r)}],signal});
  return {f,...adapter,start,created:()=>created,instance:()=>instance};
}
test('provider is lazy and exposes a single one-shot capability',()=>{let x=setup();assert.equal(x.created(),0);assert.equal(x.provider.name,'dco');assert.equal(x.provider.inheritsParentContext,false);assert.deepEqual(x.provider.capabilities,{agentOptions:false,agentPreset:false,outputSchema:false,depthLimit:false});assert.equal(x.provider.prepareContinuable,undefined);});
test('valid synthetic request reaches core and maps result then disposal',async()=>{let x=setup(),run=await x.start(),out=await run.result;assert.equal(out.stopReason,'completed');assert.equal(JSON.parse(out.output[0].text).status,'completed');assert.equal(x.instance().snapshot().providerCalls,1);await run.dispose();await run.dispose();assert.equal(x.metrics.disposed,1);});
test('malformed or forged request is rejected before controller creation',async()=>{let x=setup();await assert.rejects(x.start({...x.f.request,grant:'forged'}),/invalid delegation/);assert.equal(x.created(),0);assert.equal(x.metrics.starts,0);});
test('denied host grant cannot invoke the mock',async()=>{let x=setup('success',f=>f.options.grant.revoked=true);await assert.rejects(x.start(),/denied/);assert.equal(x.instance().snapshot().providerCalls,0);});
test('abort reaches controller, late completion remains fenced and dispose is conservative',async()=>{let x=setup('manual'),signal=new AbortController(),run=await x.start(x.f.request,signal.signal);signal.abort();assert.equal((await run.result).stopReason,'aborted');await assert.rejects(run.dispose(),/quiescence unknown/);x.instance().resolveMock();await new Promise(r=>setImmediate(r));assert.equal(x.instance().snapshot().quarantine.length,1);});
test('already aborted input is refused before controller creation',async()=>{let x=setup(),sig=new AbortController();sig.abort();await assert.rejects(x.start(x.f.request,sig.signal),/cancelled/);assert.equal(x.created(),0);});
test('plugin registration uses the supplied host registry once',()=>{let saved;let plugin=createDcoProviderPlugin(()=>{});plugin.apply({subagents:{registerProvider(p){saved=p;return ()=>{};}}});assert.equal(saved,plugin.provider);assert.deepEqual(plugin.apply.inject,['subagents']);});
test('native starts share one controller and cannot concurrently dispatch or repeat',async()=>{let x=setup('manual');let run=await x.start();await assert.rejects(x.start(),/denied/);assert.equal(x.created(),1);assert.equal(x.instance().snapshot().providerCalls,1);x.instance().resolveMock();assert.equal((await run.result).stopReason,'completed');await assert.rejects(x.start(),/denied/);assert.equal(x.instance().snapshot().providerCalls,1);await run.dispose();});
test('host factory cannot substitute an arbitrary provider for offline core',async()=>{let f=fixture(),x=createDcoProvider(()=>({submit(){throw Error('unexpected')}}));await assert.rejects(x.provider.start({prompt:[{type:'text',text:JSON.stringify(f.request)}],signal:new AbortController().signal}),/OfflineController required/);assert.equal(x.metrics.controllers,0);});
