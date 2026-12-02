'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/',mod=n=>require(base+n+'/lib/index.js');
const {Context}=mod('cordis'),{LlmAdapter,createUserMessage}=mod('dsh-llm');
const {createDcoProvider}=require('../../src/dsh/provider.ts'),{createDcoToolPlugin}=require('../../src/dsh/tool.ts');
const {fixture}=require('../../fixtures/synthetic.ts'),{OfflineController}=require('../../src/run.ts');
class Scripted extends LlmAdapter{
 constructor(name){super();this.name=name;this.calls=[];this.toolNames=[];}
 async *stream(o){
  this.calls.push(structuredClone(o.messages));
  if(this.calls.length===1)this.toolNames=o.toolHistory.tools.map(x=>x.name).sort();
  if(this.calls.length===1){
   const args=JSON.stringify(this.name==='working_directory'?{cd:process.env.DSH_HOME}:{sessionId:'other-session',request:'{}'}),block={type:'tool-call',id:'synthetic-call',name:this.name,arguments:args};
   yield {type:'block-start',index:0,blockType:'tool-call'};
   yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
   yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
  }
  yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'synthetic'};
  yield {type:'block-end',index:0,block:{type:'text',text:'synthetic'}};yield {type:'finish',reason:{kind:'stop'}};
 }
}
async function run(name){
 const root=new Context();let owned,controller;
 try{
  for(const n of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-subagent','dsh-tools','dsh-session','dsh-llm','dsh-agent','dsh-agent-loop','cordis-plugin-loader','dsh-skill'])await root.plugin(mod(n).default,{});
  await root.plugin(mod('dsh-tool-executor-native'),{});
  await root.plugin(mod('dsh-skill-filesystem'),{includeDefaultRoots:false,customSkillDirs:[path.join(process.cwd(),'skills')],watch:false});
  owned=createDcoProvider(()=>controller=new OfflineController(fixture().options));
  root.loader.builtins['safe-workdir']=mod('dsh-tool-working-directory');
  root.loader.builtins['safe-skill']=mod('dsh-tool-skill');
  root.loader.builtins['dco-thin']=createDcoToolPlugin(owned.toolProvider,mod('dsh-tools').defineTool);
  await root.plugin(mod('dsh-agent-preset-registry').default,{default:'dco-test'});
  root.loader.builtins['agent-preset']=mod('dsh-agent-preset').default;
  const boot=mod('dsh-app-boot'),profile=boot.resolveProfileDir('synthetic-'+crypto.randomUUID(),process.env.DSH_HOME);
  boot.initProfile(profile,[]);
  fs.writeFileSync(path.join(profile,'cordis.patch.yml'),fs.readFileSync(path.join(process.cwd(),'config/dco-offline-preset.yml')));
  const loaded=boot.loadProfileDirectory('dco-offline',profile,path.join(process.env.DCO_ASAR_ROOT,'package.json'));
  assert.equal(loaded.layers.length,0);assert.equal(loaded.skippedBundles.length,0);
  await root.loader.root.update(boot.composeEntries([loaded.patches]));await root.loader.await();
  const scripted=new Scripted(name),register=ctx=>ctx.llm.registerAdapter(['dco-scripted'],scripted);register.inject=['llm'];await root.plugin(register);
  assert.equal(root.llm.listProviders().length,1);
  const handle=await root.agents.create({sessionId:'synthetic-agent',agentOptions:{provider:'dco-scripted',model:'synthetic'},meta:{cwd:process.cwd()},setup:async(ctx,agent)=>{await root.agentPresets.mount(ctx,'dco-test');owned.bindParent(agent);}});
  handle.agent.send(createUserMessage({content:[{type:'text',text:'synthetic'}],source:{kind:'user'}}),'next-turn',true);await handle.agent.whenIdle();
  const history=handle.agent.session.snapshotEvents();
  assert.deepEqual(scripted.toolNames,['dco_delegate','skill','working_directory']);
  const excluded=['sessionController','typertGateway','remoteAccess','sessionPersistence','sessionQuery','sdkSessionActivation','pluginManager','configEditor'];
  for(const service of excluded)assert.equal(root.get(service),undefined);
  assert.equal(owned.metrics.controllers,0);
  if(name==='working_directory') {
   assert.ok(history.some(e=>e.type==='tool/result'&&e.data.message?.isError!==true&&JSON.stringify(e.data.message).includes(process.env.DSH_HOME.replaceAll('\\','\\\\'))));
  } else assert.ok(history.some(e=>e.type==='tool/result'&&e.data.error?.code==='UNKNOWN_TOOL'));
  assert.ok(!JSON.stringify(history).includes('synthetic result'));
  assert.equal(root.subagents.getProvider('fork'),undefined);
  assert.equal(root.subagents.getProvider('dco'),undefined);
  console.log(JSON.stringify({attempted:name,errorResult:name!=='working_directory',changedWorkingDirectory:name==='working_directory',controllers:owned.metrics.controllers,requests:scripted.calls.length,remote:root.get('sessionController')!==undefined,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
  await handle.dispose();await root.loader.root.update([]);await root.loader.await();
 } finally {await root.fiber.dispose();}
}
(async()=>{for(const name of ['session_fork','session_restore','cordis_update','bash','fork','working_directory'])await run(name)})().catch(e=>{console.error(e.stack);process.exitCode=1;});
