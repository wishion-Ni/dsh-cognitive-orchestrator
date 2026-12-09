'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const mod=name=>require(base+name+'/lib/index.js');
const {Context}=mod('cordis');
const {LlmAdapter,createUserMessage}=mod('dsh-llm');
const {
  workspace,dailyPolicy,installPolicy,observeResponse,depsFor,canonicalLedger,
}=require('../fixtures/daily.ts');
const {apply,inject}=require('../../src/dsh/coop-tool.ts');
const {createOfficialBackend}=require('../../src/providers/manual-backend.ts');

const fast=process.env.COOP_FAST==='1';
class Scripted extends LlmAdapter {
  constructor(){super();this.calls=[];}
  async *stream(options){
    const {signal,...serializable}=options;
    this.calls.push(structuredClone({messages:options.messages,tools:options.tools}));
    if(fast){
      const text='direct fast path result';
      yield {type:'block-start',index:0,blockType:'text'};
      yield {type:'text-delta',index:0,text};
      yield {type:'block-end',index:0,block:{type:'text',text}};
      yield {type:'finish',reason:{kind:'stop'}};
      return;
    }
    if(this.calls.length===1){
      const args=JSON.stringify({task:'Review a public-safe concurrency tradeoff.'});
      const block={type:'tool-call',id:'coop-call-1',name:'dco_consult',arguments:args};
      yield {type:'block-start',index:0,blockType:'tool-call'};
      yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
      yield {type:'block-end',index:0,block};
      yield {type:'finish',reason:{kind:'tool-calls'}};
      return;
    }
    const text=this.calls.length===2?'continued with cooperative candidate':'unexpected extra turn';
    yield {type:'block-start',index:0,blockType:'text'};
    yield {type:'text-delta',index:0,text};
    yield {type:'block-end',index:0,block:{type:'text',text}};
    yield {type:'finish',reason:{kind:'stop'}};
  }
}

(async()=>{
  const ws=workspace(),root=new Context();
  let answerer=null,backendCalls=0;
  try{
    for(const name of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-subagent',
      'dsh-tools','dsh-session','dsh-llm','dsh-agent','dsh-agent-loop','dsh-tool-executor-native']){
      const plugin=mod(name);await root.plugin(plugin.default??plugin,{});
    }
    const uq=mod('dsh-user-questions');await root.plugin(uq.default??uq,{});
    await root.plugin(mod('dsh-agent-default-model').default??mod('dsh-agent-default-model'),{provider:'dco-scripted',model:'synthetic'});
    const now=Date.now(),policy=dailyPolicy(ws.folders,now,{coordinatorProvider:'dco-scripted',coordinatorModel:'synthetic'});
    installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const deps={...depsFor(ws,canonicalLedger(ws.folders)),verifyExecutable:()=>{},
      backend:(plan)=>createOfficialBackend({
        resourceDigest:plan.approval.resourceDigest,grantDigest:plan.approval.grantDigest,grantId:plan.approval.grantId,
        taskId:plan.approval.taskId,inputDigest:plan.approval.inputDigest,expiresAt:plan.approval.expiresAt,
        sessionDigest:plan.approval.sessionDigest,dshConfigDigest:plan.approval.dshConfigDigest,
        coordinatorProvider:plan.approval.coordinatorProvider,coordinatorModel:plan.approval.coordinatorModel,
      },async()=>{backendCalls++;return {status:'completed',candidate:'inert cooperative candidate'};},()=>{})};
    await root.plugin({inject:[...inject],apply:(ctx)=>apply(ctx,{root:ws.daily,deps})});
    const llm=new Scripted();
    const reg=ctx=>ctx.llm.registerAdapter(['dco-scripted'],llm);reg.inject=['llm'];await root.plugin(reg);
    const handle=await root.agents.create({sessionId:'coop-native-session',
      agentOptions:{provider:'dco-scripted',model:'synthetic'},meta:{cwd:process.cwd()}});
    const agent=handle.agent;
    let asked=0;
    agent.ctx.on('user-questions/request',async (request,next)=>{
      asked++;
      assert.equal(request.questions.length,1);
      assert.equal(request.questions[0].intent?.kind,'approval');
      return {answers:[{id:'dco-consult-approval',selected:[process.env.COOP_REJECT==='1'?'Reject':'Approve']}]};
    });
    agent.send(createUserMessage({content:[{type:'text',text:'public synthetic task'}],source:{kind:'user'}}),'next-turn',true);
    await agent.whenIdle();
    if(fast){
      assert.equal(asked,0);assert.equal(llm.calls.length,1);assert.equal(backendCalls,0);
      assert.ok(llm.calls[0].tools.some(tool=>tool.name==='dco_consult'));
      console.log(JSON.stringify({nativeCoop:false,fastPath:true,asked,calls:llm.calls.length,tool:true}));
    }else if(process.env.COOP_REJECT==='1'){
      assert.equal(asked,1);assert.equal(llm.calls.length,2);
      const resultText=JSON.stringify(llm.calls[1].messages);
      assert.match(resultText,/did not approve/);assert.ok(!resultText.includes('inert cooperative candidate'));
      assert.equal(backendCalls,0);
      console.log(JSON.stringify({nativeCoop:true,rejected:true,asked,calls:llm.calls.length,tool:true,dispatched:false}));
    }else{
      assert.equal(asked,1);
      assert.equal(llm.calls.length,2);
      assert.ok(llm.calls[0].tools.some(tool=>tool.name==='dco_consult'));
      const resultText=JSON.stringify(llm.calls[1].messages);
      assert.match(resultText,/inert cooperative candidate/);
      assert.equal(backendCalls,1);
      assert.ok(agent.session.snapshotEvents().some(event=>event.type==='assistant/message'&&JSON.stringify(event.data).includes('continued with cooperative candidate')));
      console.log(JSON.stringify({nativeCoop:true,asked,calls:llm.calls.length,tool:true,candidateInContext:true,fastPath:'not-invoked'}));
    }
  }finally{ws.cleanup();await root.fiber.dispose();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
