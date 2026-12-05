'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/',mod=n=>require(base+n+'/lib/index.js');
const {Context}=mod('cordis'),{LlmAdapter,LlmError,createUserMessage,resolveRetryPolicy}=mod('dsh-llm');
const {fixture}=require('../../fixtures/synthetic.ts'),{OfflineController}=require('../../src/run.ts');
const {syntheticResult}=require('../../src/providers/mock.ts');
const {createDcoProvider}=require('../../src/dsh/provider.ts'),{createManagedDcoToolPlugin}=require('../../src/dsh/managed-tool.ts');
const {SyntheticReleaseAuthority}=require('../../src/dsh/release.ts'),{createGuardedSyntheticAdapter}=require('../../src/dsh/synthetic-adapter.ts');

// This launcher is the synthetic TCB. It never returns root, controller,
// provider, Agent, adapter, Session or arbitrary RPC/config capabilities.
exports.createSyntheticLauncher=async function(script,scenario='success',options={}) {
  options=Object.freeze({...options});
  const allowedOptions=['compaction','retry','disableDco','observeResult','retryAction','resultAction','durableFault','r7','r7Large','r15'];
  if(Object.keys(options).some(k=>!allowedOptions.includes(k))||
    ['compaction','retry','disableDco','observeResult','r7Large','r15'].some(k=>options[k]!==undefined&&typeof options[k]!=='boolean')||
    (options.retryAction!==undefined&&!['revoke','expire','cancel'].includes(options.retryAction))||
    (options.resultAction!==undefined&&!['revoke-execution','revoke-release','expire','cancel'].includes(options.resultAction))||
    (options.durableFault!==undefined&&!['none','begin_fail','settle_fail','cancel_fail','expiry','expiry_not_sent_fail','baseline'].includes(options.durableFault))||
    (options.r7!==undefined&&(!['normal','hang','invalid-utf8','exit-nonzero'].includes(options.r7)||options.durableFault===undefined||!globalThis.__DCO_OFFLINE_GUARD__.r7SyntheticChild))||
    (options.r15&&(!globalThis.__DCO_OFFLINE_GUARD__.r7SyntheticChild||options.r7!==undefined)))throw Error('invalid launcher options');
  const compactionConfig=options.compaction?Object.freeze({auto:false,summarizationProvider:'dco-scripted',summarizationModel:'synthetic',maxTokens:512}):null;
  const durableRoot=path.join(process.env.DSH_HOME,'db-'+crypto.randomUUID().slice(0,8));
  const root=new Context(),f=fixture(scenario);let controller,durable,factoryError=null,authority,agent,handle,closed=false,config='fixed-synthetic-v1',now=10,markStarted,purpose='coordinator',busy=false,r15Runtime,r15Packet,r15Create,r15BeforeFinalization;
  let r7Backend=null,r7BeforeLaunch=null,markR7Started,markR7Spawned;
  const r7Started=new Promise(resolve=>{markR7Started=resolve;});
  const r7Spawned=new Promise(resolve=>{markR7Spawned=resolve;});
  if(options.r7!==undefined){
    const {createR7SyntheticBackend,r7Identity}=require('../../src/providers/r7-synthetic.ts');
    Object.assign(f.options.host,r7Identity);Object.assign(f.options.grant,r7Identity);
    if(options.r7Large){f.options.inputs.note='x'.repeat(8100);f.options.grant.inputHashes.note=crypto.createHash('sha256').update(f.options.inputs.note).digest('hex');f.options.budget.maxContextBytes=16000;}
    const {mockOnly,...capability}=f.options.capability;f.options.capability={...capability,provider:r7Identity.provider,adapterVersion:r7Identity.adapterVersion,syntheticProcessOnly:true};
    r7Backend=createR7SyntheticBackend(options.r7,info=>{
      const snap=durable.snapshot(),item=snap.items[0];
      assert.equal(item.phase,'intent');assert.equal(snap.reservations,1);assert.equal(item.coreAttemptId,info.attemptId);assert.equal(item.coreLogicalId,info.logicalId);assert.equal(item.inputDigest,info.inputDigest);
      r7BeforeLaunch={phase:item.phase,reservations:snap.reservations,inputDigest:info.inputDigest,attemptId:info.attemptId};markR7Started();
    },()=>markR7Spawned());
    f.options.syntheticBackend=r7Backend;
  }
  if(['expiry','expiry_not_sent_fail'].includes(options.durableFault)){let checks=0;f.options.clock=()=>++checks===1?f.now.value:Date.parse('2027-01-01T00:00:00.000Z');}
  const mockStarted=new Promise(resolve=>{markStarted=resolve;});
  const calls=[],retryObserved=[],resultObserved=[];let handoffs=0;
  try {
    for(const n of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-subagent','dsh-tools','dsh-session','dsh-llm','dsh-agent','dsh-agent-loop','cordis-plugin-loader','dsh-skill'])await root.plugin(mod(n).default,{});
    await root.plugin(mod('dsh-tool-executor-native'),{});
    if(options.compaction||options.retry)await root.plugin(mod('dsh-token-meter').default,{});
    await root.plugin(mod('dsh-skill-filesystem'),{includeDefaultRoots:false,customSkillDirs:options.disableDco?[]:[path.join(process.cwd(),'skills')],watch:false});
    const owned=createDcoProvider(()=>{try{if(options.durableFault!==undefined){const {DurableOfflineCoordinator}=require('../../src/durable.ts');const fault=['none','expiry','baseline'].includes(options.durableFault)?null:options.durableFault==='expiry_not_sent_fail'?'not_sent_fail':options.durableFault;durable=new DurableOfflineCoordinator(durableRoot,f.options,fault,({evidence})=>evidence==='fixture-confirmed','create');controller=durable.controller();if(options.durableFault==='baseline')controller.changeBaseline('synthetic-changed-revision');}else controller=new OfflineController(f.options);markStarted();return controller;}catch(e){factoryError=String(e.message);throw e;}});
    if(options.observeResult)root.on('tools/result',(exec,result)=>{
      if(exec.name!=='dco_delegate')return;
      resultObserved.push({content:structuredClone(result.content),receipts:authority.receipts(),
        alreadyCommitted:exec.agent.session.snapshotEvents().some(e=>e.type==='tool/result'&&JSON.stringify(e.data).includes('synthetic result'))});
      if(options.resultAction==='revoke-execution')authority.revokeExecution();
      else if(options.resultAction==='revoke-release'){authority.revokeRelease();if(controller)controller.revoke();}
      else if(options.resultAction==='expire'){now=100;if(controller)controller.cancel();}
      else if(options.resultAction==='cancel'){authority.revokeRelease();authority.revokeExecution();if(controller)controller.cancel();exec.agent.cancel({kind:'user'});}
    });
    const r15Provider={async startManaged(request,auth,token){
      const {canonical}=require('../../src/contracts.ts');
      if(!options.r15||request?.parent!==agent||auth!==authority||!r15Create||!r15Packet||request.signal?.aborted||
        request.prompt?.length!==1||request.prompt[0]?.type!=='text')throw Error('synthetic session denied');
      let proposed;try{proposed=JSON.parse(request.prompt[0].text);}catch{throw Error('synthetic request denied');}
      if(canonical(proposed)!==canonical(r15Packet.request))throw Error('synthetic request denied');
      auth.claimDispatch({agent,session:agent.session,token,signal:request.signal});
      if(!r15Runtime)r15Runtime=r15Create();
      let own,disposed=false;
      const abort=()=>r15Runtime.revoke();request.signal.addEventListener('abort',abort,{once:true});
      const result=r15Runtime.consult(r15Packet).then(value=>{own=value.attempt;const projected=value.status==='usable_synthetic'&&!request.signal.aborted?
        {output:[{type:'text',text:'{"ready":true}'}],stopReason:'completed'}:{output:[],stopReason:'error'};
        r15BeforeFinalization={projected:structuredClone(projected),receipts:authority.receipts(),releases:r15Runtime.state().releases.length};return projected;})
        .finally(()=>request.signal.removeEventListener('abort',abort));
      return Object.freeze({result,async dispose(){await result;disposed=true;},fence(){if(own)r15Runtime.discardSynthetic(own);r15Runtime.revoke();},
        stage(){if(!disposed||!own||request.signal.aborted)throw Error('synthetic stage denied');
          const staged=r15Runtime.stageToScriptedHost(own,r15Packet,{authority:auth,agent,session:agent.session,token});
          if(options.resultAction==='revoke-release')auth.revokeRelease();
          return staged;}});
    }};
    const managed=createManagedDcoToolPlugin(options.r15?r15Provider:owned.toolProvider,mod('dsh-tools').defineTool,a=>a===agent?authority:undefined);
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
    handle=await root.agents.create({sessionId:'dco-synthetic-session',agentOptions:{provider:'dco-scripted',model:'synthetic'},meta:{cwd:process.cwd()},setup:async(ctx,a)=>{
      await root.agentPresets.mount(ctx,'dco-test');agent=a;owned.bindParent(a);
      const cwd=root.workingDirectory.get(a.session);
      const fileHash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      const readConfig=()=>JSON.stringify({marker:config,retryPolicy:retryPolicy??null,retryPlugin:!!options.retry,compactionConfig,durableFault:options.durableFault??null,resultObserver:!!options.observeResult,profileHash:fileHash(path.join(profile,'cordis.patch.yml')),
        skillHash:options.disableDco?null:fileHash(path.join(process.cwd(),'skills/dco/SKILL.md')),
        schemas:root.tools.schemas(a).sort((x,y)=>x.name.localeCompare(y.name)),
        providers:root.llm.listProviders(),forkProvider:root.subagents.getProvider('fork')!==undefined,
        dcoProvider:root.subagents.getProvider('dco')!==undefined,
        forbidden:['sessionController','typertGateway','remoteAccess','sessionPersistence','sessionQuery','sdkSessionActivation','pluginManager','configEditor'].map(n=>root.get(n)!==undefined)});
      const pinnedConfig=readConfig();
      const host=f.options.host,grant=f.options.grant;let expectedBinding={taskId:host.taskId,resourceId:host.resourceId,provider:host.provider,adapterVersion:host.adapterVersion,purpose:host.purpose,audience:host.audience,classification:host.classification,grantId:grant.id,baseline:host.baseline,inputHashes:grant.inputHashes,generation:0};
      if(options.r15){
        const {SyntheticConsultSession,syntheticPacketDigest}=require('../../src/consult/synthetic-session.ts'),{digest}=require('../../src/contracts.ts');
        const current=Date.now(),input='synthetic evidence only',grant15={id:'r15-host-grant',resource:'inert-resource',authority:'synthetic-authority',purpose:'offline-test',
          classification:'public-synthetic',scope:'P0-no-tools',recipient:'synthetic-coordinator',agent:String(a.id),session:a.session.id,envelope:'synthetic-echo-only',
          generation:1,expiresAt:current+60000,revoked:false,capacity:2,maxTasks:2,overlap:true,bootstrapManifestDigest:null,retained:[],
          allowedTargets:['coordinator','result-observer','session-history','test-observer']};
        r15Packet={taskId:'task-synthetic',baseline:'synthetic-baseline',logicalId:'r15-logical',attemptId:crypto.randomUUID(),resourceId:grant15.resource,
          provider:'synthetic-process',adapterVersion:'synthetic-v1',grantId:grant15.id,inputHashes:{note:digest(input)},inputContents:{note:input},
          reviewTarget:null,reviewContent:null,effectiveScope:[],deadline:new Date(current+60000).toISOString(),request:{...f.request,requestedScope:[]}};
        const evidence=['authority','configuration','economic','route','disclosure'].map(kind=>({kind,source:'dsh-fixture',provenance:'synthetic',resource:grant15.resource,
          purpose:grant15.purpose,observedAt:current-1000,expiresAt:current+60000,status:'current',complete:true,invalidated:false}));
        const r15Root=path.join(process.env.DSH_HOME,'r15-'+crypto.randomUUID());
        r15Create=()=>new SyntheticConsultSession(r15Root,'create',grant15,evidence,
          {'task-synthetic':{packetDigest:syntheticPacketDigest(r15Packet),input,distinctness:'r15-distinct'}});
        expectedBinding={taskId:r15Packet.taskId,classification:'synthetic',grantId:grant15.id,generation:grant15.generation};
      }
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
      whenR7Started(){ensure();return r7Started;},
      whenR7Spawned(){ensure();return r7Spawned;},
      r7BeforeLaunch(){ensure();return structuredClone(r7BeforeLaunch);},
      r7Process(){ensure();return r7Backend?.getProcessEvidence()??null;},
      r7Quiescent(){ensure();return r7Backend?.isQuiescent()??true;},
      r15Snapshot(){ensure();return r15Runtime?.state()??null;},
      r15BeforeFinalization(){ensure();return structuredClone(r15BeforeFinalization??null);},
      async compact(){ensure();if(!options.compaction||busy)throw Error('compaction unavailable');busy=true;purpose='compaction';try{return await root.compaction.compactNow(agent,new AbortController().signal);}finally{purpose='coordinator';busy=false;}},
      receipts(){ensure();return authority.receipts();},
      durableSnapshot(){ensure();return durable?durable.snapshot():null;},
      reconcileDurable(){ensure();if(!durable)throw Error('no durable controller');const item=durable.snapshot().items.find(x=>['intent','cancelled','unknown_in_flight'].includes(x.phase));if(!item)throw Error('no uncertain attempt');durable.reconcile({attemptId:item.attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture-confirmed'});},
      stats(){ensure();const snap=controller?.snapshot(),events=agent.session.snapshotEvents(),start=events.findLastIndex(e=>e.type==='turn/start'),end=events.findLastIndex(e=>e.type==='turn/end');
        const usage=(options.retry&&start>=0&&end>=start)?require(base+'dsh-token-meter/lib/types/client.js').deriveTurnTokenUsage(events.slice(start,end+1)):undefined;
        return {calls:calls.length,handoffs,mockCalls:options.r7===undefined?(snap?.providerCalls??0):0,adapterCalls:r7Backend?.invocations??0,reservations:snap?.reservations??0,attempts:snap?.attempts??0,controllers:owned.metrics.controllers,factoryError,pending:managed.pending(),managedCounts:managed.counts(),tools:calls[0]?.tools.map(x=>x.name).sort()??[],requestBytes:calls[0]?.requestBytes??null,schemaBytes:calls[0]?.schemaBytes??null,retryEvents:events.filter(e=>e.type==='llm/retry').length,retryObserved:[...retryObserved],turnUsage:usage??null};},
      messages(index){ensure();return structuredClone(calls[index]?.messages??[]);},
      observedResults(){ensure();return structuredClone(resultObserved);},
      toolEvents(){ensure();return structuredClone(agent.session.snapshotEvents().filter(e=>e.type==='tool/result').map(e=>e.data));},
      async dispose(settleMock=false){if(closed)return;closed=true;managed.dispose();authority.dispose();if(settleMock&&controller)controller.resolveMock();await handle.dispose();const snapshot=controller?.snapshot(),events=agent.session.snapshotEvents().filter(e=>e.type==='tool/result').map(e=>e.data);await root.loader.root.update([]);await root.loader.await();await root.fiber.dispose();if(durable)durable.close();if(r15Runtime)r15Runtime.close();return {managedCounts:managed.counts(),pending:managed.pending(),receipts:authority.receipts().length,snapshot,events};},
    });
  } catch(error) {await root.fiber.dispose();throw error;}
};
