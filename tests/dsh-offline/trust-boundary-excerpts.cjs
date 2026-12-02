'use strict';
const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const fs=require('node:fs'),path=require('node:path');
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai';
const specs=[
 ['dsh-api-session-controller/src/commands.ts',/fork|restore|session\/|\.create\(/i],
 ['dsh-api-session-controller/src/index.ts',/command|fork|restore|inject|apply|rpc/i],
 ['dsh-subagent-fork-in-process/src/index.ts',/fork|session|inject|register/i],
 ['dsh-tool-cordis/src/index.ts',/loader|config|tool|inject|register/i],
 ['dsh-session-persistence/src/index.ts',/restore|session|inject|register/i],
 ['dsh-sdk-jsonrpc-server/src/index.ts',/session|fork|restore|rpc|inject/i],
];
for(const [name,pattern] of specs){
 const file=path.join(base,name);if(!fs.existsSync(file)){console.log(JSON.stringify({source:name,missing:true}));continue}
 const lines=fs.readFileSync(file,'utf8').split('\n');
 for(let i=0;i<lines.length;i++)if(pattern.test(lines[i]))console.log(JSON.stringify({source:name,line:i+1,text:lines[i].trim()}));
}
