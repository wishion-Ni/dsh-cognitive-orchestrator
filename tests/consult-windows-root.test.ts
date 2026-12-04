import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep,parse} from 'node:path';
import {verifyWindowsPrivateRoot,resolveWindowsHostFolders} from '../src/consult/windows-private-root.ts';

test('Windows private-root check verifies a protected inert directory and required files',(t)=>{
  if(process.platform!=='win32')return;
  const boundary=mkdtempSync(join(tmpdir(),'dco-consult-')),root=join(boundary,'private');mkdirSync(root);
  try{
    assert.throws(()=>verifyWindowsPrivateRoot(root,root,[]),/denied/);
    assert.throws(()=>verifyWindowsPrivateRoot(root,boundary,['approval.json']),/denied/);
    const script=String.raw`
      $ErrorActionPreference='Stop'
      $paths=ConvertFrom-Json ([Console]::In.ReadToEnd())
      $u=[System.Security.Principal.WindowsIdentity]::GetCurrent().User
      foreach($p in $paths){
        $a=[System.IO.Directory]::GetAccessControl($p)
        $a.SetAccessRuleProtection($true,$false)
        $rule=[System.Security.AccessControl.FileSystemAccessRule]::new($u,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
        $a.AddAccessRule($rule)
        [System.IO.Directory]::SetAccessControl($p,$a)
        if(-not [System.IO.Directory]::GetAccessControl($p).AreAccessRulesProtected){throw 'fixture DACL was not protected'}
      }
    `;
    const set=spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
      {input:JSON.stringify([boundary,root]),encoding:'utf8',windowsHide:true,shell:false,timeout:5000});
    if(set.status!==0&&set.stderr.includes('fixture DACL was not protected')){
      t.skip('default environment did not apply the disposable protected DACL');return;
    }
    assert.equal(set.status,0,'setting disposable fixture ACL failed: '+set.stderr.replaceAll(root,'<temporary-root>'));
    writeFileSync(join(root,'approval.json'),'{}');
    assert.equal(verifyWindowsPrivateRoot(root,boundary,['approval.json']).root.toLowerCase(),root.toLowerCase());
    try{verifyWindowsPrivateRoot(root,parse(root).root,['approval.json']);}
    catch(e){assert.match((e as Error).message,/ACL check 13/);t.diagnostic((e as Error).message);}
    assert.throws(()=>verifyWindowsPrivateRoot(root,boundary,['other']),/denied/);
    const addOther=String.raw`
      $ErrorActionPreference='Stop'
      $p=[Console]::In.ReadToEnd()
      $a=[System.IO.Directory]::GetAccessControl($p)
      $sid=[System.Security.Principal.SecurityIdentifier]::new('S-1-1-0')
      $rule=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,'ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow')
      $a.AddAccessRule($rule)
      [System.IO.Directory]::SetAccessControl($p,$a)
    `;
    const changed=spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-Command',addOther],
      {input:root,encoding:'utf8',windowsHide:true,shell:false,timeout:5000});
    assert.equal(changed.status,0,'adding disposable test ACE failed: '+changed.stderr.replaceAll(root,'<temporary-root>'));
    assert.throws(()=>verifyWindowsPrivateRoot(root,boundary,['approval.json']),/ACL check 12/);
  }finally{
    const actual=realpathSync(boundary),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});

test('a temporary private root under the Windows known folder checks its full ancestor chain',(t)=>{
  if(process.platform!=='win32')return;
  const parent=resolveWindowsHostFolders().localAppData;let root:string;
  if(/(?:^|[\\/])#!sandbox\./i.test(parent)){t.skip('virtualized known folder cannot safely clean up the fixture');return;}
  try{root=mkdtempSync(join(parent,'dco-consult-acl-'));}
  catch(e){if(['EACCES','EPERM'].includes((e as NodeJS.ErrnoException).code??'')){t.skip('known-folder temporary fixture requires permission');return;}throw e;}
  try{
    const script=String.raw`
      $ErrorActionPreference='Stop'
      $p=[Console]::In.ReadToEnd()
      $u=[System.Security.Principal.WindowsIdentity]::GetCurrent().User
      $a=[System.IO.Directory]::GetAccessControl($p)
      $a.SetAccessRuleProtection($true,$false)
      $rule=[System.Security.AccessControl.FileSystemAccessRule]::new($u,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
      $a.AddAccessRule($rule)
      [System.IO.Directory]::SetAccessControl($p,$a)
      if(-not [System.IO.Directory]::GetAccessControl($p).AreAccessRulesProtected){throw 'fixture DACL was not protected'}
    `;
    const set=spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
      {input:root,encoding:'utf8',windowsHide:true,shell:false,timeout:5000});
    if(set.status!==0&&set.stderr.includes('fixture DACL was not protected')){t.skip('default environment did not apply the disposable protected DACL');return;}
    assert.equal(set.status,0,'setting disposable fixture ACL failed: '+set.stderr.replaceAll(root,'<temporary-root>'));
    writeFileSync(join(root,'approval.json'),'{}');
    assert.equal(verifyWindowsPrivateRoot(root,parse(root).root,['approval.json']).root.toLowerCase(),root.toLowerCase());
  }finally{
    const actual=realpathSync(root),base=realpathSync(parent);
    assert.equal(actual.slice(0,base.length+1).toLowerCase(),(base+sep).toLowerCase());assert.match(actual.slice(base.length+1),/^dco-consult-acl-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});
