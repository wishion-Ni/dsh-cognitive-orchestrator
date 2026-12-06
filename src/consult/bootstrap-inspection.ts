import {spawnSync} from 'node:child_process';
import {lstatSync,realpathSync} from 'node:fs';
import {join,parse} from 'node:path';
import {resolveWindowsHostFolders,verifyWindowsPrivateRoot} from './windows-private-root.ts';
import {legacyBootstrapFixtureRoot} from './legacy-bootstrap.ts';

// The helper returns only a sanitized structural projection. The PowerShell
// parent holds the existing writer file exclusively and never opens it for
// writing; the child uses SQLite immutable/read-only mode with sidecars absent.
const child=String.raw`
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {inspectBootstrapSnapshot} from ${JSON.stringify(new URL('./ledger.ts',import.meta.url).href)};
try {
  const db=new DatabaseSync(pathToFileURL(process.env.DCO_BOOTSTRAP_DB).href+'?mode=ro&immutable=1',{readOnly:true});
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA temp_store=MEMORY');
    if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('invalid');
    const schema=db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
    const expectedState='CREATE TABLE state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, checksum TEXT NOT NULL) STRICT';
    const expectedFence='CREATE TABLE bootstrap_approval_fence (id TEXT PRIMARY KEY CHECK(length(id)=64)) STRICT';
    if(schema.length<1||schema.length>2||!schema.some(x=>x.type==='table'&&x.name==='state'&&x.sql===expectedState)||
      schema.some(x=>x.name!=='state'&&!(x.type==='table'&&x.name==='bootstrap_approval_fence'&&x.sql===expectedFence)))throw Error('invalid');
    const rows=db.prepare('SELECT id,payload,checksum FROM state').all();
    if(rows.length!==1||rows[0].id!==1||createHash('sha256').update(rows[0].payload).digest('hex')!==rows[0].checksum)throw Error('invalid');
    const rootDigest=createHash('sha256').update(JSON.stringify(process.env.DCO_BOOTSTRAP_ROOT)).digest('hex'),state=JSON.parse(rows[0].payload);
    const projection=inspectBootstrapSnapshot(state,rootDigest),present=schema.some(x=>x.name==='bootstrap_approval_fence');
    let entries=0;
    if(present){const count=db.prepare("SELECT count(*) AS total, sum(CASE WHEN typeof(id)!='text' OR length(id)!=64 OR id GLOB '*[^0-9a-f]*' THEN 1 ELSE 0 END) AS invalid FROM bootstrap_approval_fence").get();
      if(count.invalid!==null&&count.invalid!==0)throw Error('invalid');entries=count.total;}
    const current=state.version===3?state.bootstrap?.decision?.executionApprovalId:null;
    const requested=process.env.DCO_BOOTSTRAP_APPROVAL_ID||current;
    const match=(id)=>{if(!id)return null;if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id))throw Error('invalid');
      const h=createHash('sha256').update(JSON.stringify({kind:'bootstrap-execution-approval',id})).digest('hex');
      return present&&!!db.prepare('SELECT 1 AS found FROM bootstrap_approval_fence WHERE id=?').get(h);};
    const currentMatch=match(current),requestedMatch=match(requested);
    console.log(JSON.stringify({...projection,sourceConsistent:true,fencePresent:present,fenceEntries:entries,
      fenceConsistent:state.version===1?true:currentMatch===true,spentApprovalMatch:requestedMatch}));
  }finally{db.close();}
}catch{console.log('{"status":"inspection-denied"}');process.exitCode=1;}
`;
const script=String.raw`
$ErrorActionPreference='Stop'
$r=ConvertFrom-Json ([Console]::In.ReadToEnd());$lock=$null;$dbhold=$null;$marker=$null;$p=$null
try {
  $lock=[IO.File]::Open((Join-Path $r.root 'writer.sqlite'),[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
  foreach($n in @('writer.sqlite-journal','writer.sqlite-wal','writer.sqlite-shm','consult.sqlite-journal','consult.sqlite-wal','consult.sqlite-shm')){
    try{[void][IO.File]::GetAttributes((Join-Path $r.root $n));throw 'sidecar'}catch [IO.FileNotFoundException]{}catch [IO.DirectoryNotFoundException]{}
  }
  $dbpath=Join-Path $r.root 'consult.sqlite'
  $marker=[IO.File]::Open((Join-Path $r.root 'consult.initialized'),[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  $expected=[Text.Encoding]::UTF8.GetBytes(('DCO-CONSULT-1'+[char]10));$actual=New-Object byte[] ($expected.Length+1)
  $n=$marker.Read($actual,0,$actual.Length);if($n -ne $expected.Length){throw 'marker'}
  for($i=0;$i -lt $n;$i++){if($actual[$i] -ne $expected[$i]){throw 'marker'}}
  $dbhold=[IO.File]::Open($dbpath,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  $psi=[Diagnostics.ProcessStartInfo]::new();$psi.FileName=$r.node;$psi.UseShellExecute=$false;$psi.CreateNoWindow=$true
  $psi.RedirectStandardOutput=$true;$psi.RedirectStandardError=$true;$psi.RedirectStandardInput=$true;$psi.EnvironmentVariables.Clear()
  $psi.EnvironmentVariables['SystemRoot']='C:\Windows';$psi.EnvironmentVariables['WINDIR']='C:\Windows';$psi.EnvironmentVariables['DCO_BOOTSTRAP_DB']=$dbpath;$psi.EnvironmentVariables['DCO_BOOTSTRAP_ROOT']=$r.root
  if($null -ne $r.approvalId){$psi.EnvironmentVariables['DCO_BOOTSTRAP_APPROVAL_ID']=$r.approvalId}
  $psi.Arguments='--no-warnings --input-type=module -'
  $p=[Diagnostics.Process]::Start($psi);$out=$p.StandardOutput.ReadToEndAsync();$err=$p.StandardError.ReadToEndAsync()
  $p.StandardInput.Write($r.child);$p.StandardInput.Close()
  if(-not $p.WaitForExit(10000)){try{$p.Kill()}catch{};[void]$p.WaitForExit(2000);throw 'timeout'}
  if($p.ExitCode -ne 0){throw 'child'}
  [Console]::Write($out.Result)
}catch{[Console]::Write('{"status":"inspection-denied"}');exit 1}
finally{if($null -ne $p){$p.Dispose()};if($null -ne $marker){$marker.Dispose()};if($null -ne $dbhold){$dbhold.Dispose()};if($null -ne $lock){$lock.Dispose()}}
`;
function inspectBootstrapRootReadOnly(root:string,approvalId?:string){
  try{
    if(approvalId!==undefined&&!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(approvalId))throw Error('denied');
    if(process.platform!=='win32'||realpathSync(root).toLowerCase()!==root.toLowerCase())throw Error('denied');
    for(const name of ['consult.initialized','consult.sqlite','writer.sqlite']){const p=join(root,name),s=lstatSync(p);
      if(s.isSymbolicLink()||!s.isFile()||realpathSync(p).toLowerCase()!==p.toLowerCase())throw Error('denied');}
    const result=spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
      {input:JSON.stringify({root,node:process.execPath,child,...(approvalId===undefined?{}:{approvalId})}),encoding:'utf8',windowsHide:true,shell:false,timeout:15000,maxBuffer:4096,
        env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'}});
    if(result.error||result.status!==0)throw Error('denied');const value=JSON.parse(result.stdout);
    if(!value||value.dispatchEligible!==false||![1,3].includes(value.version))throw Error('denied');return Object.freeze(value);
  }catch{throw Error('bootstrap inspection denied');}
}
export function inspectBootstrapFixtureReadOnly(host:object,approvalId?:string){return inspectBootstrapRootReadOnly(legacyBootstrapFixtureRoot(host),approvalId);}

// No CLI or model-facing registration. Call only when a separate inspection
// has been authorized; the current B2 task never calls this real-root helper.
export function inspectHostBootstrapReadOnly(approvalId?:string){
  const folders=resolveWindowsHostFolders(),root=join(folders.localAppData,'DCO','consult-private');
  verifyWindowsPrivateRoot(root,parse(root).root,['consult.initialized','consult.sqlite','writer.sqlite']);
  return inspectBootstrapRootReadOnly(root,approvalId);
}
