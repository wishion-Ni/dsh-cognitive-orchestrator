
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/',{Context}=require(base+'cordis/lib/index.js');
const persistence=require(base+'dsh-session-persistence-jsonl/lib/index.js'),{SESSION_FORMAT_VERSION}=require(base+'dsh-session/lib/index.js');
const {seedNativeSession}=require('../../src/dsh/session-seed.ts'),{manualProfileArtifacts}=require('../../src/dsh/manual-profile.ts'),{digestStableFile}=require('../../src/consult/file-integrity.ts');
const home=process.env.DSH_HOME,profile=path.join(home,'profiles','dco-manual'),id='session-actual-entry';
let done;const completion=new Promise(resolve=>{done=resolve;});globalThis.__DCO_CLI_NOTIFY__=done;
const watchdog=setTimeout(()=>{console.error('native setup entry did not complete');process.exitCode=1;},20000);
(async()=>{
 const art=manualProfileArtifacts({provider:'deepseek-account',model:'deepseek-flash'}),plugin=path.join(profile,'node_modules','@dco','dsh-manual');
 fs.mkdirSync(plugin,{recursive:true});fs.writeFileSync(path.join(profile,'package.json'),art.manifest);
 fs.writeFileSync(path.join(profile,'cordis.patch.yml'),art.patch);fs.writeFileSync(path.join(plugin,'package.json'),art.pluginManifest);fs.writeFileSync(path.join(plugin,'index.cjs'),art.pluginCode);
 const seed=new Context();try{await seedNativeSession(seed,persistence,path.join(home,'sessions'),id,home,SESSION_FORMAT_VERSION);}finally{await seed.fiber.dispose();}
 let officialBackendRequests=0;const manualModule=require.resolve('../../src/dsh/manual-host.ts');
 require.cache[manualModule]={id:manualModule,filename:manualModule,loaded:true,exports:{createManualDshComponents(){officialBackendRequests++;throw Error('official backend forbidden during inspection');}}};
 const setupModule=require.resolve('../../src/dsh/setup-authority.ts');
 require.cache[setupModule]={id:setupModule,filename:setupModule,loaded:true,exports:{loadSetupAuthority:()=>{if(process.env.DCO_INERT_ASAR_SHA)assert.equal(require('../../src/consult/file-integrity.ts').digestDshArchive(process.execPath),process.env.DCO_INERT_ASAR_SHA);return {record:{sessionId:id,dshExecutable:process.execPath,dshExecutableDigest:digestStableFile(process.execPath)}};}}};
 process.env.DCO_SETUP_INSPECTION='1';process.chdir(home);
 require('../../src/dsh/setup-inspection-entry.cjs');await completion;
 const audit=new Context();try{await audit.plugin(persistence,{root:path.join(home,'sessions')});const handle=await audit.sessionPersistence.open(id,'read');try{const state=await handle.read();assert.deepEqual(state.events.map(e=>e.type??e.kind??'unknown'),['session/end-seed','model/selection','permission/preset','sandbox/mode','approval/policy']);}finally{await handle.close();}}finally{await audit.fiber.dispose();}
 const c=JSON.parse(globalThis.__DCO_NATIVE_INSPECTED__);assert.equal(c.selection.provider,'deepseek-account');assert.equal(c.selection.model,'deepseek-flash');
 assert.equal(globalThis.__DCO_SETUP_INSPECTION__.verify(),true);assert.equal(officialBackendRequests,0);
 assert.throws(()=>require(base+'dsh-llm-deepseek/lib/index.js').DeepSeekAdapter.prototype.generate.call({}),/inference denied/);
 console.log(JSON.stringify({actualInspectionEntry:true,nativeProfile:true,inferenceFenced:true,expertDispatches:0,contextCaptured:true,offlineGuard:true}));
})().then(()=>clearTimeout(watchdog),e=>{clearTimeout(watchdog);console.error(e.stack);process.exitCode=1;});
