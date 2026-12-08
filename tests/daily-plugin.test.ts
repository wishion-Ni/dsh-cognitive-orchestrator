import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {apply,inject} from '../src/dsh/daily-plugin.ts';

test('daily plugin loads one human command and no model tool',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-daily-plugin-'));
  try{
    const bundle=await import('../bundle/dco-daily/index.js');
    assert.equal(typeof bundle.apply,'function');
    assert.deepEqual(bundle.inject,['commands']);
    const commands:any[]=[];let effects=0;
    const ctx={commands:{register:(d:any)=>{commands.push(d);return()=>{};}},effect:(fn:any)=>{effects++;return fn();}};
    apply(ctx,{root});
    assert.deepEqual(inject,['commands']);
    assert.equal(commands.length,1);assert.equal(commands[0].name,'dco');assert.equal(effects,1);
    assert.equal((ctx as any).tools,undefined);
    const session={id:'session-daily-plugin-1',snapshotEvents:()=>[]};
    const result=await commands[0].handler({agent:{session},rawInput:'status',signal:new AbortController().signal});
    assert.equal(result.kind,'success');assert.match(result.text,/off/);
  }finally{try{rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:50});}catch{}}
});
