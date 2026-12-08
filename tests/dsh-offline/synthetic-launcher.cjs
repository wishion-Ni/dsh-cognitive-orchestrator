'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/',mod=n=>require(base+n+'/lib/index.js');
const {Context}=mod('cordis'),{LlmAdapter,LlmError,createUserMessage,resolveRetryPolicy}=mod('dsh-llm');
const {fixture}=require('../../fixtures/synthetic.ts'),{OfflineController}=require('../../src/run.ts');
const {syntheticResult}=require('../../src/providers/mock.ts');
const {createInertManualDshComponents}=require('../../src/dsh/manual-host.ts');
const {attachNativeManual}=require('../../src/dsh/native-manual-plugin.ts');
const {installRecipientGuard}=require('../../src/dsh/recipient-guard.ts');
const {createInertManualBackend}=require('../../src/providers/manual-inert.ts');
const {createDcoProvider}=require('../../src/dsh/provider.ts'),{createManagedDcoToolPlugin}=require('../../src/dsh/managed-tool.ts');
const {SyntheticReleaseAuthority}=require('../../src/dsh/release.ts'),{createGuardedSyntheticAdapter}=require('../../src/dsh/synthetic-adapter.ts');

// This launcher is the synthetic TCB. It never returns root, controller,
// provider, Agent, adapter, Session or arbitrary RPC/config capabilities.
exports.createSyntheticLauncher=async function(script,scenario='success',options={}) {
  options=Object.freeze({...options});
  const allowedOptions=['compaction','retry','disableDco','observeResult','retryAction','resultAction','skillVersion','safeFailures','manualMode','staleBeforeRelease'];
  if(Object.keys(options).some(k=>!allowedOptions.includes(k))||
    ['compaction','retry','disableDco','observeResult','safeFailures','staleBeforeRelease'].some(k=>options[k]!==undefined&&typeof options[k]!=='boolean')||
    (options.retryAction!==undefined&&!['revoke','expire','cancel'].includes(options.retryAction))||
    (options.resultAction!==undefined&&!['revoke-execution','revoke-release','expire','cancel'].includes(options.resultAction))||
    (options.skillVersion!==undefined&&!['accepted','candidate'].includes(options.skillVersion))||
    (options.manualMode!==undefined&&!['normal','hang','exit-nonzero','cancel','invalid-utf8'].includes(options.manualMode)))throw Error('invalid launcher options');
  // Test-only closed choice: never accept a caller-supplied Skill path.
  const skillRoot=options.skillVersion==='accepted'?path.join(process.cwd(),'tests/fixtures/dco011-accepted'):path.join(process.cwd(),'skills');
  const compactionConfig=options.compaction?Object.freeze({auto:false,summarizationProvider:'dco-scripted',summarizationModel:'synthetic',maxTokens:512}):null;
  const root=new Context(),f=fixture(scenario);let controller,authority,agent,handle,inertBackend,manualComponents,recipientGuard,closed=false,config='fixed-synthetic-v1',now=10,markStarted,purpose='coordinator',busy=false;
  const mockStarted=new Promise(resolve=>{markStarted=resolve;});
  const calls=[],retryObserved=[],resultObserved=[];let handoffs=0;
  try {
    for(const n of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-subagent','dsh-tools','dsh-session','dsh-llm','dsh-agent','dsh-agent-loop','cordis-plugin-loader','dsh-skill'])await root.plugin(mod(n).default,{});
    await root.plugin(mod('dsh-tool-executor-native'),{});
    if(options.compaction||options.retry)await root.plugin(mod('dsh-token-meter').default,{});
    await root.plugin(mod('dsh-skill-filesystem'),{includeDefaultRoots:false,customSkillDirs:options.disableDco?[]:[skillRoot],watch:false});
    if(options.manualMode){
      Object.assign(f.options.host,{provider:'manual-inert',resourceId:'manual-inert-resource',adapterVersion:'manual-inert-v1'});
      Object.assign(f.options.grant,{provider:'manual-inert',resourceId:'manual-inert-resource',adapterVersion:'manual-inert-v1'});
      Object.assign(f.options.capability,{provider:'manual-inert',adapterVersion:'manual-inert-v1'});
    }
    const owned=createDcoProvider(()=>{
      if(options.manualMode){inertBackend=createInertManualBackend(options.manualMode,options.staleBeforeRelease?()=>{authority.revokeRelease();controller.revoke();}:undefined);controller=new OfflineController({...f.options,trustedBackend:inertBackend});}
      else controller=new OfflineController(f.options);
      markStarted();return controller;
    },{safeFailures:options.safeFailures===true});
    if(options.observeResult)root.on('tools/result',(exec,result)=>{
      if(exec.name!=='dco_delegate')return;
      resultObserved.push({content:structuredClone(result.content),receipts:authority.receipts(),
        alreadyCommitted:exec.agent.session.snapshotEvents().some(e=>e.type==='tool/result'&&JSON.stringify(e.data).includes('synthetic result'))});
      if(options.resultAction==='revoke-execution')authority.revokeExecution();
      else if(options.resultAction==='revoke-release'){authority.revokeRelease();if(controller)controller.revoke();}
      else if(options.resultAction==='expire'){now=100;if(controller)controller.cancel();}
      else if(options.resultAction==='cancel'){authority.revokeRelease();authority.revokeExecution();if(controller)controller.cancel();exec.agent.cancel({kind:'user'});}
    });
    const managed=createManagedDcoToolPlugin(owned.toolProvider,mod('dsh-tools').defineTool,a=>a===agent?authority:undefined);
    root.loader.builtins['safe-workdir']=mod('dsh-tool-working-directory');root.loader.builtins['safe-skill']=mod('dsh-tool-skill');
    const applyManaged=ctx=>{if(options.manualMode)recipientGuard=installRecipientGuard(ctx,()=>({agent,session:agent?.session,authority}));return managed.apply(ctx);};
    applyManaged.inject=['tools','llm'];root.loader.builtins['dco-thin']=applyManaged;
    await root.plugin(mod('dsh-agent-preset-registry').default,{default:'dco-test'});root.loader.builtins['agent-preset']=mod('dsh-agent-preset').default;
    const boot=mod('dsh-app-boot'),profile=boot.resolveProfileDir('synthetic-'+crypto.randomUUID(),process.env.DSH_HOME);
    boot.initProfile(profile,[]);
    const patch=JSON.parse(fs.readFileSync(path.join(process.cwd(),'config/dco-offline-preset.yml'),'utf8'));
    if(options.disableDco||options.manualMode)patch[0].insert[0].config.plugins=patch[0].insert[0].config.plugins.filter(x=>x.name!=='cordis:dco-thin');
    fs.writeFileSync(path.join(profile,'cordis.patch.yml'),JSON.stringify(patch));
    const loaded=boot.loadProfileDirectory('dco-offline',profile,path.join(process.env.DCO_ASAR_ROOT,'package.json'));
    assert.equal(loaded.layers.length,0);assert.equal(loaded.skippedBundles.length,0);
    await root.loader.root.update(boot.composeEntries([loaded.patches]));await root.loader.await();
    for(const name of ['sessionController','typertGateway','remoteAccess','sessionPersistence','sessionQuery','sdkSessionActivation','pluginManager','configEditor'])assert.equal(root.get(name),undefined);
    assert.equal(root.subagents.getProvider('fork'),undefined);assert.equal(root.subagents.getProvider('dco'),undefined);
    const retryPolicy=options.retry?resolveRetryPolicy({mode:'normal',maxRetries:1,backoff:{initialDelayMs:1,maxDelayMs:1,jitterRatio:0}},'synthetic'):undefined;
    if(retryPolicy){Object.freeze(retryPolicy.retryableCodes);Object.freeze(retryPolicy);}
    if(options.retryAction)root.on('agent/request-error',(payload,next)=>{
      retryObserved.push(payload.failure.code);
      if(retryObserved.length===1&&payload.failure.code==='TRANSPORT'){
        if(options.retryAction==='revoke')authority.revokeExecution();
        else if(options.retryAction==='expire')now=100;
        else if(options.retryAction==='cancel')payload.agent.cancel({kind:'user'});
      }
      return next();
    },{prepend:true});
    if(options.retry)await root.plugin(mod('dsh-llm-retry'),{});
    const adapter=createGuardedSyntheticAdapter(LlmAdapter,()=>{handoffs++;return {agent,session:agent?.session,authority,purpose};},async function*(options){
      const {signal,...serializable}=options;
      calls.push({messages:structuredClone(options.messages),tools:structuredClone(options.toolHistory.tools),
        requestBytes:Buffer.byteLength(JSON.stringify(serializable)),schemaBytes:Buffer.byteLength(JSON.stringify(options.toolHistory.tools))});
      yield* script(options,calls.length);
    },{LlmError,retryPolicy});
    const reg=ctx=>ctx.llm.registerAdapter(['dco-scripted'],adapter);reg.inject=['llm'];await root.plugin(reg);
    assert.equal(root.llm.listProviders().length,1);
    if(compactionConfig)await root.plugin(mod('dsh-compaction-basic').default,compactionConfig);
    if(options.manualMode){
      inertBackend=createInertManualBackend(options.manualMode,options.staleBeforeRelease?()=>authority.revokeRelease():undefined,markStarted);
      manualComponents=createInertManualDshComponents(f.options,mod('dsh-tools').defineTool,inertBackend);
      attachNativeManual(root,{...manualComponents,bindAgent(...args){manualComponents.bindAgent(...args);authority=manualComponents.fixtureAuthority();}});
    }
    handle=await root.agents.create({sessionId:'dco-synthetic-session',agentOptions:{provider:'dco-scripted',model:'synthetic'},meta:{cwd:process.cwd()},setup:async(ctx,a)=>{
      await root.agentPresets.mount(ctx,'dco-test');agent=a;if(options.manualMode)return;owned.bindParent(a);
      const cwd=root.workingDirectory.get(a.session);
      const fileHash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      const readConfig=()=>JSON.stringify({marker:config,retryPolicy:retryPolicy??null,retryPlugin:!!options.retry,compactionConfig,resultObserver:!!options.observeResult,profileHash:fileHash(path.join(profile,'cordis.patch.yml')),
        skillHash:options.disableDco?null:fileHash(path.join(skillRoot,'dco/SKILL.md')),
        schemas:root.tools.schemas(a).sort((x,y)=>x.name.localeCompare(y.name)),
        providers:root.llm.listProviders(),forkProvider:root.subagents.getProvider('fork')!==undefined,
        dcoProvider:root.subagents.getProvider('dco')!==undefined,
        forbidden:['sessionController','typertGateway','remoteAccess','sessionPersistence','sessionQuery','sdkSessionActivation','pluginManager','configEditor'].map(n=>root.get(n)!==undefined)});
      const pinnedConfig=readConfig();
      const host=f.options.host,grant=f.options.grant,expectedBinding={taskId:host.taskId,resourceId:host.resourceId,provider:host.provider,adapterVersion:host.adapterVersion,purpose:host.purpose,audience:host.audience,classification:host.classification,grantId:grant.id,baseline:host.baseline,inputHashes:grant.inputHashes,generation:0};
      authority=new SyntheticReleaseAuthority({agent:a,session:a.session,task:'task-synthetic',route:{provider:'dco-scripted',model:'synthetic'},
        cwd,config:pinnedConfig,readCwd:s=>root.workingDirectory.get(s),readConfig,now:()=>now,releaseExpires:100,executionExpires:100,classification:'synthetic',expectedBinding,
        allowedTargets:['session-history','result-observer','coordinator','test-observer',...(options.compaction?['compaction']:[])]});
      owned.bindManagedAuthority(authority);
    }});
    const ensure=()=>{if(closed)throw Error('launcher closed');};
    return Object.freeze({
      async send(text){ensure();if(busy)throw Error('launcher busy');busy=true;purpose='coordinator';try{handle.agent.send(createUserMessage({content:[{type:'text',text}],source:{kind:'user'}}),'next-turn',true);await handle.agent.whenIdle();}finally{busy=false;}},
      stop(){ensure();authority.revokeRelease();authority.revokeExecution();if(controller)controller.cancel();handle.agent.cancel({kind:'user'});},
      cancelAttempt(){ensure();handle.agent.cancel({kind:'user'});},
      revokeExecution(){ensure();authority.revokeExecution();},
      revokeRelease(){ensure();authority.revokeRelease();if(controller)controller.revoke();},
      expire(){ensure();now=100;if(controller)controller.cancel();},
      // Test-only tamper operation targets the disposable profile patch only.
      changeTestConfig(){ensure();fs.appendFileSync(path.join(profile,'cordis.patch.yml'),'\n');if(controller)controller.cancel();},
      resolveMock(){ensure();if(!controller)throw Error('no synthetic controller');controller.resolveMock();},
      resolveSynthetic(text,remaining=[]){ensure();if(!controller||typeof text!=='string'||text.length>9000||!Array.isArray(remaining))throw Error('invalid synthetic result');controller.resolveMock(syntheticResult(remaining.length?'partial':'completed',{text,remaining}));},
      whenMockStarted(){ensure();return mockStarted;},
      async compact(){ensure();if(!options.compaction||busy)throw Error('compaction unavailable');busy=true;purpose='compaction';try{return await root.compaction.compactNow(agent,new AbortController().signal);}finally{purpose='coordinator';busy=false;}},
      receipts(){ensure();return authority.receipts();},
      stats(){ensure();const snap=controller?.snapshot(),events=agent.session.snapshotEvents(),start=events.findLastIndex(e=>e.type==='turn/start'),end=events.findLastIndex(e=>e.type==='turn/end');
        const usage=(options.retry&&start>=0&&end>=start)?require(base+'dsh-token-meter/lib/types/client.js').deriveTurnTokenUsage(events.slice(start,end+1)):undefined;
        return {recipientChecks:manualComponents?.fixtureCounts().recipientChecks??recipientGuard?.checks()??0,calls:calls.length,handoffs,mockCalls:snap?.providerCalls??inertBackend?.invocations??0,reservations:snap?.reservations??0,attempts:snap?.attempts??0,controllers:owned.metrics.controllers,pending:managed.pending(),managedCounts:managed.counts(),tools:calls[0]?.tools.map(x=>x.name).sort()??[],requestBytes:calls[0]?.requestBytes??null,schemaBytes:calls[0]?.schemaBytes??null,requestBytesByCall:calls.map(x=>x.requestBytes),schemaBytesByCall:calls.map(x=>x.schemaBytes),retryEvents:events.filter(e=>e.type==='llm/retry').length,retryObserved:[...retryObserved],turnUsage:usage??null};},
      messages(index){ensure();return structuredClone(calls[index]?.messages??[]);},
      observedResults(){ensure();return structuredClone(resultObserved);},
      toolEvents(){ensure();return structuredClone(agent.session.snapshotEvents().filter(e=>e.type==='tool/result').map(e=>e.data));},
      async dispose(settleMock=false){if(closed)return;closed=true;managed.dispose();manualComponents?.dispose();authority.dispose();if(settleMock&&controller)controller.resolveMock();await handle.dispose();const snapshot=controller?.snapshot(),events=agent.session.snapshotEvents().filter(e=>e.type==='tool/result').map(e=>e.data);await root.loader.root.update([]);await root.loader.await();await root.fiber.dispose();if(inertBackend)await inertBackend.close();return {managedCounts:managed.counts(),pending:managed.pending(),receipts:authority.receipts().length,snapshot,events};},
    });
  } catch(error) {await root.fiber.dispose();throw error;}
};
