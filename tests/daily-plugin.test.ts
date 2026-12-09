import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apply,inject} from '../src/dsh/daily-plugin.ts';

test('daily plugin loads one human command and no model tool',async()=>{
  const bundle=await import('../bundle/dco-daily/index.js');
  assert.equal(typeof bundle.apply,'function');
  assert.deepEqual(bundle.inject,['commands','tools','llm','workingDirectory','sessionPersistence','sessionQuery','sessionProjections','storage','attachments','agentDefaultModel']);
  const commands:any[]=[];let effects=0;
  const ctx={commands:{register:(d:any)=>{commands.push(d);return()=>{};}},effect:(fn:any)=>{effects++;return fn();}};
  apply(ctx);
  assert.deepEqual(inject,['commands','tools','llm','workingDirectory','sessionPersistence','sessionQuery','sessionProjections','storage','attachments','agentDefaultModel']);
  assert.equal(commands.length,1);assert.equal(commands[0].name,'dco');assert.equal(effects,1);
  assert.equal((ctx as any).tools,undefined);
});
