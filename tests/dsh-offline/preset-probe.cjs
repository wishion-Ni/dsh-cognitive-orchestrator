'use strict';
const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/', mod=n=>require(base+n+'/lib/index.js');
const {Context}=mod('cordis');const root=new Context(), stages=[];
async function main(){try{
for(const name of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-tools','dsh-agent','cordis-plugin-loader']){await root.plugin(mod(name).default,{});stages.push(name);}
root.loader.builtins['dco-safe-workdir']=mod('dsh-tool-working-directory');await root.plugin(mod('dsh-agent-preset-registry').default,{default:'dco-offline'});stages.push('preset-registry');
await root.plugin(mod('dsh-agent-preset').default,{id:'dco-offline',name:'Synthetic test',plugins:[{id:'safe-workdir',name:'builtin:dco-safe-workdir',config:{}}]});stages.push('preset-row');
const roster=await root.agentPresets.list();assert.equal(roster.length,1);assert.match(roster[0].broken,/never started/);console.log(JSON.stringify({stages,registry:!!root.agentPresets,roster,profileOutcome:'blocked',blocked:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
}finally{await root.fiber.dispose();}}
main().catch(e=>{console.error(JSON.stringify({error:e.message,stages}));process.exitCode=1;});
