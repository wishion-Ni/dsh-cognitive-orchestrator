
'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const mod=name=>require(base+name+'/lib/index.js');
const {Context}=mod('cordis');
const stages=[];
async function main(){
  const root=new Context();
  try {
    for(const name of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-subagent','dsh-tools']){
      const plugin=mod(name).default;
      if(typeof plugin!=='function')throw Error('missing default plugin '+name);
      await root.plugin(plugin,{});
      stages.push(name);
    }
    assert.ok(root.subagents);assert.ok(root.tools);
    const {createDcoProviderPlugin}=require('../../src/dsh/provider.ts');
    const {OfflineController}=require('../../src/run.ts');
    const {fixture}=require('../../fixtures/synthetic.ts');
    const f=fixture(),plugin=createDcoProviderPlugin(()=>new OfflineController(f.options));
    await root.plugin(plugin.apply);
    assert.equal(root.subagents.getProvider('dco'),plugin.provider);
    const parent={};plugin.bindParent(parent);
    await assert.rejects(root.subagents.getProvider('dco').start({
      parent,signal:new AbortController().signal,
      prompt:[{type:'text',text:JSON.stringify(f.request)}],
    }),/direct provider dispatch denied/);
    assert.equal(plugin.metrics.controllers,0);
    const native=mod('dsh-tool-subagent');
    await root.plugin(native,{provider:'dco',toolName:'dco_delegate',maxDepth:'provider-managed',modelSelection:false,modelDiscovery:false});
    assert.ok(root.tools.get('dco_delegate'));
    assert.equal(root.tools.get('list_subagent_models'),undefined);
    assert.equal(plugin.metrics.controllers,0);
    console.log(JSON.stringify({stages,actualSubagentRegistry:true,registeredProvider:'dco',nativeDelegateVisible:true,modelDiscoveryVisible:false,controllersBeforeUse:plugin.metrics.controllers,blockedGuardAttempts:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
  } finally {await root.fiber.dispose();}
}
main().catch(e=>{console.error(JSON.stringify({message:e.message,stages}));process.exitCode=1;});
