'use strict';
const assert=require('node:assert/strict');
assert.equal(globalThis.__DCO_OFFLINE_GUARD__.r7SyntheticChild,true);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
function script(delegate){return async function*(options,index){
  if(delegate&&index===1){
    const request={...fixture().request,requestedScope:[]},args=JSON.stringify({request:JSON.stringify(request)});
    const block={type:'tool-call',id:'r15-fixture',name:'dco_delegate',arguments:args};
    yield {type:'block-start',index:0,blockType:'tool-call'};
    yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
    yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
  }
  yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic coordinator'};
  yield {type:'block-end',index:0,block:{type:'text',text:'synthetic coordinator'}};yield {type:'finish',reason:{kind:'stop'}};
};}
async function run(delegate){
  const h=await createSyntheticLauncher(script(delegate),'success',{r15:true,observeResult:true});
  try{
    await h.send('synthetic task');
    const stats=h.stats(),state=h.r15Snapshot(),receipts=h.receipts();
    if(!delegate){assert.equal(stats.calls,1);assert.equal(state,null);assert.equal(receipts.length,0);}
    else{
      assert.equal(stats.calls,2);assert.equal(state.attempts.length,1);assert.equal(state.attempts[0].allocation,1);
      assert.equal(state.attempts[0].remote,'unknown');assert.equal(state.releases.length,1);assert.equal(receipts.length,1);
      assert.equal(receipts[0].attemptId,state.attempts[0].id);
      const staged=h.r15BeforeFinalization();assert.equal(staged.receipts.length,0);assert.equal(staged.releases,0);
      assert.ok(!JSON.stringify(staged.projected).includes('synthetic evidence only'));
      const before=h.observedResults();assert.equal(before.length,1);
      // This DSH observer runs after finalization. Body visibility there is
      // permitted only after the synchronous release receipt already exists.
      assert.equal(before[0].receipts.length,1);assert.equal(before[0].alreadyCommitted,false);
      const events=JSON.stringify(h.toolEvents());assert.ok(events.includes('synthetic evidence only'));
    }
    console.log(JSON.stringify({mode:delegate?'consult':'direct',requests:stats.calls,ledgerItems:state?.attempts.length??0,receipts:receipts.length}));
  }finally{await h.dispose();}
}
(async()=>{await run(false);await run(true);})().catch(error=>{console.error(error.stack);process.exitCode=1;});
