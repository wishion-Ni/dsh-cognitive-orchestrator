'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const mod=name=>require(base+name+'/lib/index.js');
const {Context}=mod('cordis');
const {LlmAdapter,createUserMessage}=mod('dsh-llm');
const {workspace,dailyPolicy,installPolicy,observeResponse,depsFor,canonicalLedger}=require('../fixtures/daily.ts');
const {apply,inject}=require('../../src/dsh/coop-tool.ts');
const {createOfficialBackend}=require('../../src/providers/manual-backend.ts');

const mode=process.env.COOP_SKILL_MODE??'approve';
class Scripted extends LlmAdapter {
  constructor(){super();this.calls=[];}
  async *stream(options){
    this.calls.push(structuredClone({messages:options.messages,tools:options.tools}));
    const text=(value)=>{
      const block={type:'text',text:value};
      return [
        {type:'block-start',index:0,blockType:'text'},
        {type:'text-delta',index:0,text:value},
        {type:'block-end',index:0,block},
        {type:'finish',reason:{kind:'stop'}},
      ];
    };
    if(mode==='fast'){yield* text('direct fast-path result');return;}
    if(this.calls.length===1){
      const args=JSON.stringify({name:'dco-cooperative'});
      const block={type:'tool-call',id:'skill-call-1',name:'skill',arguments:args};
      yield {type:'block-start',index:0,blockType:'tool-call'};
      yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
      yield {type:'block-end',index:0,block};
      yield {type:'finish',reason:{kind:'tool-calls'}};
      return;
    }
    if(this.calls.length===2){
      const args=JSON.stringify({task:'Review a public-safe concurrency trade-off for a synthetic fixture.'});
      const block={type:'tool-call',id:'coop-call-1',name:'dco_consult',arguments:args};
      yield {type:'block-start',index:0,blockType:'tool-call'};
      yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
      yield {type:'block-end',index:0,block};
      yield {type:'finish',reason:{kind:'tool-calls'}};
      return;
    }
    yield* text(mode==='reject'
      ? 'continued without the expert after the declined proposal'
      : mode==='unavailable'
        ? 'continued after the unavailable proposal'
        : 'continued with the cooperative candidate');
  }
}

(async()=>{
  const ws=workspace(),root=new Context();
  let answerer=null,backendCalls=0,asked=0;
  try{
    for(const name of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-subagent',
      'dsh-tools','dsh-session','dsh-llm','dsh-agent','dsh-agent-loop','dsh-tool-executor-native',
      'dsh-user-questions','dsh-skill']){
      const plugin=mod(name);await root.plugin(plugin.default??plugin,{});
    }
    const sourceSkill=path.join(process.cwd(),'skills','dco-cooperative');
    const userSkill=path.join(process.env.DSH_HOME,'skills','dco-cooperative');
    fs.mkdirSync(path.dirname(userSkill),{recursive:true});
    fs.cpSync(sourceSkill,userSkill,{recursive:true});
    const skillDigest=crypto.createHash('sha256').update(fs.readFileSync(path.join(userSkill,'SKILL.md'))).digest('hex');
    await root.plugin(mod('dsh-skill-filesystem').default??mod('dsh-skill-filesystem'),
      {watch:false});
    await root.plugin(mod('dsh-tool-skill').default??mod('dsh-tool-skill'),{});
    await root.plugin(mod('dsh-agent-default-model').default??mod('dsh-agent-default-model'),{provider:'dco-scripted',model:'synthetic'});

    const now=Date.now(),policy=dailyPolicy(ws.folders,now,{coordinatorProvider:'dco-scripted',coordinatorModel:'synthetic',
      ...(mode==='unavailable'?{cooperativeAuthorized:false}:{})});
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
    const handle=await root.agents.create({sessionId:'coop-skill-session',
      agentOptions:{provider:'dco-scripted',model:'synthetic'},meta:{cwd:process.cwd()}});
    const agent=handle.agent;
    agent.ctx.on('user-questions/request',async(request)=>{
      asked++;
      assert.equal(request.questions.length,1);
      assert.equal(request.questions[0].intent?.kind,'approval');
      assert.ok(request.questions[0].detail.includes('public-safe concurrency trade-off'));
      assert.equal(backendCalls,0,'no dispatch may occur before the human answer');
      return {answers:[{id:'dco-consult-approval',selected:[mode==='reject'?'Reject':'Approve']}]};
    });
    agent.send(createUserMessage({content:[{type:'text',text:'A public synthetic task that may need a second opinion.'}],source:{kind:'user'}}),'next-turn',true);
    await agent.whenIdle();

    const firstTools=llm.calls[0].tools.map(t=>t.name);
    assert.ok(firstTools.includes('skill'),'native skill tool missing');
    assert.ok(firstTools.includes('dco_consult'),'cooperative tool missing');
    if(mode==='fast'){
      assert.equal(llm.calls.length,1);
      assert.equal(asked,0);
      assert.equal(backendCalls,0);
      assert.ok(!JSON.stringify(llm.calls[0].messages).includes('Default: Fast Path'));
      console.log(JSON.stringify({nativeSkill:true,fastPath:true,calls:1,asked:0,backendCalls:0}));
    }else{
      assert.equal(llm.calls.length,3,'skill load, proposal, and continuation are three model turns');
      assert.equal(asked,mode==='unavailable'?0:1);
      const loaded=JSON.stringify(llm.calls[1].messages);
      assert.ok(loaded.includes('Default: Fast Path'),'skill body was not loaded into the next turn');
      assert.ok(loaded.includes(JSON.stringify(userSkill).slice(1,-1)),'loaded skill path must be the reviewed user-root copy');
      if(mode==='reject'){
        assert.equal(backendCalls,0);
        assert.ok(JSON.stringify(llm.calls[2].messages).includes('did not approve'));
        assert.ok(!JSON.stringify(llm.calls[2].messages).includes('inert cooperative candidate'));
        console.log(JSON.stringify({nativeSkill:true,loaded:true,proposal:true,rejected:true,calls:3,asked:1,backendCalls:0,skillDigest}));
      }else if(mode==='unavailable'){
        assert.equal(asked,0);
        assert.equal(backendCalls,0);
        assert.match(JSON.stringify(llm.calls[2].messages),/not authorized or is disabled/);
        console.log(JSON.stringify({nativeSkill:true,loaded:true,proposal:true,unavailable:true,calls:3,asked:0,backendCalls:0,skillDigest}));
      }else{
        assert.equal(backendCalls,1);
        assert.ok(JSON.stringify(llm.calls[2].messages).includes('inert cooperative candidate'));
        assert.ok(agent.session.snapshotEvents().some(event=>event.type==='assistant/message'&&
          JSON.stringify(event.data).includes('continued with the cooperative candidate')));
        console.log(JSON.stringify({nativeSkill:true,loaded:true,proposal:true,approved:true,candidateInContext:true,calls:3,asked:1,backendCalls:1,skillDigest}));
      }
    }
  }finally{ws.cleanup();await root.fiber.dispose();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
