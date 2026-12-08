
'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const {LlmRuntime}=require(base+'dsh-llm/lib/index.js');
const {DeepSeekAdapter}=require(base+'dsh-llm-deepseek/lib/index.js');
const {installInspectionFence}=require('../../src/dsh/setup-inference-guard.cjs');
const guard=installInspectionFence(LlmRuntime,DeepSeekAdapter);assert.equal(guard.verify(),true);
for(const [proto,name] of [[LlmRuntime.prototype,'prepareCall'],[LlmRuntime.prototype,'stream'],[LlmRuntime.prototype,'streamWithRegistration'],[LlmRuntime.prototype,'adapterStream'],[DeepSeekAdapter.prototype,'prepareCall'],[DeepSeekAdapter.prototype,'stream'],[DeepSeekAdapter.prototype,'generate'],[DeepSeekAdapter.prototype,'request']])
 assert.throws(()=>proto[name].call({}),/inference denied/);
console.log(JSON.stringify({installedDshInferenceBoundariesFenced:true,version:'0.2.2-rc.5',offlineGuard:true}));
