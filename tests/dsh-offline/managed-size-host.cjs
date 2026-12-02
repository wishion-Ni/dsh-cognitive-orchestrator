'use strict';const assert=require('node:assert/strict'),crypto=require('node:crypto');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts'),{manifest}=require('../../src/evidence.ts');
const script=async function*(options,index){
 if(index===1){const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'size-delegate',name:'dco_delegate',arguments:args};
  yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;}
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic done'};yield {type:'block-end',index:0,block:{type:'text',text:'synthetic done'}};yield {type:'finish',reason:{kind:'stop'}};
};
async function scenario(bytes){
 const h=await createSyntheticLauncher(script,'manual',{observeResult:true});try{
  const remaining=['界\n"'];const sample={status:'partial',logicalId:'logical-1',attemptId:'attempt-1',text:'',remaining,manifest:manifest('','revision-1','synthetic'),accepted:false};
  remaining[0]='REMAINING_SENTINEL_'+remaining[0];
  const filler='x'.repeat(bytes-Buffer.byteLength(JSON.stringify(sample),'utf8'));
  const expected={...sample,text:filler,manifest:manifest(filler,'revision-1','synthetic')},expectedJson=JSON.stringify(expected);
  assert.equal(Buffer.byteLength(expectedJson,'utf8'),bytes);
  const completion=h.send('synthetic size boundary');await h.whenMockStarted();h.resolveSynthetic(filler,remaining);await completion;
  const observed=h.observedResults(),receipts=h.receipts(),events=h.toolEvents();assert.equal(observed.length,1);
  if(bytes===8192){
   assert.equal(receipts.length,1);assert.equal(receipts[0].bytes,8192);
   assert.equal(receipts[0].sha256,crypto.createHash('sha256').update(expectedJson).digest('hex'));
   assert.ok(observed[0].content.some(c=>c.text===expectedJson));assert.ok(events.some(e=>e.message?.content?.some(c=>c.text===expectedJson)));
   assert.ok(h.messages(1).some(m=>m.role==='tool'&&m.content?.some(c=>c.text===expectedJson)));
  } else {
   assert.equal(receipts.length,0);assert.ok(!JSON.stringify(observed).includes(filler));assert.ok(!JSON.stringify(events).includes(filler));
   assert.equal(h.stats().calls,2);assert.equal(h.stats().mockCalls,1);
   assert.ok(!JSON.stringify(observed).includes('REMAINING_SENTINEL_'));assert.ok(!JSON.stringify(events).includes('REMAINING_SENTINEL_'));
   for(let i=0;i<h.stats().calls;i++){assert.ok(!JSON.stringify(h.messages(i)).includes(filler));assert.ok(!JSON.stringify(h.messages(i)).includes('REMAINING_SENTINEL_'));}
  }
  console.log(JSON.stringify({bytes,receipts:receipts.length,calls:h.stats().calls,mockCalls:h.stats().mockCalls,observerAndSessionChecked:true,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}
}
(async()=>{await scenario(8192);await scenario(8193)})().catch(e=>{console.error(e.stack);process.exitCode=1;});
