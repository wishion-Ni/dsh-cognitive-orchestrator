'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {createSyntheticLauncher}=require('./synthetic-launcher.cjs');
const {fixture}=require('../../fixtures/synthetic.ts');
function script(load,delegate){return async function*(options,index){
 if(load&&index===1){
  const args=JSON.stringify({name:'dco'}),block={type:'tool-call',id:'skill-dco',name:'skill',arguments:args};
  yield {type:'block-start',index:0,blockType:'tool-call'};
  yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
  yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
 }
 if(delegate&&index===2){
  const args=JSON.stringify({request:JSON.stringify(fixture().request)}),
    block={type:'tool-call',id:'dco011-delegate',name:'dco_delegate',arguments:args};
  yield {type:'block-start',index:0,blockType:'tool-call'};
  yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
  yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
 }
 const text='synthetic ordinary answer';
 yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text};
 yield {type:'block-end',index:0,block:{type:'text',text}};yield {type:'finish',reason:{kind:'stop'}};
};}
async function run(version,load,delegate=false){
 const h=await createSyntheticLauncher(script(load,delegate),'success',{skillVersion:version});
 try{
  await h.send('public synthetic ordinary task');
  const s=h.stats(),receipts=h.receipts(),messages=h.messages(0);
  assert.equal(s.calls,delegate?3:load?2:1);assert.equal(s.controllers,delegate?1:0);
  assert.equal(s.mockCalls,delegate?1:0);assert.equal(receipts.length,delegate?1:0);
  assert.equal(fs.readdirSync(process.env.DSH_HOME,{recursive:true}).some(f=>String(f).toLowerCase().endsWith('.sqlite')),false);
  const skill=path.join(process.cwd(),version==='accepted'?'tests/fixtures/dco011-accepted/dco/SKILL.md':'skills/dco/SKILL.md');
  const skillText=fs.readFileSync(skill,'utf8');
  const catalogue=messages.find(m=>m.source?.kind==='skill-catalog');
  assert.ok(catalogue);assert.deepEqual(catalogue.source.entries.map(x=>x.name),['dco']);
  const separator=/\r?\n---\r?\n/.exec(skillText);assert.ok(separator&&separator.index>0);
  if(load)assert.ok(JSON.stringify(h.messages(1)).includes('DCO offline delegation'));
  if(delegate)assert.ok(JSON.stringify(h.messages(2)).includes('synthetic result'));
  const normalized=skillText.replace(/\r\n/g,'\n'),normalizedSeparator=/\n---\n/.exec(normalized);
  if(version==='accepted')assert.equal(crypto.createHash('sha256').update(normalized).digest('hex'),
    '7e3ada76ba3b08d0bd739c049dd1b1eb86f92ba96809afb12a7c5dd5b3836827');
  const row={version,load,delegate,skillFileBytes:Buffer.byteLength(skillText),
    normalizedSkillFileBytes:Buffer.byteLength(normalized),
    normalizedSkillBodyBytes:Buffer.byteLength(normalized.slice(normalizedSeparator.index+normalizedSeparator[0].length)),catalogueBytes:Buffer.byteLength(JSON.stringify(catalogue)),
    calls:s.calls,loadingRequests:s.calls-(delegate?2:1),controllers:s.controllers,expert:s.mockCalls,ledgerInitializations:0,
    receipts:receipts.length,requests:s.requestBytesByCall,schemas:s.schemaBytesByCall,
    guard:globalThis.__DCO_OFFLINE_GUARD__.blocked};
  console.log(JSON.stringify(row));return row;
 }finally{await h.dispose();}
}
(async()=>{
 const accepted=await run('accepted',false),acceptedLoaded=await run('accepted',true);
 const candidate=await run('candidate',false),candidateLoaded=await run('candidate',true);
 assert.ok(candidate.catalogueBytes<accepted.catalogueBytes);
 assert.ok(candidate.requests[0]<accepted.requests[0]);
 assert.equal(candidate.schemas[0],accepted.schemas[0]);
 assert.equal(candidateLoaded.loadingRequests,1);assert.equal(acceptedLoaded.loadingRequests,1);
 await run('candidate',true,true);
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
