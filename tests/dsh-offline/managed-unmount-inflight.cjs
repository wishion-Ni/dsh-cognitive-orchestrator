'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
const script=async function*(options,index){
 if(index===1){const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'inflight-unmount',name:'dco_delegate',arguments:args};yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;}
 yield {type:'finish',reason:{kind:'stop'}};
};
(async()=>{
 const h=await createSyntheticLauncher(script,'manual',{observeResult:true});
 const execution=h.send('synthetic in-flight unmount').then(()=>({settled:'idle'}),e=>({settled:'error',message:String(e.message)}));
 await h.whenMockStarted();const result=await h.dispose(true),outcome=await execution;
 assert.equal(result.pending,false);assert.equal(result.receipts,0);
 assert.equal(result.snapshot.providerCalls,1);assert.ok(result.snapshot.events.some(e=>e.type==='cancelled'));
 assert.ok(result.snapshot.quarantine.some(q=>q.attemptId==='attempt-1'));
 assert.ok(!JSON.stringify(result.events).includes('synthetic result'));
 console.log(JSON.stringify({outcome:outcome.settled,receipts:result.receipts,pending:result.pending,quarantined:true,managedCounts:result.managedCounts,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
