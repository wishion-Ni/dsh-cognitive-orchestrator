'use strict';const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const fs=require('node:fs'),path=require('node:path'),base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai';
for(const [name,pattern] of [
 ['dsh-tool-skill/src/index.ts',/name|parameters|execute|skill|read|path/i],
 ['dsh-tool-working-directory/src/index.ts',/parameters|execute|cwd|cd|directory|write/i],
 ['dsh-skill-filesystem/src/index.ts',/includeDefault|customSkill|watch|roots|cwd|read|resolve/i],
 ['dsh-agent-loop/src/agent.ts',/stream\(|buildRequest|signal.throwIfAborted/i],
 ['dsh-llm/src/index.ts',/class LlmAdapter|stream\(|registerAdapter|prepare/i],
]){
 let p=path.join(base,name);if(!fs.existsSync(p)){console.log(JSON.stringify({name,missing:true}));continue;}
 let a=fs.readFileSync(p,'utf8').split('\n');for(let i=0;i<a.length;i++)if(pattern.test(a[i]))console.log(JSON.stringify({name,line:i+1,text:a[i].trim()}));
}
