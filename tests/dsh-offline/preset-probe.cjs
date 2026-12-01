'use strict';
const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/', mod=n=>require(base+n+'/lib/index.js');
const {Context}=mod('cordis');const root=new Context(), stages=[];
async function main(){try{
for(const name of ['dsh-session-projection','dsh-system-prompt','dsh-fs-local','dsh-working-directory','dsh-tools','dsh-agent','cordis-plugin-loader']){await root.plugin(mod(name).default,{});stages.push(name);}
root.loader.builtins['dco-safe-workdir']=mod('dsh-tool-working-directory');await root.plugin(mod('dsh-agent-preset-registry').default,{default:'dco-offline'});stages.push('preset-registry');
let firstImportError;const internal=root.loader.internal,originalImport=internal.import.bind(internal);internal.import=async(...args)=>{try{return await originalImport(...args)}catch(e){firstImportError={code:e.code??null,message:e.message};throw e}};const badDispose=await root.agentPresets.register({id:'dco-invalid',plugins:[{id:'bad-prefix',name:'builtin:dco-safe-workdir',config:{}}]});const bad=(await root.agentPresets.list()).find(x=>x.id==='dco-invalid');assert.match(bad.broken,/never started/);assert.ok(firstImportError);await badDispose();await root.plugin(mod('dsh-agent-preset').default,{id:'dco-offline',name:'Synthetic test',plugins:[{id:'safe-workdir',name:'cordis:dco-safe-workdir',config:{}}]});stages.push('preset-row');
const roster=await root.agentPresets.list();assert.equal(roster.length,1);assert.equal(roster[0].broken,undefined);console.log(JSON.stringify({stages,registry:!!root.agentPresets,roster,previousBadPrefix:true,firstImportError,profileOutcome:'minimal-preset-registered',blocked:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
}finally{await root.fiber.dispose();}}
main().catch(e=>{console.error(JSON.stringify({error:e.message,stages}));process.exitCode=1;});
