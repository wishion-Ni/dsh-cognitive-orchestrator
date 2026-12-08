import {existsSync,lstatSync,realpathSync,mkdirSync,openSync,writeFileSync,fsyncSync,closeSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {verifyWindowsPrivateRoot} from '../consult/windows-private-root.ts';

// Caller first verifies the already existing host-owned root. This function
// creates only a new named profile below it and never replaces existing state.
export function prepareProfileStorage(root:string,a:{manifest:string;patch:string;pluginManifest:string;pluginCode:string}){
 if(process.platform!=='win32'||!isAbsolute(root)||resolve(root)!==root||lstatSync(root).isSymbolicLink()||
  realpathSync(root).toLowerCase()!==root.toLowerCase()||!a||['manifest','patch','pluginManifest','pluginCode'].some(k=>typeof (a as any)[k]!=='string'))throw Error('profile storage denied');
 const home=join(root,'dsh-home');if(existsSync(home))throw Error('existing DSH profile retained');
 mkdirSync(home);mkdirSync(join(home,'sessions'));mkdirSync(join(home,'profiles'));const profile=join(home,'profiles','dco-manual');mkdirSync(profile);
 mkdirSync(join(profile,'node_modules'));mkdirSync(join(profile,'node_modules','@dco'));const plugin=join(profile,'node_modules','@dco','dsh-manual');mkdirSync(plugin);
 const paths=[home,join(home,'sessions'),join(home,'profiles'),profile,join(profile,'node_modules'),join(profile,'node_modules','@dco'),plugin];
 const ps='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
 const script=String.raw`$ErrorActionPreference='Stop'
 $items=ConvertFrom-Json ([Console]::In.ReadToEnd())
 foreach($p in $items){$a=Get-Acl -LiteralPath $p;$a.SetAccessRuleProtection($true,$true);Set-Acl -LiteralPath $p -AclObject $a}
 Write-Output DCO_PROFILE_ACL_OK`;
 const out=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',script],{input:JSON.stringify(paths),encoding:'utf8',shell:false,
  windowsHide:true,timeout:5000,maxBuffer:1024,env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'}});
 if(out.error||out.status!==0||out.stdout.trim()!=='DCO_PROFILE_ACL_OK')throw Error('profile ACL denied');
 const write=(path:string,data:string)=>{const fd=openSync(path,'wx');try{writeFileSync(fd,data,'utf8');fsyncSync(fd);}finally{closeSync(fd);}};
 write(join(profile,'package.json'),a.manifest);write(join(profile,'cordis.patch.yml'),a.patch);
 write(join(plugin,'package.json'),a.pluginManifest);write(join(plugin,'index.cjs'),a.pluginCode);
 verifyWindowsPrivateRoot(profile,root,['package.json','cordis.patch.yml']);
 verifyWindowsPrivateRoot(plugin,root,['package.json','index.cjs']);
}
