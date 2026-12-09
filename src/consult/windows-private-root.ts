import {spawnSync} from 'node:child_process';
import {isAbsolute,relative,resolve,sep,dirname,join,parse} from 'node:path';
import {existsSync,lstatSync,realpathSync} from 'node:fs';

// This checks directory properties only; it is not an authorization issuer.
// Its caller must select the stable root and boundary inside the trusted host,
// never from an ordinary request or an environment override.
const windowsPowerShell='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const script=String.raw`
$ErrorActionPreference='Stop'
$r=ConvertFrom-Json ([Console]::In.ReadToEnd())
$user=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$trusted=@($user,'S-1-5-18','S-1-5-32-544')
$private=@($r.privatePaths)
foreach($p in $private){
  if([System.IO.Directory]::Exists($p)){$a=[System.IO.Directory]::GetAccessControl($p)}else{$a=[System.IO.File]::GetAccessControl($p)}
  $sid=$a.GetOwner([System.Security.Principal.SecurityIdentifier]).Value
  if($sid -ne $user){exit 10}
  if($p -eq $r.root -and -not $a.AreAccessRulesProtected){exit 11}
  foreach($rule in $a.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])){
    if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $trusted){exit 12}
  }
}
$ancestor=@($r.ancestors)
$depth=0
foreach($p in $ancestor){
  $a=[System.IO.Directory]::GetAccessControl($p)
  foreach($rule in $a.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])){
    if(($rule.PropagationFlags -band [System.Security.AccessControl.PropagationFlags]::InheritOnly) -ne 0){continue}
    if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $trusted){
      $rights=[int64]$rule.FileSystemRights
      if(($rights -band 65536) -ne 0 -or ($rights -band 64) -ne 0 -or ($rights -band 262144) -ne 0 -or ($rights -band 524288) -ne 0){
        [Console]::WriteLine('DCO_ACL_ANCESTOR_'+$depth+'_RIGHTS_'+$rights);exit 13
      }
    }
  }
  $depth++
}
$volume=[System.IO.DriveInfo]::new([System.IO.Path]::GetPathRoot($r.root))
if($volume.DriveType -ne 'Fixed' -or $volume.DriveFormat -ne 'NTFS'){exit 14}
Write-Output 'DCO_PRIVATE_ROOT_OK'
`;
function checkWindowsPrivateRoot(root:string,boundary:string,requiredFiles:readonly string[],bootstrapFiles=false){
  if(process.platform!=='win32'||typeof root!=='string'||typeof boundary!=='string'||!isAbsolute(root)||!isAbsolute(boundary)||
    !Array.isArray(requiredFiles)||requiredFiles.some(x=>typeof x!=='string'||!(['approval.json','configuration.json','consult.initialized','consult.sqlite','writer.sqlite','manual-approval.json','manual-configuration.json','manual-evidence.json','manual-execution.sqlite','dsh-setup.json','package.json','cordis.patch.yml','index.cjs','policy.json','daily.enabled','daily.disabled','expert-authority.json','expert-revoked'].includes(x)||
      bootstrapFiles&&(['bootstrap-approval.json','bootstrap-configuration.json','bootstrap-association.json'].includes(x)||/^[^\\/:*?"<>|\x00-\x1f]{1,128}\.md$/i.test(x)))))throw Error('private root denied');
  const actualRoot=resolve(root),actualBoundary=resolve(boundary),inside=relative(actualBoundary,actualRoot);
  if(!inside||inside==='..'||inside.startsWith('..'+sep)||isAbsolute(inside))throw Error('private root denied');
  const ancestors:string[]=[];let current=actualRoot;
  while(true){
    if(!existsSync(current)||lstatSync(current).isSymbolicLink()||!lstatSync(current).isDirectory()||realpathSync(current).toLowerCase()!==current.toLowerCase())throw Error('private root denied');
    if(current!==actualRoot)ancestors.push(current);
    if(current.toLowerCase()===actualBoundary.toLowerCase())break;
    const parent=dirname(current);if(parent===current)throw Error('private root denied');current=parent;
  }
  const privatePaths=[actualRoot];
  for(const name of requiredFiles){const path=join(actualRoot,name);
    if(!existsSync(path)||lstatSync(path).isSymbolicLink()||!lstatSync(path).isFile()||realpathSync(path).toLowerCase()!==path.toLowerCase())throw Error('private root denied');
    privatePaths.push(path);
  }
  const result=spawnSync(windowsPowerShell,['-NoProfile','-NonInteractive','-Command',script],{
    input:JSON.stringify({root:actualRoot,privatePaths,ancestors}),encoding:'utf8',windowsHide:true,shell:false,
    env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'},timeout:5000,maxBuffer:4096});
  if(result.error||result.status!==0||result.stdout.trim()!=='DCO_PRIVATE_ROOT_OK'){
    const diagnostic=/^DCO_ACL_ANCESTOR_(\d+)_RIGHTS_(\d+)$/.exec(result.stdout.trim());
    throw Error('private root denied (ACL check '+(result.status??'unavailable')+(diagnostic?', ancestor '+diagnostic[1]+', rights '+diagnostic[2]:'')+')');
  }
  return Object.freeze({root:actualRoot});
}
// Bounded host-owned bootstrap records and historical Markdown references;
// callers must derive names from the fixed private host record, not a request.
export function verifyWindowsBootstrapRoot(root:string,boundary:string,requiredFiles:readonly string[]){
  try{return checkWindowsPrivateRoot(root,boundary,requiredFiles,true);}catch{throw Error('private root denied');}
}
export function verifyWindowsPrivateRoot(root:string,boundary:string,requiredFiles:readonly string[]){
  try{return checkWindowsPrivateRoot(root,boundary,requiredFiles);}catch(e){
    if(e instanceof Error&&/^private root denied \(ACL check (?:\d+|unavailable)(?:, ancestor \d+, rights \d+)?\)$/.test(e.message))throw e;
    throw Error('private root denied');
  }
}

const dailyStorageFiles=new Set(['policy.json','daily.enabled','daily.disabled','expert-authority.json','expert-revoked']);
// Daily has its own narrow file whitelist. It reuses the same canonical path,
// ownership, ACL and file-integrity checks; it cannot request Manual or setup
// records, and it cannot select an arbitrary storage root.
export function verifyDailyPrivateRoot(root:string,boundary:string,requiredFiles:readonly string[]){
  if(!Array.isArray(requiredFiles)||requiredFiles.some(x=>!dailyStorageFiles.has(x)))throw Error('daily private root denied');
  try{return checkWindowsPrivateRoot(root,boundary,requiredFiles);}catch(e){
    if(e instanceof Error&&/^private root denied \(ACL check (?:\d+|unavailable)(?:, ancestor \d+, rights \d+)?\)$/.test(e.message))throw e;
    throw Error('daily private root denied');
  }
}

// The production-oriented location is selected from the Windows known-folder
// API, not from a task argument or environment variable. It is never created
// or silently reset here: trusted host provisioning must already have taken
// place. A non-sync and lifecycle decision remains separately necessary.
function getWindowsHostFolders(){
  if(process.platform!=='win32')throw Error('private root denied');
  const command=String.raw`
$ErrorActionPreference='Stop'
$profile=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
$key=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders')
if(!$key -or ![IO.Path]::IsPathRooted($profile)){exit 1}
[Console]::WriteLine($profile)
foreach($name in @('AppData','Local AppData')){
  $value=$key.GetValue($name,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  if($value -isnot [string]){exit 1}
  $value=[regex]::Replace($value,'%USERPROFILE%', [System.Text.RegularExpressions.MatchEvaluator]{param($match)$profile},[System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
  if($value.Contains('%') -or ![IO.Path]::IsPathRooted($value)){exit 1}
  [Console]::WriteLine($value)
}
[Console]::WriteLine([Environment]::GetFolderPath([Environment+SpecialFolder]::CommonApplicationData))
[Console]::WriteLine([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles))
`;
  const result=spawnSync(windowsPowerShell,['-NoProfile','-NonInteractive','-Command',command],{
    encoding:'utf8',windowsHide:true,shell:false,env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'},timeout:5000,maxBuffer:4096});
  const values=result.stdout.trim().split(/\r?\n/);
  if(result.error||result.status!==0||values.length!==5||values.some(x=>!isAbsolute(x)||/[\x00-\x1f]/.test(x)))throw Error('private root denied');
  return Object.freeze({profile:values[0],appData:values[1],localAppData:values[2],programData:values[3],programFiles:values[4]});
}
export function resolveWindowsHostFolders(){
  try{return getWindowsHostFolders();}catch{throw Error('private root denied');}
}
function getWindowsHostRoot(mode:'inspect'|'create'|'resume'){
  const folders=resolveWindowsHostFolders(),root=join(folders.localAppData,'DCO','consult-private');
  const base=['approval.json','configuration.json'],state=['consult.initialized','consult.sqlite','writer.sqlite'];
  if(mode==='create'&&state.some(x=>existsSync(join(root,x))))throw Error('private root denied');
  return verifyWindowsPrivateRoot(root,parse(root).root,mode==='resume'?[...base,...state]:base);
}
export function resolveWindowsHostRoot(mode:'inspect'|'create'|'resume'='resume'){
  try{if(!['inspect','create','resume'].includes(mode))throw Error('invalid');return getWindowsHostRoot(mode);}catch{throw Error('private root denied');}
}
