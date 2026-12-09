import {test} from 'node:test';
import assert from 'node:assert/strict';
import {foldTurnUsage,normalizeUsage,usageOfEvent} from '../src/telemetry/contracts.ts';

const usageEvent=(input:number|null,output:number|null,cacheRead:number|null=0,cacheWrite:number|null=0,
  reasoning:number|null=0,total:number|null=null,provider='deepseek-account',model='deepseek-flash')=>({
  type:'assistant/message',data:{turn:1,step:1,message:{source:{provider,model}},usage:total===null?{
    inputTokens:input,outputTokens:output,cacheReadTokens:cacheRead,cacheWriteTokens:cacheWrite,reasoningTokens:reasoning,
  }:{inputTokens:input,outputTokens:output,cacheReadTokens:cacheRead,cacheWriteTokens:cacheWrite,reasoningTokens:reasoning,totalTokens:total}},
});
const retry=()=>({type:'llm/retry',data:{}});

test('usage normalization keeps unknown distinct from zero and validates reasoning/total',()=>{
  assert.deepEqual(normalizeUsage({inputTokens:0,outputTokens:0}),{inputTokens:0,outputTokens:0,
    cacheReadTokens:null,cacheWriteTokens:null,reasoningTokens:null,totalTokens:null});
  assert.equal(normalizeUsage({inputTokens:4,outputTokens:2,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:3}),null);
  assert.equal(normalizeUsage({inputTokens:4,outputTokens:2,totalTokens:1}),null);
  assert.equal(normalizeUsage({inputTokens:-1,outputTokens:2}),null);
  assert.equal(normalizeUsage({inputTokens:4,outputTokens:2,unknown:1}),null);
  assert.deepEqual(normalizeUsage({inputTokens:4,outputTokens:2,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:1,totalTokens:6}),
    {inputTokens:4,outputTokens:2,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:1,totalTokens:6});
});

test('complete turn folds attempts, caches, reasoning and routes without double counting output',()=>{
  const fold=foldTurnUsage([usageEvent(4,2,0,0,1),retry(),usageEvent(10,5,0,0,2)]);
  assert.equal(fold.coverage,'complete');assert.equal(fold.attempts,2);assert.equal(fold.sampled,2);
  assert.equal(fold.retries,1);assert.equal(fold.usage.inputTokens,14);assert.equal(fold.usage.outputTokens,7);
  assert.equal(fold.usage.reasoningTokens,3);assert.equal(fold.usage.totalTokens,21);
  assert.deepEqual(fold.routes,[{provider:'deepseek-account',model:'deepseek-flash'}]);
});

test('partial and missing usage are explicit rather than zero',()=>{
  const partial=foldTurnUsage([usageEvent(4,2,0,0,1),{type:'assistant/attempt',data:{turn:1,step:2,stream:[]}}]);
  assert.equal(partial.coverage,'partial');assert.equal(partial.attempts,2);assert.equal(partial.sampled,1);assert.equal(partial.invalid,1);
  assert.equal(partial.usage.inputTokens,4);assert.equal(partial.usage.outputTokens,2);assert.equal(partial.usage.totalTokens,null);
  const missing=foldTurnUsage([{type:'assistant/attempt',data:{stream:[]}}]);
  assert.equal(missing.coverage,'missing');assert.equal(missing.usage.inputTokens,null);
  assert.equal(foldTurnUsage([]).coverage,'missing');
});

test('retry events alone do not create usage attempts',()=>{
  const fold=foldTurnUsage([retry(),retry()]);
  assert.equal(fold.attempts,0);assert.equal(fold.retries,2);assert.equal(fold.coverage,'missing');
});

test('unsafe aggregated counts become unknown, not overflowed numbers',()=>{
  const large=usageEvent(Number.MAX_SAFE_INTEGER,0,0,0,0);
  const fold=foldTurnUsage([large,large]);
  assert.equal(fold.coverage,'complete');assert.equal(fold.usage.inputTokens,null);
  assert.equal(fold.usage.totalTokens,null);
});

test('attempt usage can be read from a stream when the message carries no direct usage',()=>{
  const event={type:'assistant/attempt',data:{stream:[{type:'text-delta'},{type:'usage',usage:{
    inputTokens:3,outputTokens:1,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0}}]}};
  assert.deepEqual(usageOfEvent(event),{inputTokens:3,outputTokens:1,cacheReadTokens:0,cacheWriteTokens:0,
    reasoningTokens:0,totalTokens:null});
});
