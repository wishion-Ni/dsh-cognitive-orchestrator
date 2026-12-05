'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
const script=delegate=>async function*(options,index){
 if(delegate&&index===1){
  const request={...fixture().request,objective:'Review a bounded programming question',bottleneck:'Check an early return'};
  const args=JSON.stringify({request:JSON.stringify(request)}),block={type:'tool-call',id:'dco010',name:'dco_delegate',arguments:args};
  yield {type:'block-start',index:0,blockType:'tool-call'};
  yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
  yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
 }
 const text=delegate&&index===2&&JSON.stringify(options.messages).includes('synthetic result')?'continued with expert result':'direct result';
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text};
 yield {type:'block-end',index:0,block:{type:'text',text}};yield {type:'finish',reason:{kind:'stop'}};
};
async function run(arm){
 const delegate=arm==='B2'||arm==='B3';
 const h=await createSyntheticLauncher(script(delegate),'success',{disableDco:arm==='B0'});
 try{
  await h.send('public synthetic programming task');
  const s=h.stats(),receipts=h.receipts();
  assert.equal(s.calls,delegate?2:1);assert.equal(s.controllers,delegate?1:0);
  assert.equal(s.mockCalls,delegate?1:0);assert.equal(receipts.length,delegate?1:0);
  // Accepted main has no DCO ledger module; no sqlite file is created in the disposable host state.
  const files=fs.readdirSync(process.env.DSH_HOME,{recursive:true});
  assert.equal(files.some(f=>String(f).toLowerCase().endsWith('.sqlite')),false);
  if(delegate)assert.ok(JSON.stringify(h.messages(1)).includes('synthetic result'));
  console.log(JSON.stringify({arm,calls:s.calls,controllers:s.controllers,expertRequests:s.mockCalls,
    ledgerInitializations:0,receipts:receipts.length,requestBytes:s.requestBytes,schemaBytes:s.schemaBytes,
    guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}
}
(async()=>{for(const a of ['B0','B1','B2','B3'])await run(a);})().catch(e=>{console.error(e.stack);process.exitCode=1;});
