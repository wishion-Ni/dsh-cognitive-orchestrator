'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const fs=require('node:fs'),path=require('node:path');
const root=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai';
const packages=fs.readdirSync(root).filter(n=>/^dsh-|^cordis/.test(n)).sort();
console.log(JSON.stringify({packages}));
for(const name of packages){
  const src=path.join(root,name,'src');
  if(!fs.existsSync(src))continue;
  const visit=dir=>{
    for(const e of fs.readdirSync(dir,{withFileTypes:true})){
      const f=path.join(dir,e.name);
      if(e.isDirectory())visit(f);
      else if(e.isFile()&&/\.(ts|js)$/.test(e.name)){
        const lines=fs.readFileSync(f,'utf8').split('\n');
        for(let i=0;i<lines.length;i++){
          const s=lines[i];
          if(/(?:sessions|sessionStore|sessionStoreService)\.(?:fork|restore)\s*\(|(?:forkSession|restoreSession)\s*\(|(?:session[./:-](?:fork|restore)|(?:fork|restore)[./:-]session)/i.test(s))
            console.log(JSON.stringify({source:path.relative(root,f).replaceAll('\\','/'),line:i+1,text:s.trim()}));
        }
      }
    }
  };
  visit(src);
}
