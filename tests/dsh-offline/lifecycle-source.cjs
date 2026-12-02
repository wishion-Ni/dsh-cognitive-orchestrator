'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
if(!globalThis.__DCO_OFFLINE_GUARD__)throw Error('guard required');
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
for(const [name,start,end] of [['dsh-tools/src/pipeline.ts',260,430],['dsh-tools/src/batch.ts',125,155],['dsh-agent-loop/src/agent.ts',185,205]]){
 const bytes=fs.readFileSync(base+name),lines=bytes.toString('utf8').split('\n');
 console.log(JSON.stringify({name,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}));
 for(let i=start;i<=Math.min(end,lines.length);i++)console.log(i+': '+lines[i-1]);
}
