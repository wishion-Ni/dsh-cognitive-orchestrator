'use strict';const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
const script=async function*(options,index){
 if(index<=2){const request={...fixture().request,objective:index===1?'old synthetic task':'new synthetic task'},args=JSON.stringify({request:JSON.stringify(request)}),block={type:'tool-call',id:'synthetic-'+index,name:'dco_delegate',arguments:args};
  yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;}
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic done'};yield {type:'block-end',index:0,block:{type:'text',text:'synthetic done'}};yield {type:'finish',reason:{kind:'stop'}};
};
async function main(){const h=await createSyntheticLauncher(script,'manual');try{
 const a=h.send('old synthetic task');await h.whenMockStarted();h.cancelAttempt();await a;
 assert.equal(h.receipts().length,0);h.resolveMock();await new Promise(r=>setImmediate(r));
 const b=h.send('new synthetic task');
 const deadline=Date.now()+3000;while(h.stats().mockCalls<2&&Date.now()<deadline)await new Promise(r=>setTimeout(r,5));
 assert.equal(h.stats().mockCalls,2,'new attempt must dispatch after old mock quiesces');
 h.resolveMock();await b;const receipts=h.receipts();
 assert.equal(receipts.length,1,'new attempt must release exactly once');
 assert.equal(receipts[0].logicalId,'logical-2');assert.equal(receipts[0].attemptId,'attempt-2');
 console.log(JSON.stringify({oldCancelled:true,newReceipts:receipts.length,newAttempt:receipts[0].attemptId,coreGeneration:receipts[0].coreGeneration,mockCalls:h.stats().mockCalls,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
