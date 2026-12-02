'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
function scripted(mode) {
 return async function*(options,index){
  if(index===1){
   const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'synthetic-delegate',name:'dco_delegate',arguments:args};
   yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
   yield {type:'block-end',index:0,block};yield {type:'usage',usage:{inputTokens:2,outputTokens:1,totalTokens:3,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0}};
   yield {type:'finish',reason:{kind:'tool-calls'}};return;
  }
  if(index===2){
   if(mode==='reported')yield {type:'usage',usage:{inputTokens:4,outputTokens:2,totalTokens:6,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:1}};
   yield {type:'finish',reason:{kind:'error',failure:{message:'synthetic failure',code:mode==='terminal'?'AUTH':'TRANSPORT'}}};return;
  }
  yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic retry success'};
  yield {type:'block-end',index:0,block:{type:'text',text:'synthetic retry success'}};
  yield {type:'usage',usage:{inputTokens:10,outputTokens:5,totalTokens:15,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:2}};
  yield {type:'finish',reason:{kind:'stop'}};
 };
}
async function scenario(mode,action){
 const h=await createSyntheticLauncher(scripted(mode),'success',{retry:true,...action?{retryAction:action}:{}});try{
  await h.send('synthetic retry after delegation');
  const s=h.stats();
  assert.equal(s.mockCalls,1);assert.equal(s.attempts,1);assert.equal(s.reservations,0);assert.equal(h.receipts().length,1);
  if(mode==='terminal'){assert.equal(s.calls,2);assert.equal(s.handoffs,2);assert.equal(s.retryEvents,0);}
  else if(action==='cancel'){assert.equal(s.calls,2);assert.ok(s.handoffs<=3);}
  else if(action){assert.equal(s.calls,2);assert.equal(s.handoffs,3);assert.equal(s.retryEvents,1);}
  else {assert.equal(s.calls,3);assert.equal(s.handoffs,3);assert.equal(s.retryEvents,1);}
  if(mode==='reported'&&!action){assert.equal(s.turnUsage?.totalTokens,24);assert.equal(s.turnUsage?.outputTokens,8);assert.equal(s.turnUsage?.reasoningTokens,3);}
  if(mode==='missing'&&!action)assert.equal(s.turnUsage,null);
  console.log(JSON.stringify({mode,action,calls:s.calls,handoffs:s.handoffs,mockCalls:s.mockCalls,attempts:s.attempts,reservations:s.reservations,receipts:h.receipts().length,retryEvents:s.retryEvents,retryObserved:s.retryObserved,turnUsage:s.turnUsage,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}
}
(async()=>{await scenario('reported',null);await scenario('missing',null);await scenario('terminal',null);for(const action of ['revoke','expire','cancel'])await scenario('missing',action)})().catch(e=>{console.error(e.stack);process.exitCode=1;});
