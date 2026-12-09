import {test} from 'node:test';
import assert from 'node:assert/strict';
import {foldTurnUsage,normalizeUsage,usageOfEvent} from '../src/telemetry/contracts.ts';

const turnEvents=(events:any[])=>[
  {type:'turn/start',data:{turn:1}},
  {type:'step/start',data:{turn:1,step:1}},
  ...events,
  {type:'step/end',data:{turn:1,step:1}},
  {type:'turn/end',data:{turn:1,reason:{kind:'completed'}}},
];
const usage=(input:number,output:number,cacheRead=0,cacheWrite=0,reasoning=0,total:number|null=null)=>total===null?{
  inputTokens:input,outputTokens:output,cacheReadTokens:cacheRead,cacheWriteTokens:cacheWrite,reasoningTokens:reasoning,
}:{inputTokens:input,outputTokens:output,cacheReadTokens:cacheRead,cacheWriteTokens:cacheWrite,reasoningTokens:reasoning,totalTokens:total};
const message=(input:number,output:number,cacheRead=0,cacheWrite=0,reasoning=0,total:number|null=null)=>({
  type:'assistant/message',data:{turn:1,step:1,message:{source:{provider:'deepseek-account',model:'deepseek-flash'}},
    usage:usage(input,output,cacheRead,cacheWrite,reasoning,total)},
});
const attempt=(input:number|null,output:number|null,cacheRead:number|null=0,cacheWrite:number|null=0,reasoning:number|null=0)=>({
  type:'assistant/attempt',data:{turn:1,step:1,stream:input===null?[]:[{type:'chunk',chunk:{type:'usage',usage:usage(input!,output!,cacheRead!,cacheWrite!,reasoning!)}}]},
});
const retry=()=>({type:'llm/retry',data:{turn:1,step:1}});
const retryStarted=()=>({type:'llm/retry-started',data:{turn:1,step:1}});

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
  const fold=foldTurnUsage(turnEvents([attempt(4,2),retry(),retryStarted(),message(10,5)]));
  assert.equal(fold.coverage,'complete');assert.equal(fold.attempts,2);assert.equal(fold.sampled,2);
  assert.equal(fold.retries,1);assert.equal(fold.usage.inputTokens,14);assert.equal(fold.usage.outputTokens,7);
  assert.equal(fold.usage.reasoningTokens,0);assert.equal(fold.usage.totalTokens,21);
  assert.deepEqual(fold.routes,[{provider:'deepseek-account',model:'deepseek-flash'}]);
  assert.equal(fold.attribution,'unknown');
});

test('partial and missing usage are explicit rather than zero',()=>{
  const partial=foldTurnUsage([
    {type:'turn/start',data:{turn:1}},{type:'step/start',data:{turn:1,step:1}},message(4,2),
    {type:'step/end',data:{turn:1,step:1}},{type:'step/start',data:{turn:1,step:2}},attempt(null,null),
    {type:'step/end',data:{turn:1,step:2}},{type:'turn/end',data:{turn:1,reason:{kind:'completed'}}},
  ]);
  assert.equal(partial.coverage,'partial');assert.equal(partial.usage.inputTokens,null);assert.equal(partial.usage.totalTokens,null);
  assert.equal(partial.known.inputTokens,4);assert.equal(partial.fieldCoverage.inputTokens,'known_subtotal');
  const missing=foldTurnUsage(turnEvents([attempt(null,null)]));
  assert.equal(missing.coverage,'missing');assert.equal(missing.usage.inputTokens,null);
  assert.equal(foldTurnUsage([]).coverage,'missing');
});

test('retry events alone do not create usage attempts',()=>{
  const fold=foldTurnUsage([retry(),retryStarted()]);
  assert.equal(fold.sampled,0);assert.equal(fold.attempts,1);assert.equal(fold.coverage,'missing');
});

test('unsafe aggregated counts become unknown, not overflowed numbers',()=>{
  const second={...message(Number.MAX_SAFE_INTEGER,0),data:{...message(Number.MAX_SAFE_INTEGER,0).data,step:2}};
  const fold=foldTurnUsage([
    {type:'turn/start',data:{turn:1}},{type:'step/start',data:{turn:1,step:1}},message(Number.MAX_SAFE_INTEGER,0),
    {type:'step/end',data:{turn:1,step:1}},{type:'step/start',data:{turn:1,step:2}},second,
    {type:'step/end',data:{turn:1,step:2}},{type:'turn/end',data:{turn:1,reason:{kind:'completed'}}},
  ]);
  assert.equal(fold.coverage,'complete');assert.equal(fold.usage.inputTokens,null);assert.equal(fold.usage.totalTokens,null);
});

test('attempt usage can be read from a stream when the message carries no direct usage',()=>{
  const event={type:'assistant/attempt',data:{turn:1,step:1,stream:[{type:'text-chunks'},{type:'chunk',chunk:{type:'usage',usage:{
    inputTokens:3,outputTokens:1,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0}}}]}};
  assert.deepEqual(usageOfEvent(event),{inputTokens:3,outputTokens:1,cacheReadTokens:0,cacheWriteTokens:0,
    reasoningTokens:0,totalTokens:null});
});

test('duplicate or replayed settlements never become a complete exact total',()=>{
  const duplicate=foldTurnUsage([
    {type:'turn/start',data:{turn:1}},{type:'step/start',data:{turn:1,step:1}},message(4,2),
    {type:'assistant/message',data:{turn:1,step:1,message:{source:{provider:'deepseek-account',model:'deepseek-flash'}},usage:usage(4,2)}},
    {type:'step/end',data:{turn:1,step:1}},{type:'turn/end',data:{turn:1,reason:{kind:'completed'}}},
  ]);
  assert.equal(duplicate.coverage,'partial');assert.equal(duplicate.usage.totalTokens,null);
  assert.equal(duplicate.known.inputTokens,null);assert.equal(duplicate.known.totalTokens,null);
});

test('multiple provider/model routes are retained as mixed attribution',()=>{
  const second={...message(10,5),data:{...message(10,5).data,step:2,message:{source:{provider:'deepseek-account',model:'other-model'}}}};
  const fold=foldTurnUsage([
    {type:'turn/start',data:{turn:1}},{type:'step/start',data:{turn:1,step:1}},message(4,2),
    {type:'step/end',data:{turn:1,step:1}},{type:'step/start',data:{turn:1,step:2}},second,
    {type:'step/end',data:{turn:1,step:2}},{type:'turn/end',data:{turn:1,reason:{kind:'completed'}}},
  ]);
  assert.equal(fold.coverage,'complete');assert.equal(fold.attribution,'mixed');
  assert.deepEqual(fold.routes.map(route=>route.model).sort(),['deepseek-flash','other-model']);
});
