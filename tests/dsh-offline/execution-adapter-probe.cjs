'use strict';const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/',mod=n=>require(base+n+'/lib/index.js');
const {Context}=mod('cordis'),{LlmAdapter,createUserMessage}=mod('dsh-llm');
const {createDcoProvider}=require('../../src/dsh/provider.ts'),{createDcoToolPlugin}=require('../../src/dsh/tool.ts');
const {fixture}=require('../../fixtures/synthetic.ts'),{OfflineController}=require('../../src/run.ts');
class Scripted extends LlmAdapter{
 constructor(allowNext){super();this.allowNext=allowNext;this.received=0;this.executions=0;this.sawCandidateOnHandoff=false;}
 async *stream(o){
  this.received++;
  if(this.received>1){
   if(!this.allowNext)throw Error('synthetic execution authorization denied');
   this.sawCandidateOnHandoff=JSON.stringify(o.messages).includes('synthetic result');
  }
  this.executions++;
  if(this.received===1){
   const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'synthetic-delegate',name:'dco_delegate',arguments:args};
   yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
   yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
  }
  yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic response'};
  yield {type:'block-end',index:0,block:{type:'text',text:'synthetic response'}};yield {type:'finish',reason:{kind:'stop'}};
 }
}
async function scenario(allowNext){
 const root=new Context();let controller;
 try{
  for(const n of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-subagent','dsh-tools','dsh-session','dsh-llm','dsh-agent','dsh-agent-loop','cordis-plugin-loader','dsh-skill'])await root.plugin(mod(n).default,{});
  await root.plugin(mod('dsh-tool-executor-native'),{});
  await root.plugin(mod('dsh-skill-filesystem'),{includeDefaultRoots:false,customSkillDirs:[path.join(process.cwd(),'skills')],watch:false});
  const owned=createDcoProvider(()=>controller=new OfflineController(fixture().options));
  root.loader.builtins['safe-workdir']=mod('dsh-tool-working-directory');root.loader.builtins['safe-skill']=mod('dsh-tool-skill');
  root.loader.builtins['dco-thin']=createDcoToolPlugin(owned.toolProvider,mod('dsh-tools').defineTool);
  await root.plugin(mod('dsh-agent-preset-registry').default,{default:'dco-test'});root.loader.builtins['agent-preset']=mod('dsh-agent-preset').default;
  const boot=mod('dsh-app-boot'),profile=boot.resolveProfileDir('synthetic-'+crypto.randomUUID(),process.env.DSH_HOME);
  boot.initProfile(profile,[]);fs.writeFileSync(path.join(profile,'cordis.patch.yml'),fs.readFileSync(path.join(process.cwd(),'config/dco-offline-preset.yml')));
  const loaded=boot.loadProfileDirectory('dco-offline',profile,path.join(process.env.DCO_ASAR_ROOT,'package.json'));
  await root.loader.root.update(boot.composeEntries([loaded.patches]));await root.loader.await();
  const adapter=new Scripted(allowNext),reg=ctx=>ctx.llm.registerAdapter(['dco-scripted'],adapter);reg.inject=['llm'];await root.plugin(reg);
  assert.equal(root.llm.listProviders().length,1);
  const handle=await root.agents.create({sessionId:'synthetic-agent',agentOptions:{provider:'dco-scripted',model:'synthetic'},meta:{cwd:process.cwd()},setup:async(ctx,agent)=>{await root.agentPresets.mount(ctx,'dco-test');owned.bindParent(agent);}});
  handle.agent.send(createUserMessage({content:[{type:'text',text:'synthetic'}],source:{kind:'user'}}),'next-turn',true);await handle.agent.whenIdle();
  assert.equal(controller.snapshot().providerCalls,1);
  assert.equal(adapter.received,2);assert.equal(adapter.executions,allowNext?2:1);
  assert.equal(adapter.sawCandidateOnHandoff,allowNext);
  assert.ok(JSON.stringify(handle.agent.session.snapshotEvents()).includes('synthetic result'));
  console.log(JSON.stringify({allowNext,adapterHandoffs:adapter.received,scriptedExecutions:adapter.executions,candidateInspectedByAdapter:adapter.sawCandidateOnHandoff,candidateAlreadyInSession:true,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
  await handle.dispose();await root.loader.root.update([]);await root.loader.await();
 }finally{await root.fiber.dispose();}
}
(async()=>{await scenario(true);await scenario(false)})().catch(e=>{console.error(e.stack);process.exitCode=1;});
