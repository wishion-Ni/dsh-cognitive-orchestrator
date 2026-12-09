'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const mod=name=>require(base+name+'/lib/index.js');
const {Context}=mod('cordis');
const {LlmAdapter,createUserMessage,resolveRetryPolicy}=mod('dsh-llm');
const {apply:telemetryApply,inject:telemetryInject}=require('../../src/dsh/telemetry-plugin.ts');
const {getTelemetryStore}=require('../../src/telemetry/current.ts');

class Scripted extends LlmAdapter{
  constructor(mode){super();this.mode=mode;this.calls=0;}
  providerRetryPolicy(){return resolveRetryPolicy({mode:'normal',maxRetries:1,backoff:{initialDelayMs:1,maxDelayMs:1,jitterRatio:0}},'synthetic');}
  async *stream(){
    this.calls++;
    const usage=(input,output)=>[{type:'usage',usage:{inputTokens:input,outputTokens:output,totalTokens:input+output,
      cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0}}];
    if(this.mode==='retry'&&this.calls===1){
      yield* usage(4,2);
      yield {type:'finish',reason:{kind:'error',failure:{message:'synthetic failure',code:'TRANSPORT'}}};
      return;
    }
    if(this.mode==='retry-missing'&&this.calls===1){
      yield {type:'finish',reason:{kind:'error',failure:{message:'synthetic failure',code:'TRANSPORT'}}};
      return;
    }
    if(this.mode==='invalid'){
      yield {type:'usage',usage:{inputTokens:4,outputTokens:2,totalTokens:1,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0}};
      yield {type:'finish',reason:{kind:'stop'}};
      return;
    }
    yield {type:'block-start',index:0,blockType:'text'};
    yield {type:'text-delta',index:0,text:'synthetic'};
    yield {type:'block-end',index:0,block:{type:'text',text:'synthetic'}};
    if(this.mode!=='missing')yield* usage(this.mode==='retry'||this.mode==='retry-missing'?10:4,
      this.mode==='retry'||this.mode==='retry-missing'?5:2);
    yield {type:'finish',reason:{kind:'stop'}};
  }
}

async function run(mode){
  const root=new Context();
  try{
    for(const name of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-tools',
      'dsh-session','dsh-llm','dsh-agent','dsh-agent-loop','dsh-token-meter'])await root.plugin(mod(name).default??mod(name),{});
    await root.plugin(mod('dsh-tool-executor-native'),{});
    await root.plugin(mod('dsh-llm-retry'),{});
    await root.plugin({inject:[...telemetryInject],apply:(ctx)=>telemetryApply(ctx,{root:process.env.DCO_TELEMETRY_ROOT})});
    const llm=new Scripted(mode),reg=ctx=>ctx.llm.registerAdapter(['dco-scripted'],llm);reg.inject=['llm'];await root.plugin(reg);
    const sessions=[];const count=mode==='multiple'?2:1;
    for(let index=0;index<count;index++){
      const sessionId='telemetry-'+mode+'-'+index;
      const handle=await root.agents.create({sessionId,agentOptions:{provider:'dco-scripted',model:'synthetic'},meta:{cwd:process.cwd()}});
      handle.agent.send(createUserMessage({content:[{type:'text',text:'synthetic telemetry task'}],source:{kind:'user'}}),'next-turn',true);
      await handle.agent.whenIdle();
      sessions.push({sessionId,stats:getTelemetryStore().stats('session',sessionId).text});
      await handle.dispose();
    }
    const turnPath=path.join(process.env.DCO_TELEMETRY_ROOT,'events.jsonl');
    let context=null;
    try{const records=fs.readFileSync(turnPath,'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line));
      context=records.filter(record=>record.kind==='turn').at(-1)?.context??null;}catch{}
    console.log(JSON.stringify({mode,calls:llm.calls,context,sessions,telemetry:getTelemetryStore()?.stats('last').text}));
  }finally{await root.fiber.dispose();}
}

(async()=>{for(const mode of ['normal','missing','retry','retry-missing','invalid','multiple'])await run(mode);})().catch(error=>{
  console.error(error.stack);process.exitCode=1;
});
