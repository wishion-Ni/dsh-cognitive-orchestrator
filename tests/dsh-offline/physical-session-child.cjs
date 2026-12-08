'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const {digestDshArchive,digestStableFile}=require('../../src/consult/file-integrity.ts');
const root=fs.realpathSync(process.env.DCO_INERT_ROOT),exe=fs.realpathSync(process.execPath),expected=process.env.DCO_INERT_ASAR_SHA,previousNoAsar=process.noAsar;
const verifyArchive=value=>{if(digestDshArchive(exe)!==value)throw Error('synthetic identity denied');};
verifyArchive(expected);assert.throws(()=>verifyArchive('0'.repeat(64)));
assert.throws(()=>digestDshArchive(path.join(root,'missing.exe')));
assert.equal(process.noAsar,previousNoAsar);
const native=path.join(path.dirname(exe),'resources','app.asar','dsh','node_modules','@deepseek-ai');
assert.ok(require(path.join(native,'cordis','lib','index.js')).Context);
const setupModule=require.resolve('../../src/dsh/setup-authority.ts');
require.cache[setupModule]={id:setupModule,filename:setupModule,loaded:true,exports:{
 loadSetupAuthority:()=>{
  verifyArchive(process.env.DCO_INERT_BAD_AUTH==='1'?'0'.repeat(64):expected);
  return {record:{sessionId:'session-physical-inert',dshExecutable:exe,dshExecutableDigest:digestStableFile(exe)},home:root,cwd:root};
 }
}};
if(process.env.DCO_INERT_ENTRY==='manual'){
 const {createHash}=require('node:crypto'),manualModule=require.resolve('../../src/consult/manual-host.ts');
 require.cache[manualModule]={id:manualModule,filename:manualModule,loaded:true,exports:{loadFixedManualHost:()=>{
  verifyArchive(process.env.DCO_INERT_BAD_AUTH==='1'?'0'.repeat(64):expected);
  return {root,cwd:root,record:{dshExecutable:exe,dshExecutableDigest:digestStableFile(exe),sessionDigest:createHash('sha256').update('session-final-inert').digest('hex')}};
 }}};
 const privateModule=require.resolve('../../src/consult/windows-private-root.ts');
 require.cache[privateModule]={id:privateModule,filename:privateModule,loaded:true,exports:{verifyWindowsPrivateRoot:()=>{}}};
 require('../../src/dsh/session-seed-entry.cjs');
}else require('../../src/dsh/setup-session-entry.cjs');
