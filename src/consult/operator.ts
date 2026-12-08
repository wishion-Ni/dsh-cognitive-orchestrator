import {existsSync,lstatSync,readFileSync,openSync,writeFileSync,fsyncSync,closeSync,unlinkSync,realpathSync} from 'node:fs';
import {join,parse,dirname,isAbsolute} from 'node:path';
import {spawnSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {scan} from '../providers/manual-response.ts';
import {REAL_MANUAL_ENABLED,REAL_OBSERVATION_ENABLED,realModeEnabled,issueOfficialObservationCapability,runOfficialObservation} from '../providers/manual-process.ts';
import {resolveWindowsHostFolders,verifyWindowsPrivateRoot} from './windows-private-root.ts';
import {loadFixedManualHost} from './manual-host.ts';
import {implementationDigest} from './code-integrity.ts';
import {parseProfileInspection} from '../dsh/recipient-guard.ts';
import {prepareProfileStorage} from '../dsh/profile-storage.ts';
import {manualProfileArtifacts} from '../dsh/manual-profile.ts';
import {digest} from '../contracts.ts';
import {manualArgv} from './manual-manifest.ts';
import {manualInputDigest,operatorScopeDigest,validateOperatorBundle,validateRecovery,STABLE_ATTESTATION_KINDS,attestationSetDigest} from './operator-evidence.ts';
import {ManualAttemptRecord} from './manual-record.ts';
import {loadSetupAuthority,validSetupInspectionExit} from '../dsh/setup-authority.ts';
import {digestStableFile,digestDshArchive} from './file-integrity.ts';
import {sessionProcessFailure} from '../dsh/session-seed.ts';
import {captureConsultProcess} from './capture.ts';
import {manualExecutionEnvironment,manualEnvironmentDigest,officialClientObservationDigest,officialClientProvenanceDigest} from './config-evidence.ts';

function readDraft(path:string){
 if(typeof path!=='string'||!path.toLowerCase().endsWith('.dco-evidence.json'))throw Error('evidence file denied');
 const st=lstatSync(path);if(st.isSymbolicLink()||!st.isFile()||st.size<1||st.size>262144)throw Error('evidence file denied');
 const raw=readFileSync(path,'utf8');scan(raw);return JSON.parse(raw);
}
function readBundle(path:string){
 const bundle=readDraft(path);validateOperatorBundle(bundle);return bundle;
}
function fixedRoot(){
 const root=join(resolveWindowsHostFolders().localAppData,'DCO','consult-private');
 verifyWindowsPrivateRoot(root,parse(root).root,[]);return root;
}
function writeNew(path:string,data:string){
 const fd=openSync(path,'wx');try{writeFileSync(fd,data,'utf8');fsyncSync(fd);}finally{closeSync(fd);}
}
async function confirm(prompt:string,expected:string){
 if(!stdin.isTTY||!stdout.isTTY)throw Error('private console required');
 const rl=createInterface({input:stdin,output:stdout});
 try{if(await rl.question(prompt)!==expected)throw Error('operator confirmation denied');}
 finally{rl.close();}
}
async function observation(){
 if(!realModeEnabled('observation'))throw Error('real manual consultation disabled');
 if(!stdin.isTTY||!stdout.isTTY)throw Error('private console required');
 const cap=issueOfficialObservationCapability();
 const rl=createInterface({input:stdin,output:stdout}),abort=new AbortController();
 const stop=()=>abort.abort();process.once('SIGINT',stop);rl.on('SIGINT',stop);
 try{
  if(await rl.question('Type OBSERVE PRIVATE RESPONSE to authorize this single isolated operation: ',{signal:abort.signal})!=='OBSERVE PRIVATE RESPONSE')throw Error('operator confirmation denied');
  const input=await rl.question('Enter the exact approved public-safe input: ',{signal:abort.signal});
  if(!input.trim())throw Error('observation input denied');
  const result=await runOfficialObservation(cap,input,abort.signal,randomUUID());
  // This is structural metadata only. Never print candidate or stderr.
  stdout.write(JSON.stringify(result)+'\n');
 }finally{process.removeListener('SIGINT',stop);rl.removeListener('SIGINT',stop);rl.close();}
}
function verifyDshExecutable(path:string,expected:string){
 if(process.platform!=='win32'||!isAbsolute(path))throw Error('DSH identity denied');
 const stat=lstatSync(path);if(!stat.isFile()||stat.isSymbolicLink()||realpathSync(path).toLowerCase()!==path.toLowerCase()||
  createHash('sha256').update(readFileSync(path)).digest('hex')!==expected)throw Error('DSH identity denied');
 const ps='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
 const cmd="$p=[Console]::In.ReadToEnd();if((Get-Item -LiteralPath $p).VersionInfo.FileVersion -ne '0.2.2-rc.5'){exit 1};Write-Output DCO_DSH_VERSION_OK";
 const out=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',cmd],{input:path,encoding:'utf8',shell:false,windowsHide:true,
  timeout:5000,maxBuffer:1024,env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'}});
 if(out.error||out.status!==0||out.stdout.trim()!=='DCO_DSH_VERSION_OK')throw Error('DSH identity denied');
}
async function manual(inspection=false){
 if(!REAL_MANUAL_ENABLED)throw Error('real manual consultation disabled');
 if(!stdin.isTTY||!stdout.isTTY)throw Error('private console required');
 const host=loadFixedManualHost('manual'),a=host.record,root=host.root,home=join(root,'dsh-home'),profile=join(home,'profiles','dco-manual');
 const plugin=join(profile,'node_modules','@dco','dsh-manual');
 const verifyProfile=()=>{
  verifyWindowsPrivateRoot(profile,root,['package.json','cordis.patch.yml']);
  verifyWindowsPrivateRoot(plugin,root,['package.json','index.cjs']);
  const artifacts=manualProfileArtifacts({provider:a.coordinatorProvider,model:a.coordinatorModel});
  if(artifacts.digest!==a.dshProfileDigest||readFileSync(join(profile,'package.json'),'utf8')!==artifacts.manifest||
   readFileSync(join(profile,'cordis.patch.yml'),'utf8')!==artifacts.patch||readFileSync(join(plugin,'package.json'),'utf8')!==artifacts.pluginManifest||
   readFileSync(join(plugin,'index.cjs'),'utf8')!==artifacts.pluginCode||existsSync(join(home,'cordis.patch.yml'))||
   existsSync(join(home,'.env'))||existsSync(join(host.cwd,'.env')))throw Error('DSH profile denied');
 };
 verifyProfile();verifyDshExecutable(a.dshExecutable,a.dshExecutableDigest);
 const bundle=JSON.parse(readFileSync(join(root,'manual-evidence.json'),'utf8')),sessionId=bundle.dshSessionId;
 if(typeof sessionId!=='string'||sessionId.length<1||sessionId.length>128||
  createHash('sha256').update(sessionId,'utf8').digest('hex')!==a.sessionDigest)throw Error('DSH session denied');
 const rl=createInterface({input:stdin,output:stdout}),abort=new AbortController(),stopPrompt=()=>abort.abort();
 process.once('SIGINT',stopPrompt);rl.on('SIGINT',stopPrompt);
 try{
  const expected=inspection?'INSPECT DSH PROFILE':'START MANUAL DSH';
  if(await rl.question('Type '+expected+' to continue: ',{signal:abort.signal})!==expected)throw Error('operator confirmation denied');
  const task=inspection?'DCO profile inspection':await rl.question('Enter the authorized public-safe coordinator task: ',{signal:abort.signal});
  process.removeListener('SIGINT',stopPrompt);rl.removeListener('SIGINT',stopPrompt);
  if(!task.trim()||!task.isWellFormed()||Buffer.byteLength(task,'utf8')>8192)throw Error('task denied');
  // Revalidate after terminal input and before native DSH process creation.
  const current=loadFixedManualHost('manual');if(current.recordDigest!==host.recordDigest||current.configurationDigest!==host.configurationDigest)throw Error('manual scope changed');
  verifyProfile();verifyDshExecutable(a.dshExecutable,a.dshExecutableDigest);
  const cli=join(dirname(a.dshExecutable),'resources','app.asar','dsh','node_modules','@deepseek-ai','dsh','lib','bin.js');
  const child=spawn(a.dshExecutable,['--expose-internals',cli,'--profile','dco-manual','--session-id',sessionId,task],
   {shell:false,windowsHide:true,cwd:host.cwd,stdio:inspection?['ignore','pipe','pipe']:'inherit',env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home,TEMP:host.temp,TMP:host.temp,DSH_HOME:home,ELECTRON_RUN_AS_NODE:'1',DSH_TELEMETRY_DISABLED:'1',...(inspection?{DCO_MANUAL_INSPECTION:'1'}:{})}});
  let cleanup:ReturnType<typeof setTimeout>|undefined,deadline:ReturnType<typeof setTimeout>|undefined,failStop:(()=>void)|undefined,bytes=0,output='';
  const stop=()=>{abort.abort();try{child.kill();}catch{}cleanup=setTimeout(()=>{child.unref();failStop?.();},1500);};process.once('SIGINT',stop);rl.on('SIGINT',stop);
  if(inspection){child.stdout?.on('data',chunk=>{bytes+=chunk.length;if(bytes>65536)stop();else output+=chunk.toString('utf8');});child.stderr?.resume();deadline=setTimeout(stop,30000);}
  try{await new Promise<void>((resolve,reject)=>{failStop=()=>reject(Error('DSH local stop unknown'));child.once('error',reject);child.once('close',code=>!abort.signal.aborted&&(inspection||code===0)?resolve():reject(Error('DSH process unavailable')));});
   if(inspection){
    const observation=parseProfileInspection(output);
    stdout.write(JSON.stringify({status:'profile_observed',expectedDshContext:observation.context,dshConfigDigest:observation.digest,modelDispatch:'not_independently_observed'})+'\n');
   }
  }finally{if(deadline)clearTimeout(deadline);if(cleanup)clearTimeout(cleanup);process.removeListener('SIGINT',stop);rl.removeListener('SIGINT',stop);}
 }finally{process.removeListener('SIGINT',stopPrompt);rl.removeListener('SIGINT',stopPrompt);rl.close();}
}
async function main(){
 const [command,arg,second]=process.argv.slice(2);
 if(command==='status'){stdout.write(JSON.stringify({realManualEnabled:REAL_MANUAL_ENABLED,realObservationEnabled:REAL_OBSERVATION_ENABLED,historicalBootstrap:'not_inspected',realResourceChecked:false})+'\n');return;}
 if(command==='setup-template'){
  if(typeof arg!=='string'||!isAbsolute(arg)||typeof second!=='string')throw Error('DSH setup template denied');
  const now=Date.now(),art=manualProfileArtifacts({provider:'deepseek-account',model:second});
  const a={version:1,dshExecutable:arg,dshExecutableDigest:digestStableFile(arg),dshAsarDigest:digestDshArchive(arg),implementationDigest:implementationDigest(),coordinatorProvider:'deepseek-account',coordinatorModel:second,profileDigest:art.digest,sessionId:'session-'+randomUUID(),issuedAt:now,expiresAt:now+3600000};
  stdout.write(JSON.stringify(a)+'\n');return;
 }
 if(command==='template'){
  if(!['manual','observation'].includes(arg))throw Error('template mode denied');
  const keys=['policyAdopted','resourceAuthorized','nativeRoute','configurationReviewed','noTools','retentionApproved',
   'noMaterialConflict','residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized'];
  const approval:any={version:1,mode:arg,resourceDigest:'',grantDigest:'',grantId:'',taskId:'',inputDigest:'',sessionDigest:'',dshConfigDigest:'',
   coordinatorProvider:'',coordinatorModel:'',executable:'',executableDigest:'',executableVersion:'2.1.334',model:'',configurationDigest:'',
   coverageDigest:'',argvDigest:'',allocationDigest:'',implementationDigest:'',dshExecutable:null,dshExecutableDigest:null,
   dshExecutableVersion:null,dshAsarDigest:null,dshProfileDigest:null,issuedAt:null,expiresAt:null,
   economicEvidence:{kind:'',resourceDigest:'',route:'native_team_subscription',assertion:'',source:'',sourceDigest:'',confirmedAt:null,observedAt:null,scope:'ordinary_public_safe_p0',limitations:'',state:'unknown'}};
  for(const k of keys)approval[k]=false;approval.responseCompatibilityVerified=false;approval.responseEvidenceDigest=null;
  if(arg==='manual'){approval.environmentDigest='';approval.attestationsDigest='';}
  const kinds=[...keys,...(arg==='manual'?['responseCompatibilityVerified']:[])];
  const template:any={approval,configuration:{version:1,entries:[],externalSources:[]},attestations:kinds.map(kind=>({kind,summary:'',referenceDigest:'',scopeDigest:'',observedAt:null}))};
  if(arg==='manual'){
   template.controllerOptions=null;template.plannedRequest=null;template.dshSessionId='';template.expectedDshContext=null;
   for(const item of template.attestations)if(STABLE_ATTESTATION_KINDS.includes(item.kind)){item.applicableAt=null;item.state='unknown';}
   template.configuration.externalSources=[
    {kind:'windows-registry',assertion:'operator-attested',evidenceDigest:'',observedAt:null},
    {kind:'server-managed',assertion:'official_client_observed',evidenceDigest:'',observedAt:null,applicableAt:null,
     resourceDigest:'',route:'native_team_subscription',executableDigest:'',executableVersion:'2.1.334',environmentDigest:'',
     diagnostic:'claude_doctor',remoteStatus:'unknown',organizationPolicy:'not_reported',reportDigest:'',provenanceDigest:'',observationDigest:'',limitations:'',
     hookCoverage:'unknown',destinationCoverage:'unknown',scope:'ordinary_public_safe_p0',state:'unknown',changeStatus:'unknown',compatibility:'unknown',
     inputDigest:'',recipientSessionDigest:'',recipientContextDigest:'',implementationDigest:'',argvDigest:''}
   ];
  }
  stdout.write(JSON.stringify(template,null,2)+'\n');return;
 }
 if(command==='plan-argv'){
  const argv=manualArgv(arg),argvDigest=createHash('sha256').update(JSON.stringify(argv)).digest('hex');
  stdout.write(JSON.stringify({argv,argvDigest,launchAuthorized:false})+'\n');return;
 }
 if(command==='plan-bundle'){
  const bundle=readDraft(arg),a=bundle.approval,config=bundle.configuration,argv=manualArgv(a.model);
  const result:any={configurationDigest:createHash('sha256').update(JSON.stringify(config)).digest('hex'),
   argvDigest:createHash('sha256').update(JSON.stringify(argv)).digest('hex'),implementationDigest:implementationDigest(),launchAuthorized:false};
  if(a.mode==='manual'){
   result.grantDigest=digest(bundle.controllerOptions.grant);result.inputDigest=manualInputDigest(bundle.controllerOptions,bundle.plannedRequest);
   result.sessionDigest=createHash('sha256').update(bundle.dshSessionId,'utf8').digest('hex');
   result.dshConfigDigest=createHash('sha256').update(JSON.stringify(bundle.expectedDshContext)).digest('hex');
   result.dshProfileDigest=manualProfileArtifacts({provider:a.coordinatorProvider,model:a.coordinatorModel}).digest;
   if(Object.hasOwn(a,'environmentDigest')){const e=manualExecutionEnvironment(resolveWindowsHostFolders());result.environmentDigest=manualEnvironmentDigest(e.cwd,e.env);}
   if(Object.hasOwn(a,'attestationsDigest'))result.attestationsDigest=attestationSetDigest(bundle.attestations);
   const official=config.externalSources?.find((v:any)=>v?.kind==='server-managed'&&v.assertion==='official_client_observed');
   if(official&&typeof official.reportDigest==='string'&&/^[a-f0-9]{64}$/.test(official.reportDigest)&&Number.isSafeInteger(official.observedAt)&&official.observedAt>0){
    result.officialClientProvenanceDigest=officialClientProvenanceDigest(official.reportDigest,official.observedAt);
    result.officialClientObservationDigest=officialClientObservationDigest({...official,provenanceDigest:result.officialClientProvenanceDigest});
   }
  }
  stdout.write(JSON.stringify(result)+'\n');return;
 }
 if(command==='plan-task'){
  const bundle=readDraft(arg),inputDigest=manualInputDigest(bundle.controllerOptions,bundle.plannedRequest);
  stdout.write(JSON.stringify({inputDigest,launchAuthorized:false})+'\n');return;
 }
 if(command==='input-digest'){
  if(!stdin.isTTY||!stdout.isTTY)throw Error('private console required');
  const rl=createInterface({input:stdin,output:stdout});try{const input=await rl.question('Enter the exact public-safe observation input: ');
   if(!input.trim()||!input.isWellFormed()||Buffer.byteLength(input,'utf8')>8192)throw Error('input denied');
   stdout.write(JSON.stringify({inputDigest:createHash('sha256').update(input,'utf8').digest('hex'),launchAuthorized:false})+'\n');
  }finally{rl.close();}return;
 }
 if(command==='scope'){
  const bundle=readDraft(arg);if(!bundle?.approval)throw Error('draft denied');
  stdout.write(JSON.stringify({scopeDigest:operatorScopeDigest(bundle.approval),launchAuthorized:false})+'\n');return;
 }
 if(command==='validate'){
  const v=validateOperatorBundle(readBundle(arg));stdout.write(JSON.stringify({...v,launchAuthorized:false})+'\n');return;
 }
 if(command==='profile-plan'){
  const profile=manualProfileArtifacts({provider:arg,model:second});
  stdout.write(JSON.stringify({profileDigest:profile.digest,implementationDigest:implementationDigest(),launchAuthorized:false})+'\n');return;
 }
 if(command==='check'){
  if(!realModeEnabled(arg))throw Error('check mode denied');
  loadFixedManualHost(arg as 'manual'|'observation');
  stdout.write(JSON.stringify({status:'host_evidence_current',mode:arg,executionAuthorized:false})+'\n');return;
 }
 if(command==='setup-profile'){
  const prior=loadSetupAuthority();await confirm('Type PREPARE ISOLATED DSH SETUP to create a setup-only profile: ','PREPARE ISOLATED DSH SETUP');
  const current=loadSetupAuthority();if(current.scopeDigest!==prior.scopeDigest)throw Error('DSH setup changed');
  prepareProfileStorage(current.root,current.artifacts);loadSetupAuthority(true);
  stdout.write('{"status":"setup_profile_prepared","executionAuthorized":false}\n');return;
 }
 if(command==='setup-session'){
  const prior=loadSetupAuthority(true);await confirm('Type CREATE SETUP SESSION to create one empty isolated session: ','CREATE SETUP SESSION');
  const current=loadSetupAuthority(true);if(current.scopeDigest!==prior.scopeDigest)throw Error('DSH setup changed');
  const a=current.record,entry=fileURLToPath(new URL('../dsh/setup-session-entry.cjs',import.meta.url));
  const result=spawnSync(a.dshExecutable,['--expose-internals',entry],{shell:false,windowsHide:true,cwd:current.cwd,encoding:'utf8',timeout:30000,maxBuffer:2048,
   env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:current.home,USERPROFILE:current.home,APPDATA:current.home,LOCALAPPDATA:current.home,TEMP:current.temp,TMP:current.temp,DSH_HOME:current.home,ELECTRON_RUN_AS_NODE:'1',DSH_TELEMETRY_DISABLED:'1'}});
  const failure=sessionProcessFailure(result,'{"status":"empty_setup_session_prepared","modelCalls":0}');if(failure)throw Error('DCO_SESSION_FAILURE:'+failure);
  const after=loadSetupAuthority(true);if(after.scopeDigest!==prior.scopeDigest)throw Error('DSH setup changed');
  stdout.write('{"status":"empty_setup_session_prepared","executionAuthorized":false}\n');return;
 }
 if(command==='setup-inspect'){
  const prior=loadSetupAuthority(true);await confirm('Type INSPECT DSH SETUP to inspect without model dispatch: ','INSPECT DSH SETUP');
  const host=loadSetupAuthority(true);if(host.scopeDigest!==prior.scopeDigest)throw Error('DSH setup changed');
  const a=host.record,entry=fileURLToPath(new URL('../dsh/setup-inspection-entry.cjs',import.meta.url));
  const abort=new AbortController(),stop=()=>abort.abort();process.once('SIGINT',stop);
  try{
   const child=spawn(a.dshExecutable,['--expose-internals',entry],{shell:false,windowsHide:true,cwd:host.cwd,stdio:['ignore','pipe','pipe'],
    env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:host.home,USERPROFILE:host.home,APPDATA:host.home,LOCALAPPDATA:host.home,TEMP:host.temp,TMP:host.temp,DSH_HOME:host.home,ELECTRON_RUN_AS_NODE:'1',DSH_TELEMETRY_DISABLED:'1',DCO_SETUP_INSPECTION:'1',DCO_MANUAL_INSPECTION:'1'}});
   const captured=await captureConsultProcess(child,{stdoutLimit:65536,stderrLimit:16384,deadlineMs:30000,cleanupMs:1000,signal:abort.signal,authorize:()=>!abort.signal.aborted});
   try{
    const e=captured.evidence;if(e.localClosure!=='observed'||e.executionExit==='unknown'||e.reason!=='closed'||![0,1].includes(e.exitCode))throw Error('DSH setup inspection incomplete');
    const bytes=captured.inspect();try{
     const stderr=bytes.stderr.toString('utf8');
     if(!validSetupInspectionExit(e.exitCode,stderr))throw Error('DSH setup inspection incomplete');
     const result=parseProfileInspection(bytes.stdout.toString('utf8'));
     if(result.context?.selection?.provider!==a.coordinatorProvider||result.context?.selection?.model!==a.coordinatorModel)throw Error('DSH setup route changed');
     const after=loadSetupAuthority(true);if(after.scopeDigest!==prior.scopeDigest||abort.signal.aborted)throw Error('DSH setup changed');
     stdout.write(JSON.stringify({status:'setup_context_observed',expectedDshContext:result.context,dshConfigDigest:result.digest,modelDispatch:'fenced',executionAuthorized:false})+'\n');
    }finally{bytes.stdout.fill(0);bytes.stderr.fill(0);}
   }finally{captured.discard();}
  }finally{process.removeListener('SIGINT',stop);}return;
 }
 if(command==='prepare-profile'){
  if(!REAL_MANUAL_ENABLED)throw Error('real manual consultation disabled');
  const bundle=readBundle(arg),a=bundle.approval;if(a.mode!=='manual')throw Error('manual profile denied');
  const artifacts=manualProfileArtifacts({provider:a.coordinatorProvider,model:a.coordinatorModel});
  if(artifacts.digest!==a.dshProfileDigest||implementationDigest()!==a.implementationDigest)throw Error('profile scope denied');
  await confirm('Type PREPARE DSH PROFILE to create an isolated profile without altering production settings: ','PREPARE DSH PROFILE');
  validateOperatorBundle(bundle);if(implementationDigest()!==a.implementationDigest)throw Error('profile scope changed');
  prepareProfileStorage(fixedRoot(),artifacts);
  stdout.write('{"status":"profile_prepared","executionAuthorized":false}\n');return;
 }
 if(command==='prepare'){
  const bundle=readBundle(arg);if(!realModeEnabled(bundle.approval.mode))throw Error('preparation mode denied');
  await confirm('Confirm the applicable authority, economic controls, data scope and recipients. Type PREPARE PRIVATE EVIDENCE: ','PREPARE PRIVATE EVIDENCE');
  validateOperatorBundle(bundle);if(implementationDigest()!==bundle.approval.implementationDigest)throw Error('implementation changed');
  const root=fixedRoot();if(existsSync(join(root,'manual.disabled')))throw Error('manual host disabled');
  const files=['manual-evidence.json','manual-configuration.json','manual-approval.json'];
  if(files.some(f=>existsSync(join(root,f))))throw Error('previous preparation retained');
  const record=join(root,'manual-execution.sqlite'),db=new ManualAttemptRecord(root,existsSync(record)?'open':'create');
  try{db.snapshot();}finally{db.close();}
  // Any interrupted partial preparation remains fail-closed for manual review.
  writeNew(join(root,files[0]),JSON.stringify(bundle));
  writeNew(join(root,files[1]),JSON.stringify(bundle.configuration));
  writeNew(join(root,files[2]),JSON.stringify(bundle.approval));
  stdout.write('{"status":"prepared","executionAuthorized":false}\n');return;
 }
 if(command==='archive'){
  if(!REAL_MANUAL_ENABLED&&!REAL_OBSERVATION_ENABLED)throw Error('real manual consultation disabled');
  await confirm('Type ARCHIVE PREPARATION to retain prior evidence before a distinct authorization: ','ARCHIVE PREPARATION');
  const root=fixedRoot(),files=['manual-evidence.json','manual-configuration.json','manual-approval.json'];
  verifyWindowsPrivateRoot(root,parse(root).root,[...files,'manual-execution.sqlite']);
  const db=new ManualAttemptRecord(root,'open');try{if(db.snapshot().some(r=>r.local_closure!=='observed'))throw Error('local execution unresolved');}finally{db.close();}
  const raw=readFileSync(join(root,files[0]),'utf8'),bundle=JSON.parse(raw);
  if(!realModeEnabled(bundle?.approval?.mode))throw Error('archive mode denied');
  if(JSON.stringify(bundle)!==raw||JSON.stringify(bundle.configuration)!==readFileSync(join(root,files[1]),'utf8')||
   JSON.stringify(bundle.approval)!==readFileSync(join(root,files[2]),'utf8'))throw Error('preparation mismatch');
  const digest=createHash('sha256').update(raw,'utf8').digest('hex'),archive=join(root,'manual-evidence-'+digest+'.json');
  if(existsSync(archive)){if(lstatSync(archive).isSymbolicLink()||readFileSync(archive,'utf8')!==raw)throw Error('archive conflict');}
  else writeNew(archive,raw);
  for(const file of files)unlinkSync(join(root,file));
  stdout.write('{"status":"archived","attemptsPreserved":true}\n');return;
 }
 if(command==='seed-session'){
  if(!REAL_MANUAL_ENABLED)throw Error('real manual consultation disabled');
  const host=loadFixedManualHost('manual'),a=host.record,bundle=JSON.parse(readFileSync(join(host.root,'manual-evidence.json'),'utf8'));
  if(typeof bundle.dshSessionId!=='string'||!/^session-[a-zA-Z0-9-]{1,100}$/.test(bundle.dshSessionId)||
   createHash('sha256').update(bundle.dshSessionId).digest('hex')!==a.sessionDigest)throw Error('DSH session denied');
  verifyDshExecutable(a.dshExecutable,a.dshExecutableDigest);
  await confirm('Type CREATE EMPTY DSH SESSION to create only the approved empty session: ','CREATE EMPTY DSH SESSION');
  const current=loadFixedManualHost('manual');if(current.recordDigest!==host.recordDigest||current.configurationDigest!==host.configurationDigest)throw Error('manual scope changed');
  verifyDshExecutable(a.dshExecutable,a.dshExecutableDigest);
  const entry=fileURLToPath(new URL('../dsh/session-seed-entry.cjs',import.meta.url));
  const result=spawnSync(a.dshExecutable,['--expose-internals',entry],{shell:false,windowsHide:true,cwd:host.cwd,encoding:'utf8',timeout:30000,maxBuffer:2048,
   env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',HOME:join(host.root,'dsh-home'),USERPROFILE:join(host.root,'dsh-home'),APPDATA:join(host.root,'dsh-home'),LOCALAPPDATA:join(host.root,'dsh-home'),TEMP:host.temp,TMP:host.temp,DSH_HOME:join(host.root,'dsh-home'),ELECTRON_RUN_AS_NODE:'1',DSH_TELEMETRY_DISABLED:'1'}});
  const failure=sessionProcessFailure(result,'{"status":"empty_session_prepared","modelCalls":0}');if(failure)throw Error('DCO_SESSION_FAILURE:'+failure);
  stdout.write('{"status":"empty_session_prepared","modelCalls":0}\n');return;
 }
 if(command==='observe'){await observation();return;}
 if(command==='manual'){await manual();return;}
 if(command==='inspect-profile'){await manual(true);return;}
 if(command==='recover'){
  const bundle=readBundle(arg);if(!realModeEnabled(bundle.approval.mode))throw Error('recovery mode denied');
  const root=fixedRoot(),marker=join(root,'manual.disabled');
  const activeFiles=['manual-approval.json','manual-configuration.json','manual-evidence.json'].map(f=>join(root,f));
  if(activeFiles.some(existsSync)||!existsSync(marker)||lstatSync(marker).isSymbolicLink()||!lstatSync(marker).isFile())throw Error('manual recovery denied');
  const recheck=()=>{if(implementationDigest()!==bundle.approval.implementationDigest)throw Error('implementation changed');
   const db=new ManualAttemptRecord(root,'open');
   try{validateRecovery(bundle,db.snapshot());}finally{db.close();}
  };
  recheck();await confirm('Confirm the new evidence and authorized allocation. Type RECOVER MANUAL: ','RECOVER MANUAL');
  // Evidence and retained state are rechecked after operator interaction.
  validateOperatorBundle(bundle);recheck();if(activeFiles.some(existsSync)||!existsSync(marker)||lstatSync(marker).isSymbolicLink())throw Error('manual recovery denied');unlinkSync(marker);
  stdout.write('{"status":"recovered","launchAuthorized":false,"priorAllocationsRetained":true}\n');return;
 }
 if(command==='disable'){
  if(!REAL_MANUAL_ENABLED&&!REAL_OBSERVATION_ENABLED){stdout.write('{"status":"already_disabled"}\n');return;}
  await confirm('Type DISABLE MANUAL to prevent subsequent launches: ','DISABLE MANUAL');
  const root=fixedRoot(),marker=join(root,'manual.disabled');if(!existsSync(marker))writeNew(marker,'disabled');
  stdout.write('{"status":"disabled","activeCancellation":"use Ctrl+C in the running console"}\n');return;
 }
 throw Error('unsupported operator command');
}
main().catch(e=>{const m=typeof e?.message==='string'?e.message:'';
 const allowed=/^DCO_SESSION_FAILURE:(child_start_failure|authorization_or_identity|timeout|output_limit|nonzero_exit|unexpected_output|module_loading|session_or_cleanup)$/;
 process.stderr.write(allowed.test(m)?m+'\n':'DCO operator action denied or incomplete.\n');process.exitCode=1;});
