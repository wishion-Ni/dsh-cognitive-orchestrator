'use strict';
const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const fs=require('node:fs'),p=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/dsh-llm-retry/src/index.ts';
const a=fs.readFileSync(p,'utf8').split('\n');for(let i=0;i<a.length;i++)if(/ctx\.on\(|ctx\.before\(|ctx\.waterfall\(|llm\/stream/.test(a[i]))console.log(JSON.stringify({line:i+1,text:a[i].trim()}));
