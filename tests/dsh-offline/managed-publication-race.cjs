'use strict';const assert=require('node:assert/strict'),crypto=require('node:crypto');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
const script=async function*(options,index){
 if(index===1){const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'synthetic-delegate',name:'dco_delegate',arguments:args};
  yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;}
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic continuation'};
 yield {type:'block-end',index:0,block:{type:'text',text:'synthetic continuation'}};yield {type:'finish',reason:{kind:'stop'}};
};
async function scenario(action){
 const h=await createSyntheticLauncher(script,'partial',{observeResult:true,...action?{resultAction:action}:{}});try{
  await h.send('synthetic publication race');
  const seen=h.observedResults(),receipts=h.receipts(),events=h.toolEvents(),stats=h.stats();
  assert.equal(seen.length,1);assert.equal(seen[0].alreadyCommitted,false);assert.equal(receipts.length,1);
  const json=seen[0].content.find(x=>x.type==='text').text,parsed=JSON.parse(json);
  assert.equal(parsed.status,'partial');assert.deepEqual(parsed.remaining,['finish remaining synthetic work']);
  assert.equal(crypto.createHash('sha256').update(json).digest('hex'),receipts[0].sha256);
  assert.ok(events.some(e=>e.message?.content?.some(c=>c.text===json)));
  if(action==='revoke-execution'||action==='expire'){assert.equal(stats.calls,1);assert.equal(stats.handoffs,2);}
  else if(action==='cancel'){assert.equal(stats.calls,1);assert.equal(stats.handoffs,1);}
  else {assert.equal(stats.calls,2);assert.ok(h.messages(1).some(m=>m.role==='tool'&&m.content?.some(c=>c.text===json)));}
  assert.equal(stats.mockCalls,1);
  console.log(JSON.stringify({action,observerBeforeAppend:true,receipt:receipts.length,sessionMatches:true,calls:stats.calls,handoffs:stats.handoffs,mockCalls:stats.mockCalls,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}
}
(async()=>{for(const action of [null,'revoke-execution','revoke-release','expire','cancel'])await scenario(action)})().catch(e=>{console.error(e.stack);process.exitCode=1;});
