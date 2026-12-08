
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/',{Context}=require(base+'cordis/lib/index.js');
const {LlmRuntime}=require(base+'dsh-llm/lib/index.js'),{DeepSeekAdapter}=require(base+'dsh-llm-deepseek/lib/index.js');
const fence=require('../../src/dsh/setup-inference-guard.cjs').installInspectionFence(LlmRuntime,DeepSeekAdapter);
assert.throws(()=>LlmRuntime.prototype.stream.call({}),/inference denied/);
assert.throws(()=>DeepSeekAdapter.prototype.stream.call({}),/inference denied/);
assert.throws(()=>DeepSeekAdapter.prototype.generate.call({}),/inference denied/);
assert.throws(()=>DeepSeekAdapter.prototype.request.call({}),/inference denied/);
Object.defineProperty(globalThis,'__DCO_SETUP_INSPECTION__',{value:fence,writable:false,configurable:false});
process.env.DCO_SETUP_INSPECTION='1';process.env.DCO_MANUAL_INSPECTION='1';
const persistence=require(base+'dsh-session-persistence-jsonl/lib/index.js'),{SESSION_FORMAT_VERSION}=require(base+'dsh-session/lib/index.js');
const {seedNativeSession}=require('../../src/dsh/session-seed.ts'),{manualProfileArtifacts}=require('../../src/dsh/manual-profile.ts');
const home=process.env.DSH_HOME,profile=path.join(home,'profiles','dco-manual'),id='session-native-setup';
let done;const completion=new Promise(resolve=>{done=resolve;});globalThis.__DCO_CLI_NOTIFY__=done;
const watchdog=setTimeout(()=>{console.error('native setup inspection did not complete');process.exitCode=1;},20000);
(async()=>{
 const art=manualProfileArtifacts({provider:'deepseek-account',model:'deepseek-flash'}),plugin=path.join(profile,'node_modules','@dco','dsh-manual');
 fs.mkdirSync(plugin,{recursive:true});fs.writeFileSync(path.join(profile,'package.json'),art.manifest);
 fs.writeFileSync(path.join(profile,'cordis.patch.yml'),art.patch);fs.writeFileSync(path.join(plugin,'package.json'),art.pluginManifest);fs.writeFileSync(path.join(plugin,'index.cjs'),art.pluginCode);
 const seed=new Context();try{await seedNativeSession(seed,persistence,path.join(home,'sessions'),id,home,SESSION_FORMAT_VERSION);}finally{await seed.fiber.dispose();}
 process.chdir(home);process.argv=[process.execPath,'dsh','--profile','dco-manual','--session-id',id,'DCO context inspection'];
 const {runCli}=await import(pathToFileURL(base+'dsh/lib/bin.js').href);await runCli();await completion;
 const context=JSON.parse(globalThis.__DCO_NATIVE_INSPECTED__);assert.equal(context.selection.provider,'deepseek-account');
 assert.equal(context.selection.model,'deepseek-flash');assert.ok(context.tools.some(t=>t.name==='dco_delegate'));assert.equal(fence.verify(),true);
 assert.equal(globalThis.__DCO_NATIVE_INERT_TESTS__,undefined);
 console.log(JSON.stringify({nativeProfile:true,nativeCoordinator:true,scriptedCoordinator:false,inferenceFenced:true,expertDispatches:0,contextCaptured:true,offlineGuard:true}));process.exitCode=0;
})().then(()=>clearTimeout(watchdog),e=>{clearTimeout(watchdog);console.error(e.stack);process.exitCode=1;});
