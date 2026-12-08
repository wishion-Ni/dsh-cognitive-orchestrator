'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__?.r7SyntheticChild);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/',{Context}=require(base+'cordis/lib/index.js');
const persistence=require(base+'dsh-session-persistence-jsonl/lib/index.js'),{SESSION_FORMAT_VERSION}=require(base+'dsh-session/lib/index.js');
const {seedNativeSession}=require('../../src/dsh/session-seed.ts'),{manualProfileArtifacts}=require('../../src/dsh/manual-profile.ts');
const home=process.env.DSH_HOME,profile=path.join(home,'profiles','dco-manual'),id='session-native-cli',cwd=home;
let done;const completion=new Promise(resolve=>{done=resolve;});globalThis.__DCO_CLI_NOTIFY__=done;
const watchdog=setTimeout(()=>{console.error('native CLI fixture did not complete');process.exitCode=1;},20000);
(async()=>{
 const art=manualProfileArtifacts({provider:'dco-scripted',model:'synthetic'});
 const plugin=path.join(profile,'node_modules','@dco','dsh-manual'),scripted=path.join(profile,'node_modules','@dco','dsh-scripted');
 fs.mkdirSync(plugin,{recursive:true});fs.mkdirSync(scripted,{recursive:true});
 fs.writeFileSync(path.join(profile,'package.json'),art.manifest);
 const patch=JSON.parse(art.patch);patch.push({id:'deepseek-account',disabled:true},{id:'llm-deepseek-account',disabled:true},
  {insert:[{id:'dco-scripted-native',name:'@dco/dsh-scripted',config:{}}]});
 fs.writeFileSync(path.join(profile,'cordis.patch.yml'),JSON.stringify(patch));
 fs.writeFileSync(path.join(plugin,'package.json'),art.pluginManifest);fs.writeFileSync(path.join(plugin,'index.cjs'),art.pluginCode);
 fs.writeFileSync(path.join(scripted,'package.json'),JSON.stringify({name:'@dco/dsh-scripted',version:'1.0.0',main:'index.cjs',engines:{dsh:'0.2.2-rc.5'}}));
 fs.writeFileSync(path.join(scripted,'index.cjs'),'module.exports=require('+JSON.stringify(path.join(__dirname,'native-cli-adapter.cjs'))+');\n');
 const seed=new Context();try{await seedNativeSession(seed,persistence,path.join(home,'sessions'),id,cwd,SESSION_FORMAT_VERSION);}finally{await seed.fiber.dispose();}
 if(process.env.DCO_R7_TEST_MODE==='inspect')process.env.DCO_MANUAL_INSPECTION='1';
 process.chdir(home);process.argv=[process.execPath,'dsh','--profile','dco-manual','--session-id',id,'synthetic task'];
 const url=pathToFileURL(base+'dsh/lib/bin.js').href;const {runCli}=await import(url);await runCli();await completion;
 const states=globalThis.__DCO_NATIVE_INERT_TESTS__;assert.ok(states);
 if(process.env.DCO_R7_TEST_MODE==='inspect'){assert.ok(globalThis.__DCO_NATIVE_INSPECTED__);assert.equal(states.reduce((n,x)=>n+x.backend.invocations,0),0);assert.equal(globalThis.__DCO_CLI_SCRIPTED_CALLS__(),0);console.log(JSON.stringify({nativeCli:true,inspectionOnly:true,expertDispatches:0,coordinatorRequests:0,exampleContext:JSON.parse(globalThis.__DCO_NATIVE_INSPECTED__),guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));process.exitCode=0;return;}
 const active=states.filter(x=>x.backend.invocations>0);
 assert.equal(active.length,1);assert.equal(active[0].backend.invocations,1);
 const mode=process.env.DCO_R7_TEST_MODE;assert.equal(globalThis.__DCO_MANUAL_SKILL_SEEN__,true);assert.equal(globalThis.__DCO_CLI_SCRIPTED_CALLS__(),2);
 assert.equal(active[0].components.fixtureAuthority().receipts().length,mode==='normal'?1:0);
 assert.ok(globalThis.__DCO_CLI_TOOL_STATUS__.includes(mode==='normal'?'synthetic evidence only':'unknown'));
 assert.ok(active[0].components.fixtureCounts().recipientChecks>=2);
 console.log(JSON.stringify({nativeCli:true,mode,expertDispatches:1,receipts:mode==='normal'?1:0,coordinatorRequests:2,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
})().then(()=>clearTimeout(watchdog),e=>{clearTimeout(watchdog);console.error(e.stack);process.exit(1);});
