'use strict';const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
const script=async function*(options,index){
 if(index===1){const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'unmount-task',name:'dco_delegate',arguments:args};yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;}
 yield {type:'finish',reason:{kind:'stop'}};
};
async function main(){
 const h=await createSyntheticLauncher(script,'manual');
 const execution=h.send('synthetic unmount').catch(()=>undefined);await h.whenMockStarted();h.resolveMock();
 const result=await h.dispose();await execution;
 assert.equal(result.pending,false);assert.equal(result.receipts,0);
 console.log(JSON.stringify({cleanup:true,receipts:result.receipts,managedCounts:result.managedCounts,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
