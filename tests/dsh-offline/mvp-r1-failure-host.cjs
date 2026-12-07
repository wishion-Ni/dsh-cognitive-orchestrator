'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs');
const {fixture}=require('../../fixtures/synthetic.ts');
const script=async function*(options,index){
 if(index===1){
  const request={...fixture().request,objective:'Review a bounded synthetic question'};
  const args=JSON.stringify({request:JSON.stringify(request)}),block={type:'tool-call',id:'manual',name:'dco_delegate',arguments:args};
  yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
  yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
 }
 const continued=JSON.stringify(options.messages).includes('known_failure');
 const text=continued?'continued direct after unavailable expert':'direct continuation';
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text};
 yield {type:'block-end',index:0,block:{type:'text',text}};yield {type:'finish',reason:{kind:'stop'}};
};
async function run(){
 const h=await createSyntheticLauncher(script,'known_failure',{safeFailures:true});
 try{
  await h.send('public synthetic task');
  const s=h.stats();
  assert.equal(s.calls,2);assert.equal(s.mockCalls,1);assert.equal(h.receipts().length,0);
  assert.ok(JSON.stringify(h.messages(1)).includes('known_failure'));
  assert.equal(h.toolEvents().some(e=>JSON.stringify(e).includes('known_failure')),true);
  console.log(JSON.stringify({case:'post-dispatch-failure',coordinatorRequests:s.calls,expertDispatches:s.mockCalls,
   receipts:h.receipts().length,continuedSameTask:true,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}
}
run().catch(e=>{console.error(e.stack);process.exitCode=1;});
