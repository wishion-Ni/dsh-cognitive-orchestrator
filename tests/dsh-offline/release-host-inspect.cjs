'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const fs=require('node:fs');
const file=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/dsh-session/src/index.ts';
const lines=fs.readFileSync(file,'utf8').split('\n');
for(let i=0;i<lines.length;i++) if(/fork\(|_resolveForkSource|type SessionForkSource/.test(lines[i])) {
  console.log(JSON.stringify({line:i+1,excerpt:lines.slice(Math.max(0,i-3),Math.min(lines.length,i+18)).join('\n')}));
}
