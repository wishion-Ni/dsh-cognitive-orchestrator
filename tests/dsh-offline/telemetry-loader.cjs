'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const boot=require(process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js');
const profile=boot.resolveProfileDir('dco-telemetry-loader',process.env.DSH_HOME);
fs.mkdirSync(path.join(profile,'node_modules','@dco'),{recursive:true});
fs.writeFileSync(path.join(profile,'cordis.patch.yml'),'[]\n');
const links={};
for(const name of ['dco-daily','dco-coop','dco-telemetry']){
  const target=path.join(process.cwd(),'bundle',name);
  const link=path.join(profile,'node_modules','@dco',name==='dco-daily'?'dsh-daily':name==='dco-coop'?'dsh-coop':'dsh-telemetry');
  try{fs.symlinkSync(target,link,'junction');}catch(error){if(error.code!=='EEXIST')throw error;}
  links[name]=fs.realpathSync(link);
}
fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify({name:'dco-telemetry-loader',private:true,
  dependencies:{'@dco/dsh-daily':'link:'+path.join(process.cwd(),'bundle','dco-daily'),
    '@dco/dsh-coop':'link:'+path.join(process.cwd(),'bundle','dco-coop'),
    '@dco/dsh-telemetry':'link:'+path.join(process.cwd(),'bundle','dco-telemetry')},
  dsh:{profile:{bundles:['@dco/dsh-daily','@dco/dsh-coop','@dco/dsh-telemetry']}}}));
const loaded=boot.loadProfileDirectory('dco-telemetry-loader',profile,path.join(process.env.DCO_ASAR_ROOT,'package.json'));
assert.equal(loaded.skippedBundles.length,0);
assert.deepEqual(loaded.layers.map(layer=>layer.packageName),['@dco/dsh-daily','@dco/dsh-coop','@dco/dsh-telemetry']);
console.log(JSON.stringify({layers:loaded.layers.map(layer=>({name:layer.packageName,dir:layer.packageDir})),links,
  skipped:loaded.skippedBundles.length}));
