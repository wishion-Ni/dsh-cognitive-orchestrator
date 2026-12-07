'use strict';
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__?.r7SyntheticChild);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs');
const {ManualAttemptRecord}=require('../../src/consult/manual-record.ts');
const {fixture}=require('../../fixtures/synthetic.ts');
const mode=process.env.DCO_R7_TEST_MODE;
assert.ok(['normal','hang','exit-nonzero','cancel','invalid-utf8','stale','denied','recipient'].includes(mode));
const script=async function*(options,index){
 if(index===1){
  const request={...fixture().request,objective:'Review a bounded synthetic question'};
  const args=JSON.stringify({request:JSON.stringify(request)}),block={type:'tool-call',id:'manual',name:'dco_delegate',arguments:args};
  yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
  yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
 }
 const text=mode==='normal'?'continued with inert candidate':'continued after unavailable expert';
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text};
 yield {type:'block-end',index:0,block:{type:'text',text}};yield {type:'finish',reason:{kind:'stop'}};
};
async function run(){
 const h=await createSyntheticLauncher(script,'success',{safeFailures:true,manualMode:['stale','denied','recipient'].includes(mode)?'normal':mode,...(mode==='stale'?{staleBeforeRelease:true}:mode==='recipient'?{observeResult:true,resultAction:'revoke-execution'}:{})});
 try{
  if(mode==='denied')h.revokeRelease();
  const pending=h.send('public synthetic task');
  if(mode==='cancel'){await h.whenMockStarted();await new Promise(resolve=>setTimeout(resolve,100));h.revokeRelease();}
  await pending;const s=h.stats(),receipts=h.receipts();
  assert.ok(s.recipientChecks>=2);
  if(mode==='recipient'){assert.equal(s.calls,1);assert.equal(s.mockCalls,1);assert.equal(receipts.length,1);console.log(JSON.stringify({case:mode,recipientChecks:s.recipientChecks,coordinatorRequests:s.calls,receipts:receipts.length}));return;}
  assert.equal(s.calls,2);assert.equal(s.mockCalls,mode==='denied'?0:1);assert.equal(receipts.length,mode==='normal'?1:0);
  const msg=JSON.stringify(h.messages(1));
  if(mode==='normal')assert.ok(msg.includes('synthetic evidence only'));
  else assert.ok(msg.includes('unavailable')||msg.includes('quarantin')||msg.includes('unknown'));
  if(mode==='denied'){console.log(JSON.stringify({case:mode,coordinatorRequests:s.calls,expertDispatches:s.mockCalls,receipts:receipts.length,continuedSameTask:true}));return;}
  const db=new ManualAttemptRecord(process.env.DSH_HOME,'open');
  try{const rows=db.snapshot();assert.equal(rows.length,1);assert.equal(rows[0].reservation,'retained');assert.equal(rows[0].usage,'unknown');
   assert.throws(()=>db.begin({taskDigest:rows[0].task_digest,resourceDigest:rows[0].resource_digest,
    grantDigest:rows[0].grant_digest,authorizationDigest:rows[0].authorization_digest,allocationDigest:rows[0].allocation_digest,purpose:rows[0].purpose,executableDigest:rows[0].executable_digest,attemptId:randomUUID()}),/manual intent denied/);
  }finally{db.close();}
  console.log(JSON.stringify({case:mode,coordinatorRequests:s.calls,expertDispatches:s.mockCalls,receipts:receipts.length,
   recipientChecks:s.recipientChecks,continuedSameTask:true,retainedReservation:true,duplicateDenied:true,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}
}
const watchdog=setTimeout(()=>{console.error('inert host did not complete');process.exitCode=1;},10000);
run().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(()=>clearTimeout(watchdog));
