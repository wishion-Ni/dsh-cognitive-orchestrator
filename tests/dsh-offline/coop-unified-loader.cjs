'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const boot=require(base+'dsh-app-boot/lib/index.js');
const profile=boot.resolveProfileDir('dco-unified-loader',process.env.DSH_HOME);
fs.mkdirSync(path.join(profile,'node_modules','@dco'),{recursive:true});
fs.writeFileSync(path.join(profile,'cordis.patch.yml'),'[]\n');
for(const name of ['dco-daily','dco-coop']){
  const target=path.join(profile,'node_modules','@dco',name==='dco-daily'?'dsh-daily':'dsh-coop');
  try{fs.symlinkSync(path.join(process.cwd(),'bundle',name),target,'junction');}catch(error){if(error.code!=='EEXIST')throw error;}
}
fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify({name:'dco-unified-loader',private:true,
  dependencies:{'@dco/dsh-daily':'link:'+path.join(process.cwd(),'bundle','dco-daily'),
    '@dco/dsh-coop':'link:'+path.join(process.cwd(),'bundle','dco-coop')},
  dsh:{profile:{bundles:['@dco/dsh-daily','@dco/dsh-coop']}}}));
const loaded=boot.loadProfileDirectory('dco-unified-loader',profile,path.join(process.env.DCO_ASAR_ROOT,'package.json'));
assert.equal(loaded.skippedBundles.length,0);
assert.deepEqual(loaded.layers.map(layer=>layer.packageName),['@dco/dsh-daily','@dco/dsh-coop']);
assert.match(JSON.stringify(loaded.layers.flatMap(layer=>layer.patches)),/"config":\{\}/);
console.log(JSON.stringify({unifiedLoader:true,layers:loaded.layers.map(layer=>layer.packageName),skipped:0}));
