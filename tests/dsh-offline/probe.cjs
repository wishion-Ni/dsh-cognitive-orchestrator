
'use strict';
const assert=require('node:assert/strict');
const net=require('node:net');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>net.connect(1,'127.0.0.1'),/offline guard/);
const root=process.env.DCO_ASAR_ROOT;
assert.equal(typeof root,'string');
const cordis=require(root+'/node_modules/@deepseek-ai/cordis/lib/index.js');
const subagents=require(root+'/node_modules/@deepseek-ai/dsh-subagent/lib/index.js');
console.log(JSON.stringify({guard:'installed',guardSelfTest:'pass',blocked:globalThis.__DCO_OFFLINE_GUARD__.blocked,node:process.versions.node,cordisContext:typeof cordis.Context,subagentRuntime:typeof subagents.SubagentRuntime}));
