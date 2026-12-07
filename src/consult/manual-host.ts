import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {existsSync,lstatSync,readFileSync,realpathSync} from 'node:fs';
import {isAbsolute,join,parse,dirname} from 'node:path';
import {resolveWindowsHostFolders,verifyWindowsPrivateRoot} from './windows-private-root.ts';
import {verifyConfigurationEvidence} from './config-evidence.ts';
import {validateOperatorBundle} from './operator-evidence.ts';
import {digestStableFile} from './file-integrity.ts';
import {implementationDigest} from './code-integrity.ts';
import {ManualAttemptRecord} from './manual-record.ts';
import {manualArgv} from './manual-manifest.ts';
import {REAL_MANUAL_ENABLED} from '../providers/manual-process.ts';

const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const digest=(v:any)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const pinnedVersion='2.1.334';
const pinnedExecutable='2d475c75332dfeb351a5b3596afdef2d9c9a221364b8c975c52bf350a3f62886';
const powershell='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const script=String.raw`
 $ErrorActionPreference='Stop'
 Import-Module Microsoft.PowerShell.Security
 $p=[Console]::In.ReadToEnd()
 $s=Get-AuthenticodeSignature -LiteralPath $p
 if($s.Status -ne 'Valid' -or $null -eq $s.SignerCertificate -or $s.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false) -ne 'Anthropic, PBC'){exit 1}
 if((Get-Item -LiteralPath $p).VersionInfo.FileVersion -notlike '2.1.334*'){exit 2}
 Write-Output 'DCO_OFFICIAL_IDENTITY_OK'
`;
function verifyExecutable(path:string){
 if(process.platform!=='win32'||!isAbsolute(path))throw Error('official identity denied');
 const before=lstatSync(path);
 if(before.isSymbolicLink()||!before.isFile()||realpathSync(path).toLowerCase()!==path.toLowerCase()||sha(readFileSync(path))!==pinnedExecutable)throw Error('official identity denied');
 const sig=spawnSync(powershell,['-NoProfile','-NonInteractive','-Command',script],{input:path,encoding:'utf8',
  windowsHide:true,shell:false,timeout:10000,maxBuffer:4096,env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'}});
 const after=lstatSync(path);
 if(sig.error||sig.status!==0||sig.stdout.trim()!=='DCO_OFFICIAL_IDENTITY_OK'||before.size!==after.size||
  before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs||sha(readFileSync(path))!==pinnedExecutable)throw Error('official identity denied');
}
function keys(v:any,n:string[]){return v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...n].sort().join(',');}

// Caller MUST enforce the real interlock before invoking this function.
// Values are trusted-host attestations, not external organization authentication.
export function loadFixedManualHost(mode:'manual'|'observation'='manual'){
 if(!REAL_MANUAL_ENABLED||process.platform!=='win32'||!['manual','observation'].includes(mode))throw Error('manual host denied');
 const folders=resolveWindowsHostFolders(),root=join(folders.localAppData,'DCO','consult-private'),boundary=parse(root).root;
 verifyWindowsPrivateRoot(root,boundary,['manual-approval.json','manual-configuration.json','manual-evidence.json','manual-execution.sqlite']);
 if(existsSync(join(root,'manual.disabled')))throw Error('manual host disabled');
 const cwd=join(root,'work'),temp=join(root,'temp');
 verifyWindowsPrivateRoot(cwd,root,[]);verifyWindowsPrivateRoot(temp,root,[]);
 const file=join(root,'manual-approval.json'),before=lstatSync(file);
 if(before.size<1||before.size>32768||before.isSymbolicLink())throw Error('manual host denied');
 const raw=readFileSync(file,'utf8'),after=lstatSync(file);
 if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs)throw Error('manual host denied');
 const a=JSON.parse(raw);
 if(JSON.stringify(a)!==raw||!keys(a,['version','mode','resourceDigest','grantDigest','grantId','taskId','inputDigest','sessionDigest','dshConfigDigest','coordinatorProvider','coordinatorModel','executable','executableDigest','executableVersion','model',
  'configurationDigest','coverageDigest','argvDigest','allocationDigest','implementationDigest','dshExecutable','dshExecutableDigest','dshExecutableVersion','dshAsarDigest','dshProfileDigest','issuedAt','expiresAt','policyAdopted','resourceAuthorized','creditsDisabled','nativeRoute','configurationReviewed','noTools','retentionApproved',
  'noMaterialConflict','residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized','responseCompatibilityVerified','responseEvidenceDigest']))throw Error('manual host denied');
 const flags=['policyAdopted','resourceAuthorized','creditsDisabled','nativeRoute','configurationReviewed','noTools','retentionApproved',
  'noMaterialConflict','residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized'];
 if(a.version!==1||a.mode!==mode||(mode==='manual'?(a.responseCompatibilityVerified!==true||!digest(a.responseEvidenceDigest)):(a.responseCompatibilityVerified!==false||a.responseEvidenceDigest!==null))||flags.some(k=>a[k]!==true)||!digest(a.resourceDigest)||!digest(a.grantDigest)||!digest(a.inputDigest)||
  (mode==='manual'&&(!isAbsolute(a.dshExecutable)||!digest(a.dshExecutableDigest)||a.dshExecutableVersion!=='0.2.2-rc.5'||!digest(a.dshAsarDigest)||!digest(a.dshProfileDigest)))||
  (mode==='observation'&&[a.dshExecutable,a.dshExecutableDigest,a.dshExecutableVersion,a.dshAsarDigest,a.dshProfileDigest].some((v:any)=>v!==null))||!digest(a.allocationDigest)||!digest(a.implementationDigest)||a.implementationDigest!==implementationDigest()||!digest(a.configurationDigest)||!digest(a.coverageDigest)||!digest(a.argvDigest)||!digest(a.sessionDigest)||!digest(a.dshConfigDigest)||
  !['grantId','taskId','coordinatorProvider','coordinatorModel'].every(k=>typeof a[k]==='string'&&a[k].length>0&&a[k].length<=256)||
  a.executableDigest!==pinnedExecutable||a.executableVersion!==pinnedVersion||typeof a.model!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(a.model)||
  !Number.isSafeInteger(a.issuedAt)||!Number.isSafeInteger(a.expiresAt)||a.issuedAt>Date.now()||Date.now()>=a.expiresAt||
  a.expiresAt-a.issuedAt>3600000)throw Error('manual host denied');
 if(mode==='manual'&&(digestStableFile(a.dshExecutable)!==a.dshExecutableDigest||
  digestStableFile(join(dirname(a.dshExecutable),'resources','app.asar'))!==a.dshAsarDigest))throw Error('DSH identity denied');
 const argv=manualArgv(a.model);
 if(sha(JSON.stringify(argv))!==a.argvDigest)throw Error('manual host denied');
 const configFile=join(root,'manual-configuration.json'),configBefore=lstatSync(configFile);
 if(configBefore.isSymbolicLink()||configBefore.size<1||configBefore.size>131072)throw Error('manual host denied');
 const configRaw=readFileSync(configFile,'utf8'),configAfter=lstatSync(configFile),configuration=JSON.parse(configRaw);
 if(configBefore.size!==configAfter.size||configBefore.mtimeMs!==configAfter.mtimeMs||configBefore.ctimeMs!==configAfter.ctimeMs||
  JSON.stringify(configuration)!==configRaw)throw Error('manual host denied');
 const evidenceFile=join(root,'manual-evidence.json'),evBefore=lstatSync(evidenceFile);
 if(evBefore.isSymbolicLink()||evBefore.size<1||evBefore.size>262144)throw Error('manual host denied');
 const evRaw=readFileSync(evidenceFile,'utf8'),evAfter=lstatSync(evidenceFile),bundle=JSON.parse(evRaw);
 if(evBefore.size!==evAfter.size||evBefore.mtimeMs!==evAfter.mtimeMs||evBefore.ctimeMs!==evAfter.ctimeMs||JSON.stringify(bundle)!==evRaw||
  JSON.stringify(bundle.approval)!==raw||JSON.stringify(bundle.configuration)!==configRaw)throw Error('manual host denied');
 validateOperatorBundle(bundle);
 if(mode==='manual'){const db=new ManualAttemptRecord(root,'open');try{if(!db.hasObservedFraming(a.resourceDigest,a.executableDigest,a.responseEvidenceDigest))throw Error('response evidence unavailable');}finally{db.close();}}
 verifyConfigurationEvidence(configuration,[folders.profile,folders.appData,folders.localAppData,folders.programData,root],a.configurationDigest,
  {model:a.model,argvDigest:a.argvDigest,coverageDigest:a.coverageDigest,managedRoot:join(folders.programFiles,'ClaudeCode'),
   programFilesRoot:folders.programFiles,now:Date.now(),approvalIssuedAt:a.issuedAt,requireExternalSources:true});
 if(configuration.externalSources.some((v:any)=>!Number.isSafeInteger(v.observedAt+3600000)||a.expiresAt>v.observedAt+3600000))throw Error('manual host denied');
 verifyExecutable(a.executable);
 return Object.freeze({record:Object.freeze(a),recordDigest:sha(raw),configurationDigest:sha(configRaw),root,cwd,temp,folders,argv,
  env:Object.freeze({SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',
   USERPROFILE:folders.profile,APPDATA:folders.appData,LOCALAPPDATA:folders.localAppData,TEMP:temp,TMP:temp})});
}
