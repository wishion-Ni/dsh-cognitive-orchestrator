'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
const script=async function*(options,index){
 if(index===1){const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'synthetic-delegate',name:'dco_delegate',arguments:args};yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;}
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic derived summary'};
 yield {type:'block-end',index:0,block:{type:'text',text:'synthetic derived summary'}};yield {type:'finish',reason:{kind:'stop'}};
};
async function main(){const h=await createSyntheticLauncher(script,'success',{compaction:true});try{
 await h.send('synthetic delegation');assert.equal(h.receipts().length,1);
 await h.send('synthetic follow-up '+ 'x'.repeat(2000));await h.send('synthetic follow-up '+ 'y'.repeat(2000));
 const before=h.stats();const outcome=await h.compact();assert.notEqual(outcome,null);
 const after=h.stats();assert.equal(after.calls,before.calls+1);
 await h.send('synthetic after compaction');
 console.log(JSON.stringify({compacted:true,requestsBefore:before.calls,requestsAfter:h.stats().calls,receipts:h.receipts().length,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}}
async function denied(){const h=await createSyntheticLauncher(script,'success',{compaction:true});try{
 await h.send('synthetic delegation');await h.send('synthetic follow-up '+ 'x'.repeat(2000));await h.send('synthetic follow-up '+ 'y'.repeat(2000));
 const before=h.stats();h.revokeExecution();
 await assert.rejects(h.compact());
 const after=h.stats();assert.equal(after.calls,before.calls);assert.equal(after.handoffs,before.handoffs+1);assert.equal(h.receipts().length,1);
 console.log(JSON.stringify({compactionDeniedAfterExecutionRevocation:true,handoffs:after.handoffs,executions:after.calls,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}}
(async()=>{await main();await denied()})().catch(e=>{console.error(e.stack);process.exitCode=1;});
