'use strict';
const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
function script(delegate){return async function*(options,index){
 if(delegate&&(index===1||index===3)){const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'durable-test-'+index,name:'dco_delegate',arguments:args};yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;}
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic response'};yield {type:'block-end',index:0,block:{type:'text',text:'synthetic response'}};yield {type:'finish',reason:{kind:'stop'}};
};}
async function run(mode){const h=await createSyntheticLauncher(script(mode!=='ordinary'),mode==='cancel'||mode==='success'?'manual':'success',{durableFault:['begin_fail','settle_fail','expiry','expiry_not_sent_fail','baseline'].includes(mode)?mode:'none',observeResult:true});try{
 if(mode==='success'||mode==='cancel'){
  const work=h.send('synthetic durable task');let timer;try{await Promise.race([h.whenMockStarted(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('mock did not start; stats '+JSON.stringify(h.stats()))),3000);})]);}finally{clearTimeout(timer);}const before=h.durableSnapshot();assert.equal(before.items[0].phase,'intent');assert.equal(h.stats().mockCalls,1);
  if(mode==='cancel')h.cancelAttempt();h.resolveMock();await work;await new Promise(r=>setImmediate(r));
  if(mode==='cancel'){assert.equal(h.receipts().length,0);assert.equal(h.durableSnapshot().items[0].phase,'cancelled');h.reconcileDurable();}else {assert.equal(h.receipts().length,1);assert.equal(h.durableSnapshot().items[0].phase,'completed');assert.equal(h.durableSnapshot().items[0].coreAttemptId,h.receipts()[0].attemptId);assert.equal(h.durableSnapshot().items[0].coreLogicalId,h.receipts()[0].logicalId);}
 }else{
  await h.send('synthetic durable task');
  if(mode==='ordinary'){assert.equal(h.stats().calls,1);assert.equal(h.stats().controllers,0);assert.equal(h.durableSnapshot(),null);}
  else if(mode==='begin_fail'||mode==='baseline'){assert.equal(h.stats().mockCalls,0);assert.equal(h.durableSnapshot().items.length,0);assert.equal(h.receipts().length,0);}
  else if(mode==='expiry'||mode==='expiry_not_sent_fail'){assert.equal(h.stats().mockCalls,0);assert.equal(h.receipts().length,0);assert.equal(h.durableSnapshot().items[0].phase,mode==='expiry'?'not_sent':'intent');assert.equal(h.durableSnapshot().reservations,mode==='expiry'?0:1);if(mode==='expiry_not_sent_fail')h.reconcileDurable();}
  else {assert.equal(h.stats().mockCalls,1);assert.equal(h.durableSnapshot().items[0].phase,'intent');assert.equal(h.receipts().length,0);await h.send('retry while uncertain');assert.equal(h.stats().mockCalls,1);assert.equal(h.receipts().length,0);h.reconcileDurable();}
 }
 if(mode!=='success'){assert.ok(!JSON.stringify(h.toolEvents()).includes('synthetic result'));for(let i=0;i<h.stats().calls;i++)assert.ok(!JSON.stringify(h.messages(i)).includes('synthetic result'));}
 assert.equal(h.fork,undefined);assert.equal(h.restore,undefined);assert.equal(h.root,undefined);
 console.log(JSON.stringify({mode,calls:h.stats().calls,mockCalls:h.stats().mockCalls,receipts:h.receipts().length,durableItems:h.durableSnapshot()?.items.length??0}));
 }finally{await h.dispose();}}
(async()=>{for(const mode of ['ordinary','success','begin_fail','settle_fail','cancel','expiry','expiry_not_sent_fail','baseline'])await run(mode);})().catch(e=>{console.error(e.stack);process.exitCode=1;});
