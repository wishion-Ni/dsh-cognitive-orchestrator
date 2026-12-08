'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const mod=name=>require(base+name+'/lib/index.js');
const {Context}=mod('cordis');
const fixture=require('../fixtures/daily.ts');
const {handleDailyCommand}=require('../../src/consult/daily-host.ts');
const {createOfficialBackend}=require('../../src/providers/manual-backend.ts');
const {dailyPolicy,workspace,installPolicy,observeResponse,canonicalLedger,depsFor}=fixture;

(async()=>{
  const root=new Context(),ws=workspace();
  try{
    for(const name of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-subagent',
      'dsh-tools','dsh-session','dsh-llm','dsh-agent','dsh-agent-loop','cordis-plugin-loader','dsh-skill','dsh-commands'])
      await root.plugin(mod(name).default,{});
    await root.plugin(mod('dsh-tool-executor-native'),{});
    const now=Date.now(),policy=dailyPolicy(ws.folders,now,{coordinatorProvider:'dco-scripted',coordinatorModel:'synthetic'});
    installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const {LlmAdapter}=mod('dsh-llm');
    const adapter=new (class extends LlmAdapter{async *stream(){yield {type:'finish',reason:{kind:'stop'}};}})();
    const reg=ctx=>ctx.llm.registerAdapter(['dco-scripted'],adapter);reg.inject=['llm'];await root.plugin(reg);
    const handle=await root.agents.create({sessionId:'daily-native-session',agentOptions:{provider:'dco-scripted',model:'synthetic'},
      meta:{cwd:process.cwd()},setup:async()=>{}});
    const agent=handle.agent;
    const commands=[];
    const deps={...depsFor(ws,canonicalLedger(ws.folders)),backend:(plan)=>createOfficialBackend({
      resourceDigest:plan.approval.resourceDigest,grantDigest:plan.approval.grantDigest,grantId:plan.approval.grantId,
      taskId:plan.approval.taskId,inputDigest:plan.approval.inputDigest,expiresAt:plan.approval.expiresAt,
      sessionDigest:plan.approval.sessionDigest,dshConfigDigest:plan.approval.dshConfigDigest,
      coordinatorProvider:plan.approval.coordinatorProvider,coordinatorModel:plan.approval.coordinatorModel,
    },async()=>({status:'completed',candidate:'native inert result'}),()=>{})};
    root.commands.register({name:'dco',description:'Daily native command test',handler:async inv=>{
      const r=await handleDailyCommand({ctx:root,agent:inv.agent,line:inv.rawInput,signal:inv.signal,root:ws.daily,deps});
      commands.push({agent:inv.agent,line:inv.rawInput,kind:r.kind});
      return r.kind==='success'?{kind:'success',text:r.text}:{kind:'error',text:r.text};
    }});
    const signal=new AbortController().signal;
    const execution=await root.commands.execute(agent,'/dco consult Review retry handling.',[],signal);
    assert.equal(execution.result.kind,'success');assert.equal(commands.length,1);assert.equal(commands[0].agent,agent);
    assert.equal(commands[0].line.trim(),'consult Review retry handling.');
    console.log(JSON.stringify({nativeCommand:true,agentBound:commands[0].agent===agent,kind:execution.result.kind}));
  }finally{try{await root.fiber.dispose();}finally{ws.cleanup();}}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
