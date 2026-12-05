'use strict';
const fs=require('node:fs'),path=require('node:path');
if(!globalThis.__DCO_OFFLINE_GUARD__)throw Error('guard required');
const pkg=path.join(process.env.DCO_ASAR_ROOT,'node_modules','@deepseek-ai');
for(const name of ['dsh-subagent','dsh-subagent-claude-code','dsh-agent','dsh-tools','dsh-working-directory']){
 const dir=path.join(pkg,name),packageJson=path.join(dir,'package.json');
 const installed=fs.existsSync(packageJson),data=installed?JSON.parse(fs.readFileSync(packageJson,'utf8')):null;
 console.log(JSON.stringify({name,installed,version:data?.version??null}));
}
console.log(JSON.stringify({networkGuard:true}));
