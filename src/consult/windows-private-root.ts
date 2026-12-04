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
foreach($p in $ancestor){
  $a=[System.IO.Directory]::GetAccessControl($p)
  foreach($rule in $a.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])){
    if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $trusted){
      $rights=[int64]$rule.FileSystemRights
      if(($rights -band 65536) -ne 0 -or ($rights -band 64) -ne 0 -or ($rights -band 262144) -ne 0 -or ($rights -band 524288) -ne 0){exit 13}
    }
  }
}
$volume=[System.IO.DriveInfo]::new([System.IO.Path]::GetPathRoot($r.root))
if($volume.DriveType -ne 'Fixed' -or $volume.DriveFormat -ne 'NTFS'){exit 14}
Write-Output 'DCO_PRIVATE_ROOT_OK'
`;
function checkWindowsPrivateRoot(root:string,boundary:string,requiredFiles:readonly string[]){
  if(process.platform!=='win32'||typeof root!=='string'||typeof boundary!=='string'||!isAbsolute(root)||!isAbsolute(boundary)||
    !Array.isArray(requiredFiles)||requiredFiles.some(x=>typeof x!=='string'||!['approval.json','consult.initialized','consult.sqlite','writer.sqlite'].includes(x)))throw Error('private root denied');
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
  if(result.error||result.status!==0||result.stdout.trim()!=='DCO_PRIVATE_ROOT_OK')throw Error('private root denied (ACL check '+(result.status??'unavailable')+')');
  return Object.freeze({root:actualRoot});
}
export function verifyWindowsPrivateRoot(root:string,boundary:string,requiredFiles:readonly string[]){
  try{return checkWindowsPrivateRoot(root,boundary,requiredFiles);}catch(e){
    if(e instanceof Error&&/^private root denied \(ACL check (?:\d+|unavailable)\)$/.test(e.message))throw e;
    throw Error('private root denied');
  }
}

// The production-oriented location is selected from the Windows known-folder
// API, not from a task argument or environment variable. It is never created
// or silently reset here: trusted host provisioning must already have taken
// place. A non-sync and lifecycle decision remains separately necessary.
function getWindowsHostRoot(){
  if(process.platform!=='win32')throw Error('private root denied');
  const command="[Console]::Write([Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData))";
  const result=spawnSync(windowsPowerShell,['-NoProfile','-NonInteractive','-Command',command],{
    encoding:'utf8',windowsHide:true,shell:false,env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'},timeout:5000,maxBuffer:4096});
  if(result.error||result.status!==0||!isAbsolute(result.stdout.trim()))throw Error('private root denied');
  const root=join(result.stdout.trim(),'DCO','consult-private');
  return verifyWindowsPrivateRoot(root,parse(root).root,['approval.json','consult.initialized','consult.sqlite','writer.sqlite']);
}
export function resolveWindowsHostRoot(){
  try{return getWindowsHostRoot();}catch{throw Error('private root denied');}
}
