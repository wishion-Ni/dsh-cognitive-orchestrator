'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/',mod=n=>require(base+n+'/lib/index.js');
const {Context}=mod('cordis'),{LlmAdapter,createUserMessage}=mod('dsh-llm');
const {fixture}=require('../../fixtures/synthetic.ts'),{OfflineController}=require('../../src/run.ts');
const {createDcoProvider}=require('../../src/dsh/provider.ts'),{createManagedDcoToolPlugin}=require('../../src/dsh/managed-tool.ts');
const {SyntheticReleaseAuthority}=require('../../src/dsh/release.ts'),{createGuardedSyntheticAdapter}=require('../../src/dsh/synthetic-adapter.ts');

// This launcher is the synthetic TCB. It never returns root, controller,
// provider, Agent, adapter, Session or arbitrary RPC/config capabilities.
exports.createSyntheticLauncher=async function(script,scenario='success',options={}) {
  const root=new Context(),f=fixture(scenario);let controller,authority,agent,handle,closed=false,config='fixed-synthetic-v1',now=10,markStarted,purpose='coordinator',busy=false;
  const mockStarted=new Promise(resolve=>{markStarted=resolve;});
  const calls=[];let handoffs=0;
  try {
    for(const n of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-subagent','dsh-tools','dsh-session','dsh-llm','dsh-agent','dsh-agent-loop','cordis-plugin-loader','dsh-skill'])await root.plugin(mod(n).default,{});
    await root.plugin(mod('dsh-tool-executor-native'),{});
    if(options.compaction)await root.plugin(mod('dsh-token-meter').default,{});
    await root.plugin(mod('dsh-skill-filesystem'),{includeDefaultRoots:false,customSkillDirs:options.disableDco?[]:[path.join(process.cwd(),'skills')],watch:false});
    const owned=createDcoProvider(()=>{controller=new OfflineController(f.options);markStarted();return controller;});
    const managed=createManagedDcoToolPlugin(owned.toolProvider,mod('dsh-tools').defineTool,a=>a===agent?authority:undefined);
    root.loader.builtins['safe-workdir']=mod('dsh-tool-working-directory');root.loader.builtins['safe-skill']=mod('dsh-tool-skill');
    root.loader.builtins['dco-thin']=managed.apply;
    await root.plugin(mod('dsh-agent-preset-registry').default,{default:'dco-test'});root.loader.builtins['agent-preset']=mod('dsh-agent-preset').default;
    const boot=mod('dsh-app-boot'),profile=boot.resolveProfileDir('synthetic-'+crypto.randomUUID(),process.env.DSH_HOME);
    boot.initProfile(profile,[]);
    const patch=JSON.parse(fs.readFileSync(path.join(process.cwd(),'config/dco-offline-preset.yml'),'utf8'));
    if(options.disableDco)patch[0].insert[0].config.plugins=patch[0].insert[0].config.plugins.filter(x=>x.name!=='cordis:dco-thin');
    fs.writeFileSync(path.join(profile,'cordis.patch.yml'),JSON.stringify(patch));
    const loaded=boot.loadProfileDirectory('dco-offline',profile,path.join(process.env.DCO_ASAR_ROOT,'package.json'));
    assert.equal(loaded.layers.length,0);assert.equal(loaded.skippedBundles.length,0);
    await root.loader.root.update(boot.composeEntries([loaded.patches]));await root.loader.await();
    for(const name of ['sessionController','typertGateway','remoteAccess','sessionPersistence','sessionQuery','sdkSessionActivation','pluginManager','configEditor'])assert.equal(root.get(name),undefined);
    assert.equal(root.subagents.getProvider('fork'),undefined);assert.equal(root.subagents.getProvider('dco'),undefined);
    const adapter=createGuardedSyntheticAdapter(LlmAdapter,()=>{handoffs++;return {agent,session:agent?.session,authority,purpose};},async function*(options){
      const {signal,...serializable}=options;
      calls.push({messages:structuredClone(options.messages),tools:structuredClone(options.toolHistory.tools),
        requestBytes:Buffer.byteLength(JSON.stringify(serializable)),schemaBytes:Buffer.byteLength(JSON.stringify(options.toolHistory.tools))});
      yield* script(options,calls.length);
    });
    const reg=ctx=>ctx.llm.registerAdapter(['dco-scripted'],adapter);reg.inject=['llm'];await root.plugin(reg);
    assert.equal(root.llm.listProviders().length,1);
    if(options.compaction)await root.plugin(mod('dsh-compaction-basic').default,{auto:false,summarizationProvider:'dco-scripted',summarizationModel:'synthetic',maxTokens:512});
    handle=await root.agents.create({sessionId:'dco-synthetic-session',agentOptions:{provider:'dco-scripted',model:'synthetic'},meta:{cwd:process.cwd()},setup:async(ctx,a)=>{
      await root.agentPresets.mount(ctx,'dco-test');agent=a;owned.bindParent(a);
      const cwd=root.workingDirectory.get(a.session);
      const fileHash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      const readConfig=()=>JSON.stringify({marker:config,profileHash:fileHash(path.join(profile,'cordis.patch.yml')),
        skillHash:options.disableDco?null:fileHash(path.join(process.cwd(),'skills/dco/SKILL.md')),
        schemas:root.tools.schemas(a).sort((x,y)=>x.name.localeCompare(y.name)),
        providers:root.llm.listProviders(),forkProvider:root.subagents.getProvider('fork')!==undefined,
        dcoProvider:root.subagents.getProvider('dco')!==undefined,
        forbidden:['sessionController','typertGateway','remoteAccess','sessionPersistence','sessionQuery','sdkSessionActivation','pluginManager','configEditor'].map(n=>root.get(n)!==undefined)});
      const pinnedConfig=readConfig();
      const host=f.options.host,grant=f.options.grant,expectedBinding={taskId:host.taskId,resourceId:host.resourceId,provider:host.provider,adapterVersion:host.adapterVersion,purpose:host.purpose,audience:host.audience,classification:host.classification,grantId:grant.id,baseline:host.baseline,inputHashes:grant.inputHashes,generation:0};
      authority=new SyntheticReleaseAuthority({agent:a,session:a.session,task:'task-synthetic',route:{provider:'dco-scripted',model:'synthetic'},
        cwd,config:pinnedConfig,readCwd:s=>root.workingDirectory.get(s),readConfig,now:()=>now,releaseExpires:100,executionExpires:100,classification:'synthetic',expectedBinding,
        allowedTargets:['session-history','result-observer','coordinator','test-observer',...(options.compaction?['compaction']:[])]});
    }});
    const ensure=()=>{if(closed)throw Error('launcher closed');};
    return Object.freeze({
      async send(text){ensure();if(busy)throw Error('launcher busy');busy=true;purpose='coordinator';try{handle.agent.send(createUserMessage({content:[{type:'text',text}],source:{kind:'user'}}),'next-turn',true);await handle.agent.whenIdle();}finally{busy=false;}},
      stop(){ensure();authority.revokeRelease();authority.revokeExecution();if(controller)controller.cancel();handle.agent.cancel({kind:'user'});},
      revokeExecution(){ensure();authority.revokeExecution();},
      revokeRelease(){ensure();authority.revokeRelease();if(controller)controller.revoke();},
      expire(){ensure();now=100;if(controller)controller.cancel();},
      // Test-only tamper operation targets the disposable profile patch only.
      changeTestConfig(){ensure();fs.appendFileSync(path.join(profile,'cordis.patch.yml'),'\n');if(controller)controller.cancel();},
      resolveMock(){ensure();if(!controller)throw Error('no synthetic controller');controller.resolveMock();},
      whenMockStarted(){ensure();return mockStarted;},
      async compact(){ensure();if(!options.compaction||busy)throw Error('compaction unavailable');busy=true;purpose='compaction';try{return await root.compaction.compactNow(agent,new AbortController().signal);}finally{purpose='coordinator';busy=false;}},
      receipts(){ensure();return authority.receipts();},
      stats(){ensure();return {calls:calls.length,handoffs,mockCalls:controller?.snapshot().providerCalls??0,controllers:owned.metrics.controllers,pending:managed.pending(),tools:calls[0]?.tools.map(x=>x.name).sort()??[],requestBytes:calls[0]?.requestBytes??null,schemaBytes:calls[0]?.schemaBytes??null};},
      messages(index){ensure();return structuredClone(calls[index]?.messages??[]);},
      async dispose(){if(closed)return;closed=true;managed.dispose();authority.dispose();await handle.dispose();await root.loader.root.update([]);await root.loader.await();await root.fiber.dispose();},
    });
  } catch(error) {await root.fiber.dispose();throw error;}
};
