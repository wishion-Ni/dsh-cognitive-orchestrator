'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pathToFileURL}=require('node:url');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const mod=name=>require(base+name+'/lib/index.js');
const {Context}=mod('cordis');
const {LlmAdapter,createUserMessage}=mod('dsh-llm');
const {workspace,dailyPolicy,installPolicy,observeResponse,depsFor,canonicalLedger}=require('../fixtures/daily.ts');
const {createOfficialBackend}=require('../../src/providers/manual-backend.ts');
const {getTelemetryStore}=require('../../src/telemetry/current.ts');
const modes=(process.env.UNIFIED_SKILL_MODE??'approve,reject,fast').split(',');

class Scripted extends LlmAdapter{
  constructor(mode){super();this.mode=mode;this.calls=[];}
  async *stream(options){
    this.calls.push(structuredClone({messages:options.messages,tools:options.tools}));
    const text=value=>[{type:'block-start',index:0,blockType:'text'},{type:'text-delta',index:0,text:value},
      {type:'block-end',index:0,block:{type:'text',text:value}},{type:'finish',reason:{kind:'stop'}}];
    if(this.mode==='fast'){yield* text('direct fast-path result');return;}
    if(this.calls.length===1){
      const args=JSON.stringify({name:'dco-cooperative'});
      const block={type:'tool-call',id:'skill-call-1',name:'skill',arguments:args};
      yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
      yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
    }
    if(this.calls.length===2){
      const args=JSON.stringify({task:'Review a public-safe concurrency trade-off for a synthetic fixture.'});
      const block={type:'tool-call',id:'coop-call-1',name:'dco_consult',arguments:args};
      yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
      yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
    }
    yield* text(this.mode==='reject'?'continued without the expert after the declined proposal':'continued with the cooperative candidate');
  }
}

async function run(mode){
  const ws=workspace(),root=new Context();
  try{
    for(const name of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-subagent',
      'dsh-tools','dsh-session','dsh-llm','dsh-agent','dsh-agent-loop','dsh-tool-executor-native',
      'dsh-user-questions','dsh-skill','dsh-commands','dsh-token-meter']){
      const plugin=mod(name);await root.plugin(plugin.default??plugin,{});
    }
    const userSkill=path.join(process.env.DSH_HOME,'skills','dco-cooperative');
    fs.mkdirSync(path.dirname(userSkill),{recursive:true});
    fs.cpSync(path.join(process.cwd(),'skills','dco-cooperative'),userSkill,{recursive:true});
    const skillDigest=crypto.createHash('sha256').update(fs.readFileSync(path.join(userSkill,'SKILL.md'))).digest('hex');
    await root.plugin(mod('dsh-skill-filesystem').default??mod('dsh-skill-filesystem'),{watch:false});
    await root.plugin(mod('dsh-tool-skill').default??mod('dsh-tool-skill'),{});
    await root.plugin(mod('dsh-agent-default-model').default??mod('dsh-agent-default-model'),{provider:'dco-scripted',model:'synthetic'});

    const telemetry=await import(pathToFileURL(path.join(process.cwd(),'bundle','dco-telemetry','index.js')).href);
    await root.plugin({inject:[...telemetry.inject],apply:ctx=>telemetry.apply(ctx,{root:process.env.DCO_TELEMETRY_ROOT})});
    getTelemetryStore()?.clear();
    const now=Date.now(),policy=dailyPolicy(ws.folders,now,{coordinatorProvider:'dco-scripted',coordinatorModel:'synthetic'});
    installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    let backendCalls=0;const deps={...depsFor(ws,canonicalLedger(ws.folders)),verifyExecutable:()=>{},
      backend:plan=>createOfficialBackend({resourceDigest:plan.approval.resourceDigest,grantDigest:plan.approval.grantDigest,
        grantId:plan.approval.grantId,taskId:plan.approval.taskId,inputDigest:plan.approval.inputDigest,expiresAt:plan.approval.expiresAt,
        sessionDigest:plan.approval.sessionDigest,dshConfigDigest:plan.approval.dshConfigDigest,
        coordinatorProvider:plan.approval.coordinatorProvider,coordinatorModel:plan.approval.coordinatorModel},
        async()=>{backendCalls++;return {status:'completed',candidate:'inert cooperative candidate'};},()=>{})};
    const daily=await import(pathToFileURL(path.join(process.cwd(),'bundle','dco-daily','index.js')).href);
    await root.plugin({inject:[...daily.inject],apply:ctx=>daily.apply(ctx,{root:ws.daily,deps})});
    const coop=await import(pathToFileURL(path.join(process.cwd(),'bundle','dco-coop','index.js')).href);
    await root.plugin({inject:[...coop.inject],apply:ctx=>coop.apply(ctx,{root:ws.daily,deps})});

    const llm=new Scripted(mode),reg=ctx=>ctx.llm.registerAdapter(['dco-scripted'],llm);reg.inject=['llm'];await root.plugin(reg);
    const handle=await root.agents.create({sessionId:'unified-'+mode,agentOptions:{provider:'dco-scripted',model:'synthetic'},meta:{cwd:process.cwd()}});
    const agent=handle.agent;let asked=0;
    agent.ctx.on('user-questions/request',async request=>{asked++;return {answers:[{id:'dco-consult-approval',selected:[mode==='reject'?'Reject':'Approve']}]};});
    agent.send(createUserMessage({content:[{type:'text',text:'A public synthetic unified-bundle task.'}],source:{kind:'user'}}),'next-turn',true);
    await agent.whenIdle();
    const command=await root.commands.execute(agent,'/dco stats last',[],new AbortController().signal);
    const stats=command?.result?.text??command?.text??JSON.stringify(command);
    const toolNames=llm.calls[0].tools.map(tool=>tool.name);
    assert.ok(toolNames.includes('skill')&&toolNames.includes('dco_consult'));
    if(mode!=='fast'){
      const loaded=JSON.stringify(llm.calls[1].messages);
      assert.ok(loaded.includes('Default: Fast Path'),'skill body loaded');
      assert.ok(loaded.includes(JSON.stringify(userSkill).slice(1,-1)),'skill path loaded');
    }
    if(mode==='fast'){
      assert.equal(llm.calls.length,1);assert.equal(asked,0);assert.equal(backendCalls,0);
      assert.match(stats,/observed turns: 1/);assert.match(stats,/observed consultation proposals: 0/);
    }else if(mode==='reject'){
      assert.equal(llm.calls.length,3);assert.equal(asked,1);assert.equal(backendCalls,0);
      assert.match(stats,/observed consultation proposals: 1/);assert.match(stats,/declined=1/);
      assert.match(stats,/possible dispatch attempts: 0/);
    }else{
      assert.equal(llm.calls.length,3);assert.equal(asked,1);assert.equal(backendCalls,1);
      assert.match(stats,/observed consultation proposals: 1/);assert.match(stats,/completed=1/);
      assert.match(stats,/possible dispatch attempts: 1/);assert.match(stats,/latest consultation: proposal=dco-coop-/);
      assert.ok(agent.session.snapshotEvents().some(event=>event.type==='assistant/message'&&JSON.stringify(event.data).includes('continued with the cooperative candidate')));
    }
    console.log(JSON.stringify({mode,asked,backendCalls,calls:llm.calls.length,skillDigest,stats,
      toolEvents:agent.session.snapshotEvents().filter(event=>String(event.type).startsWith('tool/')).length}));
    await handle.dispose();
  }finally{await root.fiber.dispose();}
}
(async()=>{for(const mode of modes)await run(mode);})().catch(error=>{console.error(error.stack);process.exitCode=1;});
