'use strict';const assert=require('node:assert/strict');assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const fs=require('node:fs'),path=require('node:path'),base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai';
for(const [name,start,end] of [
 ['dsh-api-session-controller/src/index.ts',120,215],
 ['dsh-api-session-controller/src/index.ts',435,461],
 ['dsh-api-session-controller/src/commands.ts',220,305],
 ['dsh-subagent-fork-in-process/src/index.ts',15,135],
 ['dsh-tool-cordis/src/index.ts',1,130],
 ['dsh-sdk-jsonrpc-server/src/server.ts',1,120],
 ['dsh-session/src/index.ts',1170,1260],
 ['dsh-skill-filesystem/src/index.ts',45,180],
 ['dsh-tool-working-directory/src/index.ts',1,115],
 ['dsh-llm/src/index.ts',215,318],
 ['dsh-working-directory/src/index.ts',1,230],
]){
 let p=path.join(base,name);if(!fs.existsSync(p)){console.log(JSON.stringify({name,missing:true}));continue;}
 let a=fs.readFileSync(p,'utf8').split('\n');
 console.log(JSON.stringify({name,start,text:a.slice(start-1,end).map((s,i)=>(start+i)+': '+s).join('\n')}));
}
