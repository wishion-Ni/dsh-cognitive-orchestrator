import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync,openSync,readSync,closeSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,resolve} from 'node:path';
import {P0_EXECUTABLE_SHA256,P0_EXECUTABLE_VERSION} from './p0-manifest.ts';

const powershell='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const verifySignature=String.raw`
  $ErrorActionPreference='Stop'
  Import-Module Microsoft.PowerShell.Security
  $p=[Console]::In.ReadToEnd()
  $s=Get-AuthenticodeSignature -LiteralPath $p
  if($s.Status -ne 'Valid' -or $null -eq $s.SignerCertificate -or $s.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false) -ne 'Anthropic, PBC'){exit 1}
  Write-Output 'DCO_SIGNATURE_OK'
`;
function hashFile(path:string){
  const fd=openSync(path,'r'),hash=createHash('sha256'),buffer=Buffer.allocUnsafe(65536);
  try{let n:number;while((n=readSync(fd,buffer,0,buffer.length,null))>0)hash.update(buffer.subarray(0,n));return hash.digest('hex');}
  finally{closeSync(fd);}
}
// Verifies a host-selected path; this function neither chooses a path from an
// ordinary request nor issues execution authority. It never starts the binary.
function checkOfficialExecutable(executable:string){
  if(process.platform!=='win32'||typeof executable!=='string'||!isAbsolute(executable)||
    !/^[A-Za-z]:\\/.test(executable)||!/(?:^|\\)claude\.exe$/i.test(executable))throw Error('official identity denied');
  const path=resolve(executable);if(path.toLowerCase()!==executable.toLowerCase())throw Error('official identity denied');
  let p=path;
  while(true){if(lstatSync(p).isSymbolicLink()||realpathSync(p).toLowerCase()!==p.toLowerCase())throw Error('official identity denied');
    const parent=dirname(p);if(parent===p)break;p=parent;}
  const before=lstatSync(path);if(!before.isFile()||before.size<1||before.size>536870912||hashFile(path)!==P0_EXECUTABLE_SHA256)throw Error('official identity denied');
  const signature=spawnSync(powershell,['-NoProfile','-NonInteractive','-Command',verifySignature],{
    input:path,encoding:'utf8',windowsHide:true,shell:false,timeout:10000,maxBuffer:4096,
    env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PSModulePath:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules'}});
  const after=lstatSync(path);
  if(signature.error||signature.status!==0||signature.stdout.trim()!=='DCO_SIGNATURE_OK'||before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs||hashFile(path)!==P0_EXECUTABLE_SHA256)throw Error('official identity denied');
  // Version is bound by the historical reviewed hash, not by starting the CLI.
  return Object.freeze({version:P0_EXECUTABLE_VERSION,sha256:P0_EXECUTABLE_SHA256});
}
export function verifyOfficialExecutable(executable:string){
  try{return checkOfficialExecutable(executable);}catch{throw Error('official identity denied');}
}
