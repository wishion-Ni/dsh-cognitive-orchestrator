'use strict';
const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
const script=async function*(options,index){
 if([1,2,4].includes(index)){const request={...fixture().request,objective:index===1?'old synthetic task':'new synthetic task'},args=JSON.stringify({request:JSON.stringify(request)}),block={type:'tool-call',id:'overlap-'+index,name:'dco_delegate',arguments:args};
  yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;}
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic done'};yield {type:'block-end',index:0,block:{type:'text',text:'synthetic done'}};yield {type:'finish',reason:{kind:'stop'}};
};
(async()=>{const h=await createSyntheticLauncher(script,'manual');try{
 const a=h.send('old');await h.whenMockStarted();await assert.rejects(h.send('concurrent'),/busy/);assert.equal(h.stats().mockCalls,1);
 h.cancelAttempt();await a;await h.send('new while old backend running');
 assert.equal(h.stats().mockCalls,1);assert.equal(h.receipts().length,0);
 h.resolveMock();await new Promise(r=>setImmediate(r));
 const b=h.send('new after settlement');const deadline=Date.now()+3000;while(h.stats().mockCalls<2&&Date.now()<deadline)await new Promise(r=>setTimeout(r,5));
 assert.equal(h.stats().mockCalls,2);h.resolveMock();await b;
 assert.equal(h.receipts().length,1);assert.equal(h.receipts()[0].attemptId,'attempt-2');
 console.log(JSON.stringify({busyRejected:true,stoppedBackendRejected:true,quiescentNewReleased:true,mockCalls:h.stats().mockCalls,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
}finally{await h.dispose();}})().catch(e=>{console.error(e.stack);process.exitCode=1;});
