import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,rmdirSync,realpathSync,lstatSync,readdirSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {digestDshArchive,digestStableFile} from '../src/consult/file-integrity.ts';
import {sessionProcessFailure} from '../src/dsh/session-seed.ts';
import {validSetupInspectionExit} from '../src/dsh/setup-authority.ts';

function cleanupTemp(root:string){
 const resolved=realpathSync(root),parent=realpathSync(tmpdir());
 assert.equal(dirname(resolved).toLowerCase(),parent.toLowerCase(),'temporary cleanup boundary');
 assert.equal(lstatSync(root).isSymbolicLink(),false,'temporary root must not be a link');
 rmSync(resolved,{recursive:true,force:true});
}

function snapshotSynthetic(root:string){
 const entries:Array<[string,string]>=[];
 function walk(dir:string){
  for(const item of readdirSync(dir,{withFileTypes:true})){
   const p=join(dir,item.name);assert.equal(item.isSymbolicLink(),false,'synthetic session link denied');
   if(item.isDirectory())walk(p);else if(item.isFile())entries.push([relative(root,p),createHash('sha256').update(readFileSync(p)).digest('hex')]);
  }
 }
 walk(root);return entries.sort((a,b)=>a[0].localeCompare(b[0]));
}

test('session failure categories are bounded and ignore arbitrary stderr',()=>{
 const good={status:0,signal:null,stdout:'ok',stderr:''};
 assert.equal(sessionProcessFailure(good,'ok'),null);
 for(const [result,expected] of [
  [{...good,error:{code:'ETIMEDOUT'}},'timeout'],
  [{...good,error:{code:'ENOBUFS'}},'output_limit'],
  [{...good,error:{code:'ENOENT'}},'child_start_failure'],
  [{...good,status:7,stderr:'private diagnostic'},'nonzero_exit'],
  [{...good,status:1,stderr:'DCO_SESSION_FAILURE:authorization_or_identity'},'authorization_or_identity'],
  [{...good,status:1,stderr:'DCO_SESSION_FAILURE:session_or_cleanup'},'session_or_cleanup'],
  [{...good,status:1,stderr:'DCO_SESSION_FAILURE:module_loading'},'module_loading'],
  [{...good,stdout:'other'},'unexpected_output'],
  [{...good,stderr:'private diagnostic'},'unexpected_output']
 ] as const)assert.equal(sessionProcessFailure(result,'ok'),expected);
});

test('timeout and output overflow preserve synthetic partial state',()=>{
 const root=mkdtempSync(join(tmpdir(),'dco-session-fault-'));
 try{
  const marker=join(root,'partial');
  const script="const fs=require('node:fs');fs.writeFileSync(process.argv[1],'partial');setInterval(()=>{},1000)";
  const timed=spawnSync(process.execPath,['-e',script,marker],{encoding:'utf8',timeout:1500,maxBuffer:2048,shell:false,windowsHide:true});
  assert.equal(sessionProcessFailure(timed,'ok'),'timeout');assert.equal(readFileSync(marker,'utf8'),'partial');
  const overflow=spawnSync(process.execPath,['-e',"process.stdout.write('x'.repeat(50000))"],{encoding:'utf8',timeout:5000,maxBuffer:1024,shell:false,windowsHide:true});
  assert.equal(sessionProcessFailure(overflow,'ok'),'output_limit');assert.equal(existsSync(marker),true);
 }finally{cleanupTemp(root);}
});

test('physical archive identity rejects directories and changed bytes',()=>{
 const root=mkdtempSync(join(tmpdir(),'dco-file-identity-'));
 try{
  const exe=join(root,'inert.exe'),archive=join(root,'resources','app.asar');mkdirSync(join(root,'resources'));
  mkdirSync(archive);assert.throws(()=>digestDshArchive(exe));rmdirSync(archive);
  writeFileSync(archive,'inert-a');const first=digestDshArchive(exe);assert.equal(first,digestStableFile(archive));
  writeFileSync(archive,'inert-b');assert.notEqual(digestDshArchive(exe),first);
 }finally{cleanupTemp(root);}
});

test('physical identity rejects symbolic links when supported',t=>{
 const root=mkdtempSync(join(tmpdir(),'dco-file-link-'));
 try{
  const file=join(root,'file'),link=join(root,'link');writeFileSync(file,'inert');
  try{symlinkSync(file,link,'file');}catch(e){if(['EPERM','EACCES'].includes((e as NodeJS.ErrnoException).code??'')){t.skip('file links unavailable');return;}throw e;}
  assert.throws(()=>digestStableFile(link));
 }finally{cleanupTemp(root);}
});

test('installed Electron uses physical archive identity and actual setup-session entry offline', {skip:!process.env.DCO_TEST_DSH},()=>{
 const exe=realpathSync(process.env.DCO_TEST_DSH!),root=mkdtempSync(join(tmpdir(),'dco-native-session-'));
 const archiveDigest=digestDshArchive(exe);
 const guard=resolve('tests/dsh-offline/network-guard.cjs'),fixture=resolve('tests/dsh-offline/physical-session-child.cjs');
 const env={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:root,USERPROFILE:root,APPDATA:root,LOCALAPPDATA:root,TEMP:root,TMP:root,DSH_HOME:root,ELECTRON_RUN_AS_NODE:'1',DCO_INERT_ROOT:root,DCO_INERT_ASAR_SHA:archiveDigest};
 function run(extra:Record<string,string>={}){const start=Date.now();const result=spawnSync(exe,['--expose-internals','--require',guard,fixture],{cwd:root,encoding:'utf8',shell:false,windowsHide:true,timeout:30000,maxBuffer:2048,env:{...env,...extra}});return {result,elapsedMs:Date.now()-start};}
 try{
  const denied=run({DCO_INERT_BAD_AUTH:'1'});assert.notEqual(denied.result.status,0);
  assert.equal(denied.result.stderr.trim(),'DCO_SESSION_FAILURE:authorization_or_identity');
  assert.equal(existsSync(join(root,'sessions')),false,'identity denial must precede session creation');
  const first=run();assert.equal(first.result.status,0,'synthetic setup-session child failed');
  assert.equal(first.result.stdout.trim(),'{"status":"empty_setup_session_prepared","modelCalls":0}');
  const retained=snapshotSynthetic(join(root,'sessions'));assert.ok(retained.length>0);
  const second=run();assert.notEqual(second.result.status,0,'duplicate must be denied');
  assert.equal(second.result.stderr.trim(),'DCO_SESSION_FAILURE:session_or_cleanup');
  assert.deepEqual(snapshotSynthetic(join(root,'sessions')),retained,'duplicate must preserve session bytes');
  console.log(JSON.stringify({syntheticCompleteMs:first.elapsedMs,syntheticDuplicateMs:second.elapsedMs,guarded:true}));
 }finally{cleanupTemp(root);}
});

test('installed guarded setup inspection completes within the existing bound', {skip:!process.env.DCO_TEST_DSH},()=>{
 const exe=realpathSync(process.env.DCO_TEST_DSH!),root=mkdtempSync(join(tmpdir(),'dco-native-inspect-'));
 const archiveDigest=digestDshArchive(exe),guard=resolve('tests/dsh-offline/network-guard.cjs'),fixture=resolve('tests/dsh-offline/setup-native-entry.cjs');
 const env={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:root,USERPROFILE:root,APPDATA:root,LOCALAPPDATA:root,TEMP:root,TMP:root,DSH_HOME:root,ELECTRON_RUN_AS_NODE:'1',DCO_ASAR_ROOT:join(dirname(exe),'resources','app.asar','dsh'),DCO_INERT_ASAR_SHA:archiveDigest};
 try{
  const start=Date.now(),r=spawnSync(exe,['--expose-internals','--require',guard,fixture],{cwd:root,encoding:'utf8',shell:false,windowsHide:true,timeout:30000,maxBuffer:65536,env});
  const elapsedMs=Date.now()-start;assert.equal(validSetupInspectionExit(r.status,r.stderr),true,'guarded inspection failed');assert.equal(r.error,undefined);
  assert.equal(r.stdout.includes('"actualInspectionEntry":true'),true,'inspection result missing');
  console.log(JSON.stringify({syntheticInspectionMs:elapsedMs,guarded:true}));
 }finally{cleanupTemp(root);}
});

test('installed Electron final Manual session entry creates and retains only the synthetic session', {skip:!process.env.DCO_TEST_DSH},()=>{
 const exe=realpathSync(process.env.DCO_TEST_DSH!),root=mkdtempSync(join(tmpdir(),'dco-native-final-'));
 const guard=resolve('tests/dsh-offline/network-guard.cjs'),fixture=resolve('tests/dsh-offline/physical-session-child.cjs');
 const env={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:root,USERPROFILE:root,APPDATA:root,LOCALAPPDATA:root,TEMP:root,TMP:root,DSH_HOME:root,ELECTRON_RUN_AS_NODE:'1',DCO_INERT_ROOT:root,DCO_INERT_ASAR_SHA:digestDshArchive(exe),DCO_INERT_ENTRY:'manual'};
 function run(){const start=Date.now();const result=spawnSync(exe,['--expose-internals','--require',guard,fixture],{cwd:root,encoding:'utf8',shell:false,windowsHide:true,timeout:30000,maxBuffer:2048,env});return {result,elapsedMs:Date.now()-start};}
 try{
  mkdirSync(join(root,'dsh-home','sessions'),{recursive:true});writeFileSync(join(root,'manual-evidence.json'),JSON.stringify({dshSessionId:'session-final-inert'}),{flag:'wx'});
  const first=run();assert.equal(first.result.status,0,'synthetic final session child failed');
  assert.equal(first.result.stdout.trim(),'{"status":"empty_session_prepared","modelCalls":0}');
  const retained=snapshotSynthetic(join(root,'dsh-home','sessions'));assert.ok(retained.length>0);
  const second=run();assert.notEqual(second.result.status,0);assert.equal(second.result.stderr.trim(),'DCO_SESSION_FAILURE:session_or_cleanup');
  assert.deepEqual(snapshotSynthetic(join(root,'dsh-home','sessions')),retained);
  console.log(JSON.stringify({syntheticFinalMs:first.elapsedMs,syntheticFinalDuplicateMs:second.elapsedMs,guarded:true}));
 }finally{cleanupTemp(root);}
});
