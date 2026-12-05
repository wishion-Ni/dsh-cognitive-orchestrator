'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
assert.equal(globalThis.__DCO_OFFLINE_GUARD__.r7SyntheticChild,true);
const cp=require('node:child_process');
assert.throws(()=>cp.spawn('claude.exe',[],{shell:false}),/offline guard/);
assert.throws(()=>cp.spawn(process.execPath,['-e',''],{shell:false}),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
const {canonical,digest}=require('../../src/contracts.ts');
function script(delegate){return async function*(options,index){
 if(delegate&&index===1){const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'r7-test-call',name:'dco_delegate',arguments:args};yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;}
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic scripted response'};yield {type:'block-end',index:0,block:{type:'text',text:'synthetic scripted response'}};yield {type:'finish',reason:{kind:'stop'}};
};}
async function run(mode){
 const backend=mode==='cancel'?'hang':mode==='bad-output'?'invalid-utf8':'normal';
 const fault=['begin_fail','settle_fail','expiry','expiry_not_sent_fail','baseline'].includes(mode)?mode:'none';
 const h=await createSyntheticLauncher(script(mode!=='ordinary'),'success',{r7:backend,r7Large:mode==='oversize',durableFault:fault,observeResult:true});
 try{
  if(mode==='cancel'){
   const work=h.send('synthetic r7 task');let timer;
   try{await Promise.race([h.whenR7Spawned(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('synthetic subprocess spawn was not observed')),3000);})]);}finally{clearTimeout(timer);}
   assert.equal(h.r7BeforeLaunch().phase,'intent');h.cancelAttempt();await work;
   for(let i=0;i<40&&!h.r7Quiescent();i++)await new Promise(r=>setTimeout(r,50));
   assert.equal(h.r7Quiescent(),true);await new Promise(r=>setImmediate(r));assert.equal(h.r7Process().spawnObserved,true);assert.equal(h.r7Process().complete,true);assert.equal(h.r7Process().reason,'cancelled');
  }else await h.send('synthetic r7 task');
  const stats=h.stats(),snapshot=h.durableSnapshot(),receipts=h.receipts(),input=canonical(fixture().options.inputs);
  assert.equal(stats.mockCalls,0);
  if(mode==='ordinary'){
   assert.equal(stats.calls,1);assert.equal(stats.controllers,0);assert.equal(snapshot,null);assert.equal(stats.adapterCalls,0);assert.equal(receipts.length,0);
  }else if(mode==='success'){
   assert.equal(stats.calls,2);assert.equal(stats.controllers,1);assert.equal(stats.adapterCalls,1);assert.equal(receipts.length,1);
   assert.equal(h.r7BeforeLaunch().inputDigest,digest(input));assert.equal(snapshot.items[0].inputDigest,digest(input));assert.equal(snapshot.items[0].phase,'completed');assert.equal(snapshot.reservations,0);
   assert.equal(snapshot.items[0].coreAttemptId,receipts[0].attemptId);assert.equal(snapshot.items[0].coreLogicalId,receipts[0].logicalId);
   assert.equal(h.r7Process().spawnObserved,true);assert.equal(h.r7Process().complete,true);assert.equal(h.r7Process().remote,'unknown_in_flight');
   const events=h.toolEvents();const content=events.flatMap(e=>e.message?.content||[]).find(c=>c.type==='text'&&typeof c.text==='string'&&c.text.includes('"accepted":false'));
   assert.ok(content);const parsed=JSON.parse(content.text);assert.equal(parsed.text,input);assert.equal(parsed.manifest.origin,'r7-synthetic-subprocess');assert.equal(crypto.createHash('sha256').update(content.text).digest('hex'),receipts[0].sha256);
  }else{
   assert.equal(receipts.length,0);assert.ok(!JSON.stringify(h.toolEvents()).includes('synthetic evidence only'));
   if(mode==='oversize'){assert.equal(stats.adapterCalls,1);assert.equal(snapshot.items[0].phase,'completed');assert.equal(snapshot.reservations,0);assert.ok(!JSON.stringify(h.toolEvents()).includes('x'.repeat(100)));}
   else if(['begin_fail','baseline'].includes(mode)){assert.equal(stats.adapterCalls,0);assert.equal(snapshot.items.length,0);}
   else if(mode==='expiry'||mode==='expiry_not_sent_fail'){
    assert.equal(stats.adapterCalls,0);assert.equal(snapshot.items[0].phase,mode==='expiry'?'not_sent':'intent');assert.equal(snapshot.reservations,mode==='expiry'?0:1);
   }else {assert.equal(stats.adapterCalls,1);assert.equal(snapshot.reservations,1);assert.ok(['intent','cancelled','unknown_in_flight'].includes(snapshot.items[0].phase));}
   if(['expiry_not_sent_fail','settle_fail','bad-output','cancel'].includes(mode))h.reconcileDurable();
  }
  console.log(JSON.stringify({mode,requests:stats.calls,controllers:stats.controllers,mockCalls:stats.mockCalls,adapterCalls:stats.adapterCalls,spawnObserved:h.r7Process()?.spawnObserved??false,ledgerItems:snapshot?.items.length??0,receipts:receipts.length}));
 }finally{await h.dispose();}
}
(async()=>{for(const mode of ['ordinary','success','oversize','begin_fail','baseline','expiry','expiry_not_sent_fail','settle_fail','bad-output','cancel'])await run(mode);})().catch(e=>{console.error(e.stack);process.exitCode=1;});
