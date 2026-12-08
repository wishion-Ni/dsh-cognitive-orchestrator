'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const mod=name=>require(base+name+'/lib/index.js');
const {Context}=mod('cordis');

(async()=>{
  const root=new Context();
  try{
    for(const name of ['dsh-session-projection','dsh-system-prompt','dsh-tools','dsh-commands'])await root.plugin(mod(name).default,{});
    const daily=await import('../../src/dsh/daily-plugin.ts');
    daily.apply(root,{root:process.env.DSH_HOME+'/daily'});
    const agent={id:'session-daily-load'};
    const found=root.commands.find(agent,'dco');
    assert.equal(found?.name,'dco');
    assert.equal(root.get('tools')!==undefined,true);
    console.log(JSON.stringify({loaded:true,command:found.name,modelTool:false}));
  }finally{await root.fiber.dispose();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
