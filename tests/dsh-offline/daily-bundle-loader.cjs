'use strict';
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const mod=name=>require(base+name+'/lib/index.js');
const {Context}=mod('cordis');

(async()=>{
  const root=new Context();
  try{
    for(const name of ['dsh-session-projection','dsh-system-prompt','dsh-tools','dsh-session','dsh-llm','dsh-agent',
      'dsh-agent-loop','cordis-plugin-loader','dsh-commands'])await root.plugin(mod(name).default,{});
    const boot=mod('dsh-app-boot');
    const profile=boot.resolveProfileDir('dco-bundle-loader',process.env.DSH_HOME);
    fs.mkdirSync(profile,{recursive:true});fs.writeFileSync(path.join(profile,'cordis.patch.yml'),'[]\n');
    const bundle=path.join(process.cwd(),'bundle','dco-daily'),target=path.join(profile,'node_modules','@dco','dsh-daily');
    fs.mkdirSync(path.dirname(target),{recursive:true});
    try{fs.symlinkSync(bundle,target,'junction');}catch(error){if(error.code!=='EEXIST')throw error;}
    fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify({name:'dco-bundle-loader',private:true,
      dependencies:{'@dco/dsh-daily':'file:'+bundle},dsh:{profile:{bundles:['@dco/dsh-daily']}}}));
    const loaded=boot.loadProfileDirectory('dco-bundle-loader',profile,path.join(process.env.DCO_ASAR_ROOT,'package.json'));
    assert.equal(loaded.skippedBundles.length,0);
    assert.equal(loaded.layers.length,1);
    const dco=loaded.layers[0];
    assert.equal(dco.packageName,'@dco/dsh-daily');
    assert.match(JSON.stringify(dco.patches),/"config":\{\}/);
    const plugin=await import(pathToFileURL(path.join(bundle,'index.js')).href);
    plugin.apply(root,{});
    const agent={id:'session-bundle-loader'};
    const found=root.commands.find(agent,'dco');
    assert.equal(found?.name,'dco');
    assert.equal(root.tools.get('dco'),undefined);
    assert.equal(root.tools.get('dco_consult'),undefined);
    console.log(JSON.stringify({bundleLoader:true,configEmpty:true,skippedBundles:loaded.skippedBundles.length,
      layer:dco.packageName,command:found.name,modelTool:false}));
  }finally{await root.fiber.dispose();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
