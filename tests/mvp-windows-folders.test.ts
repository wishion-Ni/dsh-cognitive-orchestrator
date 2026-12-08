import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolveWindowsHostFolders} from '../src/consult/windows-private-root.ts';

test('Windows host folders are stable under an isolated DSH environment', {skip:process.platform!=='win32'}, () => {
 const expected=resolveWindowsHostFolders();
 const moduleUrl=new URL('../src/consult/windows-private-root.ts',import.meta.url).href;
 const code=`import {resolveWindowsHostFolders} from ${JSON.stringify(moduleUrl)}; console.log(JSON.stringify(resolveWindowsHostFolders()));`;
 const fake='C:\\DCO-INERT-OVERRIDE';
 const env={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',
  HOME:fake,USERPROFILE:fake,APPDATA:fake,LOCALAPPDATA:fake,TEMP:fake,TMP:fake,DSH_HOME:fake,ELECTRON_RUN_AS_NODE:'1'};
 const child=spawnSync(process.execPath,['--no-warnings','--input-type=module','-e',code],
  {encoding:'utf8',shell:false,windowsHide:true,timeout:15000,maxBuffer:4096,env});
 assert.equal(child.status,0,'isolated lookup failed');
 const actual=JSON.parse(child.stdout);
 for(const name of Object.keys(expected))assert.equal(actual[name].toLowerCase()===expected[name].toLowerCase(),true,`host ${name} changed`);
});
