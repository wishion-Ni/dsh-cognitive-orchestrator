import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDcoProvider} from '../../src/dsh/provider.ts';
import {OfflineController} from '../../src/run.ts';
import {fixture} from '../../fixtures/synthetic.ts';
import {syntheticResult} from '../../src/providers/mock.ts';
import {createHash} from 'node:crypto';

test('direct registry provider denies even a matching parent before controller and Mock',async()=>{
  const f=fixture(), agent={}, owned=createDcoProvider(()=>new OfflineController(f.options));
  owned.bindParent(agent);
  await assert.rejects(owned.provider.start({parent:agent,signal:new AbortController().signal,prompt:[{type:'text',text:JSON.stringify(f.request)}]}),/direct provider dispatch denied/);
  assert.equal(owned.metrics.controllers,0);
  assert.equal(owned.metrics.starts,0);
});

test('trusted intermediate contains safe status but neither body nor remaining work',async()=>{
  const f=fixture('partial'),agent={},owned=createDcoProvider(()=>new OfflineController(f.options));
  owned.bindParent(agent);
  const run=await owned.toolProvider.start({parent:agent,signal:new AbortController().signal,prompt:[{type:'text',text:JSON.stringify(f.request)}]});
  const result=await run.result;
  assert.deepEqual(JSON.parse(result.output[0].text),{status:'partial'});
  assert.doesNotMatch(JSON.stringify(result),/synthetic result|finish remaining synthetic work/);
  await run.dispose();
});

test('readiness before finalization does not project candidate plaintext',async()=>{
  const f=fixture('manual'),agent={};let controller;
  const owned=createDcoProvider(()=>controller=new OfflineController(f.options));
  owned.bindParent(agent);
  const run=await owned.toolProvider.start({parent:agent,signal:new AbortController().signal,prompt:[{type:'text',text:JSON.stringify(f.request)}]});
  controller.resolveMock();
  const intermediate=await run.result;
  assert.deepEqual(JSON.parse(intermediate.output[0].text),{status:'completed'});
  await run.dispose();
  assert.equal(run.checkAfterDispose(),true);
});

test('trusted full candidate digest binds exact serialized JSON including remaining and manifest',async()=>{
  const f=fixture('manual'),c=new OfflineController(f.options),p=c.submit(f.request);
  c.resolveMock(syntheticResult('partial',{text:'synthetic "answer"',remaining:['finish 界\nwork']}));
  const value=await p,encoded=c.projectCandidateEncoded(value.logicalId,value.attemptId),parsed=JSON.parse(encoded.json);
  assert.equal(encoded.sha256,createHash('sha256').update(encoded.json,'utf8').digest('hex'));
  assert.equal(encoded.bytes,Buffer.byteLength(encoded.json,'utf8'));
  assert.notEqual(encoded.sha256,parsed.manifest.sha256);
  assert.deepEqual(parsed.remaining,['finish 界\nwork']);
  assert.equal(Object.isFrozen(encoded),true);
  assert.notEqual(encoded.sha256,createHash('sha256').update(JSON.stringify({...parsed,remaining:['changed']})).digest('hex'));
  assert.notEqual(encoded.sha256,createHash('sha256').update(JSON.stringify({...parsed,manifest:{...parsed.manifest,origin:'changed'}})).digest('hex'));
});
