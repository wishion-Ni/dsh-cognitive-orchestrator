import {createHash} from 'node:crypto';
import {existsSync,lstatSync,readFileSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,join,parse,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {resolveWindowsHostFolders,verifyWindowsPrivateRoot} from '../consult/windows-private-root.ts';
import {implementationDigest} from '../consult/code-integrity.ts';
import {digestStableFile} from '../consult/file-integrity.ts';
import {manualProfileArtifacts} from './manual-profile.ts';

const sha=(x:string)=>createHash('sha256').update(x,'utf8').digest('hex');
const hex=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const expected=['version','dshExecutable','dshExecutableDigest','dshAsarDigest','implementationDigest','coordinatorProvider','coordinatorModel','profileDigest','sessionId','issuedAt','expiresAt'];
export function validateSetupAuthority(value:any,now=Date.now()){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!==[...expected].sort().join(',')||
  value.version!==1||!isAbsolute(value.dshExecutable)||resolve(value.dshExecutable)!==value.dshExecutable||
  !['dshExecutableDigest','dshAsarDigest','implementationDigest','profileDigest'].every(k=>hex(value[k]))||
  value.coordinatorProvider!=='deepseek-account'||typeof value.coordinatorModel!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(value.coordinatorModel)||
  typeof value.sessionId!=='string'||!/^session-[A-Za-z0-9-]{1,100}$/.test(value.sessionId)||
  !Number.isSafeInteger(now)||!Number.isSafeInteger(value.issuedAt)||!Number.isSafeInteger(value.expiresAt)||
  value.issuedAt>now||value.expiresAt<=now||value.expiresAt-value.issuedAt>3600000)throw Error('DSH setup denied');
 const artifacts=manualProfileArtifacts({provider:value.coordinatorProvider,model:value.coordinatorModel});
 if(artifacts.digest!==value.profileDigest)throw Error('DSH setup denied');
 return Object.freeze({artifacts,scopeDigest:sha(JSON.stringify(value))});
}
function verifyDsh(path:string,digest:string,asarDigest:string){
 const st=lstatSync(path);if(!st.isFile()||st.isSymbolicLink()||realpathSync(path).toLowerCase()!==path.toLowerCase()||digestStableFile(path)!==digest)throw Error('DSH setup identity denied');
 const asar=join(dirname(path),'resources','app.asar');if(digestStableFile(asar)!==asarDigest)throw Error('DSH setup identity denied');
 const ps='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
 const cmd="$p=[Console]::In.ReadToEnd();if((Get-Item -LiteralPath $p).VersionInfo.FileVersion -ne '0.2.2-rc.5'){exit 1};Write-Output DCO_DSH_VERSION_OK";
 const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',cmd],{input:path,encoding:'utf8',shell:false,windowsHide:true,timeout:5000,maxBuffer:1024,env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'}});
 if(r.error||r.status!==0||r.stdout.trim()!=='DCO_DSH_VERSION_OK'||digestStableFile(path)!==digest||digestStableFile(asar)!==asarDigest)throw Error('DSH setup identity denied');
}
export function validSetupInspectionExit(code:unknown,stderr:unknown){
 if(typeof stderr!=='string')return false;
 return code===0?stderr.trim()==='':code===1&&stderr.trim()==='dsh: DCO_PROFILE_INSPECTION_COMPLETE';
}
export function loadSetupAuthority(requireProfile=false){
 if(process.platform!=='win32')throw Error('DSH setup denied');
 const folders=resolveWindowsHostFolders(),root=join(folders.localAppData,'DCO','consult-private');
 verifyWindowsPrivateRoot(root,parse(root).root,['dsh-setup.json']);
 const marker=join(root,'manual.disabled'),record=join(root,'dsh-setup.json');
 if(!existsSync(marker)||lstatSync(marker).isSymbolicLink()||!lstatSync(marker).isFile())throw Error('DSH setup denied');
 const st=lstatSync(record);if(st.isSymbolicLink()||!st.isFile()||st.size<1||st.size>16384)throw Error('DSH setup denied');
 const raw=readFileSync(record,'utf8'),a=JSON.parse(raw);if(JSON.stringify(a)!==raw)throw Error('DSH setup denied');
 const {artifacts,scopeDigest}=validateSetupAuthority(a);
 if(a.implementationDigest!==implementationDigest())throw Error('DSH setup denied');
 verifyDsh(a.dshExecutable,a.dshExecutableDigest,a.dshAsarDigest);
 const home=join(root,'dsh-home'),profile=join(home,'profiles','dco-manual'),plugin=join(profile,'node_modules','@dco','dsh-manual'),cwd=join(root,'work'),temp=join(root,'temp');
 verifyWindowsPrivateRoot(cwd,root,[]);verifyWindowsPrivateRoot(temp,root,[]);
 if(existsSync(join(home,'cordis.patch.yml'))||existsSync(join(home,'.env'))||existsSync(join(cwd,'.env')))throw Error('DSH setup denied');
 if(requireProfile){
  verifyWindowsPrivateRoot(profile,root,['package.json','cordis.patch.yml']);verifyWindowsPrivateRoot(plugin,root,['package.json','index.cjs']);
  if(readFileSync(join(profile,'package.json'),'utf8')!==artifacts.manifest||readFileSync(join(profile,'cordis.patch.yml'),'utf8')!==artifacts.patch||
   readFileSync(join(plugin,'package.json'),'utf8')!==artifacts.pluginManifest||readFileSync(join(plugin,'index.cjs'),'utf8')!==artifacts.pluginCode)throw Error('DSH setup denied');
  verifyWindowsPrivateRoot(join(home,'sessions'),root,[]);
 }
 return Object.freeze({record:Object.freeze(a),scopeDigest,root,home,profile,cwd,temp,artifacts});
}
