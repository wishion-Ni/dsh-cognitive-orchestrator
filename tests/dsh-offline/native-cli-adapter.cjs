'use strict';
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const {LlmAdapter}=require(base+'dsh-llm/lib/index.js'),{fixture}=require('../../fixtures/synthetic.ts');
exports.inject=['llm'];
exports.apply=ctx=>{
 let calls=0;
 class Scripted extends LlmAdapter {
  async *stream(options){
   calls++;
   if(calls===1){
    globalThis.__DCO_MANUAL_SKILL_SEEN__=JSON.stringify(options.messages).includes('host-authorized bounded dco_delegate');
    const args=JSON.stringify({request:JSON.stringify(fixture().request)}),block={type:'tool-call',id:'manual',name:'dco_delegate',arguments:args};
    yield {type:'block-start',index:0,blockType:'tool-call'};yield {type:'tool-call-delta',index:0,id:block.id,name:block.name,argumentsDelta:args};
    yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'tool-calls'}};return;
   }
   const tool=(options.messages??[]).filter(x=>x.role==='tool').at(-1);
   globalThis.__DCO_CLI_TOOL_STATUS__=JSON.stringify(tool?.content??[]);
   globalThis.__DCO_CLI_NOTIFY__?.();
   const text='inert native CLI continuation';
   yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text};yield {type:'block-end',index:0,block:{type:'text',text}};yield {type:'finish',reason:{kind:'stop'}};
  }
 }
 const adapter=new Scripted();globalThis.__DCO_CLI_SCRIPTED_CALLS__=()=>calls;
 return ctx.llm.registerAdapter(['dco-scripted'],adapter);
};
