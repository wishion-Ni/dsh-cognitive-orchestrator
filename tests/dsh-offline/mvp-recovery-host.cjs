'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs');
const {fixture}=require('../../fixtures/synthetic.ts');
const {createSyntheticMvpGate,classifySyntheticResult}=require('../../src/dsh/synthetic-mvp-mode.ts');
const {parseSyntheticResponse}=require('../../src/providers/claude-code.ts');
const script=delegate=>async function*(options,index){
 if(delegate&&index===1){
  const request={...fixture().request,objective:'Review a bounded synthetic question'};
  const args=JSON.stringify({request:JSON.stringify(request)}),block={type:'tool-call',id:'mvp',name:'dco_delegate',arguments:args};
  yield {type:'block-start',index:0,blockType:'tool-call'};
  yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
  yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
 }
 const text=delegate&&index===2&&JSON.stringify(options.messages).includes('synthetic result')?'continued with expert result':'direct result';
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text};
 yield {type:'block-end',index:0,block:{type:'text',text}};yield {type:'finish',reason:{kind:'stop'}};
};
const response=()=>{
 const body=JSON.stringify({type:'result',subtype:'success',is_error:false,stop_reason:'end_turn',
  terminal_reason:'completed',result:'synthetic result',num_turns:1});
 const process={dispatch:'possibly_sent',creationAttempted:true,spawnObserved:true,exitObserved:true,complete:true,
  reason:'closed',signal:null,exitCode:0,stdout:Buffer.from(body),stderr:Buffer.alloc(0),remote:'unknown_in_flight',elapsedMs:1};
 const parsed=parseSyntheticResponse(process);assert.equal(classifySyntheticResult(process,parsed),'available');
 assert.equal(parsed.evidence.publicationAuthorization,false);return parsed.candidate;
};
async function run(label,mode,trigger,quota=false){
 const gate=createSyntheticMvpGate();if(mode!=='off')gate.configure(mode);
 if(quota)gate.observe('quota_exhausted');
 const decision=gate.decide(trigger,{current:true,allowAuto:true});
 const delegated=decision.dispatch;
 const h=await createSyntheticLauncher(script(delegated),delegated?'manual':'success',{disableDco:mode==='off'});
 try{
  const pending=h.send('public synthetic programming task');
  if(delegated){await h.whenMockStarted();h.resolveSynthetic(response());}
  await pending;
  const s=h.stats(),receipts=h.receipts();
  assert.equal(s.calls,delegated?2:1);assert.equal(s.controllers,delegated?1:0);assert.equal(s.mockCalls,delegated?1:0);
  assert.equal(receipts.length,delegated?1:0);
  assert.equal(fs.readdirSync(process.env.DSH_HOME,{recursive:true}).some(f=>String(f).toLowerCase().endsWith('.sqlite')),false);
  if(delegated)assert.ok(JSON.stringify(h.messages(1)).includes('synthetic result'));
  if(quota){assert.equal(decision.status,'quota_exhausted');assert.equal(decision.fallback,'direct');}
  console.log(JSON.stringify({label,dispatch:delegated,calls:s.calls,controllers:s.controllers,mockCalls:s.mockCalls,
   receipts:receipts.length,requestBytes:s.requestBytes,schemaBytes:s.schemaBytes,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}
}
(async()=>{await run('off','off','user');await run('manual','manual','user');await run('auto','auto','auto');await run('quota-fallback','manual','user',true);})().catch(e=>{console.error(e.stack);process.exitCode=1;});
