
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {validateSetupAuthority,validSetupInspectionExit} from '../src/dsh/setup-authority.ts';
import {manualProfileArtifacts} from '../src/dsh/manual-profile.ts';
import {createInspectionDcoTool,createManagedDcoToolPlugin} from '../src/dsh/managed-tool.ts';
import {validateOperatorBundle} from '../src/consult/operator-evidence.ts';
const require=createRequire(import.meta.url),{installInspectionFence}=require('../src/dsh/setup-inference-guard.cjs');
function authority(){
 const now=Date.now(),art=manualProfileArtifacts({provider:'deepseek-account',model:'deepseek-flash'});
 return {version:1,dshExecutable:'C:\\inert\\dsh.exe',dshExecutableDigest:'a'.repeat(64),dshAsarDigest:'b'.repeat(64),
 implementationDigest:'c'.repeat(64),coordinatorProvider:'deepseek-account',coordinatorModel:'deepseek-flash',profileDigest:art.digest,
 sessionId:'session-inert',issuedAt:now-1,expiresAt:now+30000};
}
test('setup scope is independent of consultation approval and cannot serve as it',()=>{
 const a=authority();assert.equal(validateSetupAuthority(a).artifacts.digest,a.profileDigest);
 assert.throws(()=>validateOperatorBundle(a));assert.throws(()=>validateSetupAuthority({...a,allocationDigest:'a'.repeat(64)}));
 assert.throws(()=>validateSetupAuthority({...a,coordinatorProvider:'other'}));
 assert.throws(()=>validateSetupAuthority({...a,profileDigest:'0'.repeat(64)}));
 assert.throws(()=>validateSetupAuthority({...a,expiresAt:a.issuedAt+3600001}));
 assert.throws(()=>validateSetupAuthority({...a,sessionId:'../outside'}));
});
test('inspection tool shares the exact Manual schema and always refuses dispatch or publication',()=>{
 let registered:any;const provider={startManaged(){throw Error('must not dispatch');}};
 const plugin=createManagedDcoToolPlugin(provider,(x:any)=>x,()=>undefined);
 plugin.apply({tools:{register:(tool:any)=>{registered=tool;}}});
 const inspect=createInspectionDcoTool((x:any)=>x);
 assert.deepEqual({name:inspect.name,description:inspect.description,parameters:inspect.parameters,output:inspect.output.schema},
  {name:registered.name,description:registered.description,parameters:registered.parameters,output:registered.output.schema});
 assert.throws(()=>inspect.execute(),/delegation denied/);assert.throws(()=>inspect.finalizeContent(),/publication denied/);
});
test('inspection fence rejects runtime and direct native adapter requests, preserving catalog access',()=>{
 class Runtime{prepareCall(){return 'sent';}stream(){return 'sent';}streamWithRegistration(){return 'sent';}adapterStream(){return 'sent';}listProviders(){return ['route'];}}
 class Adapter{prepareCall(){return 'sent';}stream(){return 'sent';}generate(){return 'sent';}request(){return 'sent';}listModels(){return ['model'];}}
 const guard=installInspectionFence(Runtime,Adapter),r=new Runtime(),a=new Adapter();assert.equal(guard.verify(),true);assert.equal(guard.verifyRuntime(r),true);assert.equal(guard.verifyRuntime({}),false);
 for(const fn of [()=>r.prepareCall(),()=>r.stream(),()=>r.streamWithRegistration(),()=>r.adapterStream(),()=>a.prepareCall(),()=>a.stream(),()=>a.generate(),()=>a.request()])assert.throws(fn,/inference denied/);
 assert.deepEqual(r.listProviders(),['route']);assert.deepEqual(a.listModels(),['model']);
 assert.throws(()=>Object.defineProperty(Runtime.prototype,'stream',{value:()=>{}}));
});
test('incomplete inference fence fails closed before altering available methods',()=>{
 class Runtime{stream(){return 'original';}} class Adapter{stream(){return 'original';}}
 assert.throws(()=>installInspectionFence(Runtime,Adapter),/fence unavailable/);
 assert.equal(new Runtime().stream(),'original');
});

test('setup profile proceeds without a Manual bundle and rejects changed, missing or pre-existing setup',()=>{
 for(const [scenario,success] of [['allowed',true],['denied',false],['changed',false],['existing',false]] as const){
  const child=spawnSync(process.execPath,['--no-warnings','--experimental-test-module-mocks','tests/fixtures/mvp-setup-operator.cjs',scenario],{encoding:'utf8',shell:false,timeout:5000});
  assert.equal(child.status,0,child.stderr);const r=JSON.parse(child.stdout);assert.equal(r.ok,success,scenario);
  assert.equal(r.created,success?1:0,scenario);assert.equal(r.manualHost,0);assert.equal(r.launches,0);
  if(success)assert.deepEqual(JSON.parse(r.out),{status:'setup_profile_prepared',executionAuthorized:false});
 }
});

test('inspection rejects unexpected process diagnostics or inconsistent status',()=>{
 assert.equal(validSetupInspectionExit(1,'dsh: DCO_PROFILE_INSPECTION_COMPLETE\n'),true);
 assert.equal(validSetupInspectionExit(0,''),true);
 for(const [code,stderr] of [[1,'dsh: DCO_PROFILE_INSPECTION_COMPLETE\nunrelated failure'],[0,'error'],[7,'dsh: DCO_PROFILE_INSPECTION_COMPLETE'],[1,'']])
  assert.equal(validSetupInspectionExit(code,stderr),false);
});

test('operator returns only bounded session failure categories',()=>{
 for(const [scenario,category] of [
  ['session-timeout','timeout'],['session-output','output_limit'],['session-start','child_start_failure'],
  ['session-auth','authorization_or_identity'],['session-partial','session_or_cleanup'],
  ['session-bad-output','unexpected_output'],['session-nonzero','nonzero_exit']
 ] as const){
  const child=spawnSync(process.execPath,['--no-warnings','--experimental-test-module-mocks','tests/fixtures/mvp-setup-operator.cjs',scenario],{encoding:'utf8',shell:false,timeout:5000});
  assert.equal(child.status,0);const r=JSON.parse(child.stdout);
  assert.equal(r.ok,false);assert.equal(r.launches,1);assert.equal(r.manualHost,0);assert.equal(r.out,'');
  assert.equal(r.err.trim(),'DCO_SESSION_FAILURE:'+category);
 }
});
