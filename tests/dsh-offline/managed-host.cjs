'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs'),{fixture}=require('../../fixtures/synthetic.ts');
function scripted(delegate) {
 return async function*(options,index){
  if(delegate&&index===1){
   const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'synthetic-delegate',name:'dco_delegate',arguments:args};
   yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
   yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
  }
  const text=delegate&&index===2&&JSON.stringify(options.messages).includes('synthetic result')?'synthetic derived from result':'synthetic response';
  yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text};
  yield {type:'block-end',index:0,block:{type:'text',text}};yield {type:'finish',reason:{kind:'stop'}};
 };
}
async function routine(disableDco=false){
 const h=await createSyntheticLauncher(scripted(false),'success',{disableDco});try{
  await h.send('ordinary synthetic task');const s=h.stats();
  assert.equal(s.calls,1);assert.equal(s.controllers,0);assert.equal(s.mockCalls,0);
  assert.deepEqual(s.tools,disableDco?['skill','working_directory']:['dco_delegate','skill','working_directory']);assert.deepEqual(h.receipts(),[]);
  assert.equal(h.fork,undefined);assert.equal(h.restore,undefined);assert.equal(h.createSession,undefined);assert.equal(h.exportSession,undefined);assert.equal(h.root,undefined);
  console.log(JSON.stringify({mode:disableDco?'B0':'B1',calls:s.calls,controllers:s.controllers,mockCalls:s.mockCalls,tools:s.tools,requestBytes:s.requestBytes,schemaBytes:s.schemaBytes}));
 }finally{await h.dispose();}
}
async function delegated(scenario,action) {
 const h=await createSyntheticLauncher(scripted(true),scenario);try{
  await h.send('synthetic delegation');const s=h.stats(),receipts=h.receipts();
  assert.equal(s.calls,2);assert.equal(s.mockCalls,1);assert.equal(receipts.length,1);
  const tool=h.messages(1).find(m=>m.role==='tool'&&m.content?.some(c=>c.type==='text'&&c.text.includes('synthetic result')));
  assert.ok(tool);const json=tool.content.find(c=>c.type==='text').text,parsed=JSON.parse(json);
  assert.equal(parsed.status,scenario==='partial'?'partial':'completed');
  assert.equal(crypto.createHash('sha256').update(json).digest('hex'),receipts[0].sha256);
  assert.equal(Buffer.byteLength(json),receipts[0].bytes);
  if(scenario==='partial')assert.deepEqual(parsed.remaining,['finish remaining synthetic work']);
  if(action==='revoke')h.revokeExecution();
  if(action==='expire')h.expire();
  if(action==='config')h.changeTestConfig();
  if(action==='stop')h.stop();
  await h.send('independent synthetic follow-up');
  const after=h.stats();
  assert.equal(after.handoffs,3);assert.equal(after.calls,action?2:3);
  if(!action){assert.ok(JSON.stringify(h.messages(2)).includes('synthetic result'));assert.ok(JSON.stringify(h.messages(2)).includes('synthetic derived from result'));}
  assert.equal(after.mockCalls,1);assert.equal(h.receipts().length,1);
  console.log(JSON.stringify({mode:scenario,action,handoffs:after.handoffs,executions:after.calls,mockCalls:after.mockCalls,receipts:receipts.length,firstRequestBytes:s.requestBytes,schemaBytes:s.schemaBytes,nextMessageBytes:Buffer.byteLength(JSON.stringify(h.messages(1))),guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}
}
async function beforeRelease(action) {
 const h=await createSyntheticLauncher(scripted(true),'manual',{observeResult:true});try{
  const completion=h.send('synthetic pending delegation');
  await h.whenMockStarted();
  assert.equal(h.stats().mockCalls,1);
  if(action==='expire')h.expire();else if(action==='revoke')h.revokeRelease();else h.stop();
  h.resolveMock();await completion;
  assert.equal(h.receipts().length,0);
  assert.equal(h.stats().pending,false);
  assert.ok(!JSON.stringify(h.observedResults()).includes('synthetic result'));
  assert.ok(!JSON.stringify(h.toolEvents()).includes('synthetic result'));
  for(let i=0;i<h.stats().calls;i++)assert.ok(!JSON.stringify(h.messages(i)).includes('synthetic result'));
  console.log(JSON.stringify({mode:'before-release',action,receipts:h.receipts().length,mockCalls:h.stats().mockCalls,managedCounts:h.stats().managedCounts,pending:h.stats().pending,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}
}
async function directoryChange(){
 const h=await createSyntheticLauncher(async function*(options,index){
  if(index===1){const args=JSON.stringify({cd:process.env.DSH_HOME}),block={type:'tool-call',id:'synthetic-cd',name:'working_directory',arguments:args};yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;}
  yield {type:'finish',reason:{kind:'stop'}};
 });try{
  await h.send('synthetic directory change');const s=h.stats();
  assert.equal(s.handoffs,2);assert.equal(s.calls,1);assert.equal(s.controllers,0);assert.equal(s.mockCalls,0);assert.equal(h.receipts().length,0);
  console.log(JSON.stringify({mode:'directory-change',handoffs:s.handoffs,executions:s.calls,controllers:s.controllers,receipts:0,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
 }finally{await h.dispose();}
}
(async()=>{await routine(true);await routine();await delegated('success',null);await delegated('partial',null);for(const action of ['revoke','expire','config','stop'])await delegated('success',action);for(const action of ['revoke','expire','stop'])await beforeRelease(action);await directoryChange()})().catch(e=>{console.error(e.stack);process.exitCode=1;});
