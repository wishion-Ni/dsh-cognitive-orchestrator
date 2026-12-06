import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,realpathSync,openSync,readSync,writeSync,closeSync,readdirSync,watch} from 'node:fs';
import {basename,resolve,join,dirname,relative,sep,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline/promises';
import {performance} from 'node:perf_hooks';
import {captureConsultProcess} from './capture.ts';
import {cancelFirst} from './cancellation.ts';
import {acquirePrivateConsole,confirmPrivateConsole} from './private-console.ts';
import {p0Argv,p0Input,P0_LIMITS} from './p0-manifest.ts';
import {ConsultLedger} from './ledger.ts';
import {loadHostOperatorRecord} from './host-approval.ts';
import {resolveWindowsHostRoot,verifyWindowsPrivateRoot} from './windows-private-root.ts';
import {verifyOfficialExecutable} from './official-identity.ts';
import {loadLegacyBootstrapFixture,issueHostBootstrapLedger} from './legacy-bootstrap.ts';
import {REAL_BOOTSTRAP_ENABLED} from './bootstrap-host.ts';

// No executable, command line or environment can be supplied by a request to
// either public entry point. Official plans are capabilities held exclusively
// by the host; fixture identity never creates an official capability.
type OfficialPlan={executable:string;model:string;cwd:string;env:NodeJS.ProcessEnv;signal?:AbortSignal;
  ledger:ConsultLedger;binding:any;attemptId:string;expiresAt:number;revalidate:()=>void;
  continuation?:unknown;
  onIntentAttempt:()=>void;onAuthorizationAttempt:()=>void;onCreationAttempt:()=>void};
const officialPlans=new WeakMap<object,OfficialPlan>();
type RealLedgerPlan={root:string;rootBinding:string;binding:any;attemptId:string;lifecycle:'create'|'resume';revalidate:()=>void;continuation?:unknown};
const realLedgerPlans=new WeakMap<object,RealLedgerPlan>();
// Only the standalone host loader can populate this map after its private
// record, root, configuration and operator-decision checks have succeeded.
export function realLedgerPolicy(capability:object,root:string){
  const plan=realLedgerPlans.get(capability);
  if(!plan||plan.binding?.resource==='inert-resource'||plan.binding?.model==='inert-model'||
    resolve(root).toLowerCase()!==resolve(plan.root).toLowerCase())throw Error('real ledger denied');
  return Object.freeze({rootBinding:plan.rootBinding,capacity:1,lifecycle:plan.lifecycle,authorize:(binding:any,action:string,evidence:any)=>{
    if(!['intent','launch','continuation'].includes(action)||JSON.stringify(binding)!==JSON.stringify(plan.binding)||evidence?.attemptId!==plan.attemptId||
      (action==='intent'&&evidence?.allocation!==1)||
      (action==='continuation'&&(!plan.continuation||evidence?.allocation!==1||JSON.stringify(evidence?.decision)!==JSON.stringify(plan.continuation))))return false;
    try{plan.revalidate();return true;}catch{return false;}
  }});
}
const fixture=fileURLToPath(new URL('../../tests/fixtures/claude-synthetic.cjs',import.meta.url));
const fixtureHash='9c0eee0d9097f72f1074301dc597b3f3f15281bbac82facaa085a0d32988355b';
const hash=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex');
function hashFile(path:string){
  const fd=openSync(path,'r'),hash=createHash('sha256'),buffer=Buffer.allocUnsafe(65536);
  try{let size:number;while((size=readSync(fd,buffer,0,buffer.length,null))>0)hash.update(buffer.subarray(0,size));return hash.digest('hex');}
  finally{closeSync(fd);}
}
const fixtureCwd=()=>realpathSync(fileURLToPath(new URL('../..',import.meta.url)));
const fixtureEnv=()=>({SystemRoot:process.env.SystemRoot??'C:\\Windows',WINDIR:process.env.WINDIR??'C:\\Windows',
  ...((globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild===true&&process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{})});
export function fixtureBindingData(mode:string,deadlineMs=5000){
  checkFixtureIdentity();
  return {executableDigest:hash(JSON.stringify({node:hashFile(process.execPath),fixture:fixtureHash})),
    argvDigest:hash(JSON.stringify([fixture,mode])),configurationDigest:hash(JSON.stringify({cwd:fixtureCwd(),env:fixtureEnv()})),
    limitsDigest:hash(JSON.stringify({input:8192,stdout:65536,stderr:16384,deadlineMs,cleanupMs:1000}))};
}

// One implementation of subprocess creation and bounded collection is shared
// by the fixture and official plans. It is module-private, not a command API.
async function launch(plan:{executable:string;argv:readonly string[];cwd:string;env:NodeJS.ProcessEnv;input:Buffer;
  stdoutLimit:number;stderrLimit:number;deadlineMs:number;cleanupMs:number;signal?:AbortSignal}){
  const child=spawn(plan.executable,[...plan.argv],{shell:false,cwd:plan.cwd,env:plan.env,windowsHide:true,stdio:['pipe','pipe','pipe']});
  const started=performance.now(),stop=new AbortController(),cancel=()=>stop.abort(plan.signal?.reason);let pending:ReturnType<typeof captureConsultProcess>;
  plan.signal?.addEventListener('abort',cancel,{once:true});if(plan.signal?.aborted)cancel();
  try{
    try{pending=captureConsultProcess(child,{stdoutLimit:plan.stdoutLimit,stderrLimit:plan.stderrLimit,deadlineMs:plan.deadlineMs,
      cleanupMs:plan.cleanupMs,signal:stop.signal,authorize:()=>true});}
    catch{
      child.on('error',()=>{});try{child.kill();}catch{}child.stdin?.destroy();child.stdout?.destroy();child.stderr?.destroy();throw Error('capture unavailable');
    }
    try{child.stdin!.end(plan.input);}catch{cancelFirst(stop,'stdin_failure',started,'unknown','unknown','process');}
    return await pending;
  }finally{plan.signal?.removeEventListener('abort',cancel);}
}

// Official capability creation is intentionally not exported. The host
// creates it after admission; execution still requires the ledger's committed
// one-shot launch authorization before this subprocess can be created.
async function runOfficialProcess(plan:OfficialPlan){
  plan.revalidate();
  await new Promise<void>(resolve=>setImmediate(resolve));
  if(plan.signal?.aborted||Date.now()>=plan.expiresAt)throw Error('official launch denied');
  const argv=p0Argv(plan.model),input=p0Input();plan.onCreationAttempt();
  return await launch({executable:plan.executable,argv,cwd:plan.cwd,env:plan.env,input,
    stdoutLimit:P0_LIMITS.stdout,stderrLimit:P0_LIMITS.stderr,deadlineMs:P0_LIMITS.deadlineMs,cleanupMs:P0_LIMITS.cleanupMs,signal:plan.signal});
}

export function checkFixtureIdentity(){
  const node=process.release.name==='node'&&/^node(?:\.exe)?$/i.test(basename(process.execPath));
  const guardedElectron=!!process.versions.electron&&process.env.ELECTRON_RUN_AS_NODE==='1'&&(globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild===true;
  if((!node&&!guardedElectron)||lstatSync(fixture).isSymbolicLink()||
    hash(readFileSync(fixture,'utf8').replace(/\r\n/g,'\n'))!==fixtureHash)throw Error('fixture identity');
  realpathSync(process.execPath);
}
type FixtureOptions={mode?:'normal'|'stderr'|'hang'|'overflow-out'|'overflow-err'|'invalid-utf8'|'exit-nonzero';deadlineMs?:number;signal?:AbortSignal;notAfter?:number};
function checkFixtureRequest(input:string,options:FixtureOptions){
  const mode=options.mode??'normal',deadlineMs=options.deadlineMs??5000;
  if(typeof input!=='string'||!input.isWellFormed()||Buffer.byteLength(input)>8192||!['normal','stderr','hang','overflow-out','overflow-err','invalid-utf8','exit-nonzero'].includes(mode)||
    !Number.isSafeInteger(deadlineMs)||deadlineMs<1||deadlineMs>5000||options.signal?.aborted||
    (options.notAfter!==undefined&&(!Number.isSafeInteger(options.notAfter)||Date.now()>=options.notAfter)))throw Error('fixture input denied');
  return {mode,deadlineMs};
}
export async function runFixtureProcess(input:string,options:FixtureOptions={}){
  checkFixtureIdentity();const {mode,deadlineMs}=checkFixtureRequest(input,options);
  return await launch({executable:process.execPath,argv:[fixture,mode],cwd:fixtureCwd(),
    env:fixtureEnv(),input:Buffer.from(input,'utf8'),
    stdoutLimit:65536,stderrLimit:16384,deadlineMs,cleanupMs:1000,signal:options.signal});
}

// The ledger commits before this private dispatcher invokes either creator.
// A failure after authorization is ambiguous and must remain unresolved.
async function executeAttempt(ledger:ConsultLedger,binding:any,revalidate:()=>void,create:()=>Promise<any>,attemptId?:string,
  hooks?:{intent:()=>void;authorization:()=>void},continuation?:unknown,fixtureNotAfter?:number){
  revalidate();hooks?.intent();const attempt=continuation?ledger.beginContinuation(binding,continuation):ledger.begin(binding,1,attemptId);revalidate();hooks?.authorization();
  const permit=ledger.authorizeLaunch(attempt,binding);ledger.consumeLaunch(permit);
  if(fixtureNotAfter!==undefined&&Date.now()>=fixtureNotAfter)throw Error('fixture launch expired');
  try{return {attempt,capture:await create()};}catch{return {attempt,capture:null};}
}
export function persistUnknownObservation(ledger:ConsultLedger,attempt:string,observed:any){
  ledger.observe(attempt,{localClosure:observed.localClosure,outcome:'unknown',resultDigest:null,
    spawnObserved:observed.spawnObserved,exitObserved:observed.exitObserved,closeObserved:observed.closeObserved,
    exitCode:observed.exitCode,signal:observed.signal,reason:observed.reason,...(observed.cancellation?{cancellation:observed.cancellation}:{})});
}
export function persistQuarantinedObservation(ledger:ConsultLedger,attempt:string,captured:any){
  try{persistUnknownObservation(ledger,attempt,captured.evidence);return true;}
  catch{captured.discard();return false;}
}
// Notifications are an additional stop signal, not proof that all changes
// will be observed. Pre-launch and post-close validation remain mandatory.
export function watchHostEvidence(paths:readonly string[],controller:AbortController,revalidate:()=>void=()=>{},
  started=performance.now(),expiresAt=Number.POSITIVE_INFINITY){
  const watchers:ReturnType<typeof watch>[]=[];
  try{
    for(const path of new Set(paths)){
      const item=basename(path)==='approval.json'?'approval':basename(path)==='configuration.json'?'configuration':'entry';
      let target=path,watchDirectoryItself=false;
      while(true){
        try{const stat=lstatSync(target);if(stat.isSymbolicLink()||(target!==path&&!stat.isDirectory()))throw Error('evidence watch denied');
          if(target===path&&stat.isDirectory())watchDirectoryItself=true;
          else if(target===path){target=dirname(target);const parent=lstatSync(target);if(!parent.isDirectory()||parent.isSymbolicLink())throw Error('evidence watch denied');}
          break;}
        catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;const parent=dirname(target);if(parent===target)throw Error('evidence watch denied');target=parent;}
      }
      const remaining=relative(target,path);if(!watchDirectoryItself&&(!remaining||isAbsolute(remaining)||remaining==='..'||remaining.startsWith('..'+sep)))throw Error('evidence watch denied');
      const first=watchDirectoryItself?'':remaining.split(sep)[0].toLowerCase();
      const watcher=watch(target,(kind,name)=>{
        if(controller.signal.aborted)return;
        const event=kind==='change'||kind==='rename'?kind:'other';
        try{revalidate();}catch{cancelFirst(controller,Date.now()>=expiresAt?'approval_expired':'configuration_invalidated',started,item,event);return;}
        const filename=typeof name==='string'?name:'';
        if(event==='other'||!filename||filename.includes('/')||filename.includes('\\')){cancelFirst(controller,'ambiguous_fs_event',started,item,!filename?'missing':event);return;}
        if(watchDirectoryItself||filename.toLowerCase()===first)cancelFirst(controller,'ambiguous_fs_event',started,item,event);
      });
      watcher.on('error',()=>cancelFirst(controller,'watcher_error',started,item,'unknown'));watchers.push(watcher);
    }
    return ()=>{for(const watcher of watchers)watcher.close();};
  }catch(e){for(const watcher of watchers)watcher.close();throw e;}
}
type PrivateObservationPlan={expiresAt:number;signal?:AbortSignal;revalidate:()=>void};
function assertPrivateApproval(plan:Pick<PrivateObservationPlan,'expiresAt'|'signal'>){
  const now=Date.now();
  if(!Number.isSafeInteger(plan.expiresAt)||!Number.isSafeInteger(now)||now>=plan.expiresAt||plan.signal?.aborted)throw Error('private observation denied');
}
function consistentPrivateEvidence(e:any){
  if(!e||e.spawnObserved!==true||e.exitObserved!==true||e.closeObserved!==true||e.localClosure!=='observed'||
    e.reason!=='closed'||e.killRequested!==false)return false;
  const exited=Number.isSafeInteger(e.exitCode)&&e.signal===null;
  const signaled=e.exitCode===null&&typeof e.signal==='string'&&/^SIG[A-Z0-9]+$/.test(e.signal);
  if(!exited&&!signaled)return false;
  return e.executionExit===(exited&&e.exitCode===0?'successful':'unsuccessful');
}
// This helper cannot create a process or issue authority. Its real capture is
// held only by the standalone host; fixtures can exercise the same fence.
export function makePrivateObservation(captured:any,plan:PrivateObservationPlan){
  return Object.freeze({inspect(){
    try{
      assertPrivateApproval(plan);if(!consistentPrivateEvidence(captured.evidence))throw Error('contradictory evidence');
      plan.revalidate();
      // A synchronous revalidation can outlast the grant before timers run.
      assertPrivateApproval(plan);if(!consistentPrivateEvidence(captured.evidence))throw Error('contradictory evidence');
      assertPrivateApproval(plan);return captured.inspect();
    }catch{try{captured.discard();}catch{}throw Error('private observation denied');}
  },discard(){captured.discard();}});
}
export function deliverPrivateObservation(observation:{inspect:()=>{stdout:Buffer;stderr:Buffer};discard:()=>void},
  plan:Pick<PrivateObservationPlan,'expiresAt'|'signal'>,consoleOutput:{fd:number;verify:()=>void}){
  let content:{stdout:Buffer;stderr:Buffer}|undefined,display:Buffer|undefined;
  try{
    consoleOutput.verify();
    content=observation.inspect();
    // Hex preserves the exact bytes without executing terminal controls.
    display=Buffer.from('Private stdout (exact bytes, hex):\r\n'+content.stdout.toString('hex')+
      '\r\nPrivate stderr (exact bytes, hex):\r\n'+content.stderr.toString('hex')+'\r\n','ascii');
    let offset=0;
    while(offset<display.length){
      // Check the wall clock and observed cancellation immediately before
      // each write, including after any preceding synchronous partial write.
      assertPrivateApproval(plan);
      consoleOutput.verify();assertPrivateApproval(plan);
      const written=writeSync(consoleOutput.fd,display,offset,display.length-offset);
      if(written<=0)throw Error('private observation denied');offset+=written;
    }
  }catch{throw Error('private observation denied');}
  finally{display?.fill(0);content?.stdout.fill(0);content?.stderr.fill(0);try{observation.discard();}catch{}}
}
// This entry requires an opaque host-created capability bound to its own
// ledger and manifest. Supplying a fixture callback or fabricated object
// cannot create the capability.
export async function executeOfficialAttempt(capability:object){
  const plan=officialPlans.get(capability);if(!plan)throw Error('official launch denied');
  officialPlans.delete(capability);
  const execution=await executeAttempt(plan.ledger,plan.binding,plan.revalidate,()=>runOfficialProcess(plan),plan.attemptId,
    {intent:plan.onIntentAttempt,authorization:plan.onAuthorizationAttempt},plan.continuation);
  if(!execution.capture)return Object.freeze({status:'unknown',durability:'unresolved',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
  const captured=execution.capture,observed=captured.evidence;
  if(!persistQuarantinedObservation(plan.ledger,execution.attempt,captured))
    return Object.freeze({status:'unknown',durability:'failed',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
  // This one-shot handle is host-private; no result or release is created.
  const observation=makePrivateObservation(captured,plan);
  return Object.freeze({status:'unknown',durability:'recorded',evidence:observed,inspect:observation.inspect,discard:observation.discard,
    remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
}

// The real host issuer is guarded by the hard-disabled bootstrap interlock.
// This separate map cannot accept V1 or fixture capabilities.
type OfficialBootstrapPlan={root:string;boundary:string;executable:string;cwd:string;temp:string;env:NodeJS.ProcessEnv;input:Buffer;model:string;
  ledger:ConsultLedger;binding:any;manifest:any;attemptId:string;expiresAt:number;signal?:AbortSignal;revalidate:()=>void;
  onCreationAttempt:()=>void;consoleOutput:{fd:number;verify:()=>void;close:()=>void}};
const officialBootstrapPlans=new WeakMap<object,OfficialBootstrapPlan>();
export async function executeOfficialBootstrap(capability:object){
  const plan=officialBootstrapPlans.get(capability);
  if(!plan)return Object.freeze({status:'blocked',reason:'real_bootstrap_unavailable'});
  officialBootstrapPlans.delete(capability);
  let migrationAttempted=false,reserved=false,creationAttempted=false,captured:any;
  const stop=new AbortController(),cancel=()=>stop.abort(plan.signal?.reason);
  plan.signal?.addEventListener('abort',cancel,{once:true});if(plan.signal?.aborted)cancel();
  const timer=setTimeout(()=>stop.abort(),Math.max(1,plan.expiresAt-Date.now()));
  const check=()=>{
    plan.revalidate();assertPrivateApproval({expiresAt:plan.expiresAt,signal:stop.signal});
    verifyWindowsPrivateRoot(plan.root,plan.boundary,['consult.initialized','consult.sqlite','writer.sqlite']);
    const identity=verifyOfficialExecutable(plan.executable),argv=p0Argv(plan.model);
    if(!Buffer.isBuffer(plan.input))throw Error('bootstrap input denied');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(plan.input);
    if(!text.isWellFormed()||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)||!Buffer.from(text,'utf8').equals(plan.input))throw Error('bootstrap input denied');
    if(identity.sha256!==plan.manifest.executableDigest||identity.version!==plan.manifest.executableVersion||hash(JSON.stringify(plan.executable))!==plan.manifest.executablePathDigest||
      hash(JSON.stringify(argv))!==plan.manifest.argvDigest||hash(JSON.stringify(P0_LIMITS))!==plan.manifest.limitsDigest||
      hash(plan.input)!==plan.manifest.inputDigest||plan.input.length>P0_LIMITS.input||plan.model!==plan.manifest.model||
      hash(JSON.stringify(plan.cwd))!==plan.manifest.cwdDigest||hash(JSON.stringify(plan.temp))!==plan.manifest.tempDigest||
      hash(JSON.stringify(plan.env))!==plan.manifest.environmentDigest||plan.env.TEMP!==plan.temp||plan.env.TMP!==plan.temp)throw Error('bootstrap manifest denied');
    if(reserved&&!plan.ledger.bootstrapRealBound(plan.binding,plan.attemptId,plan.manifest))throw Error('bootstrap authority denied');
    assertPrivateApproval({expiresAt:plan.expiresAt,signal:stop.signal});
  };
  try{
    check();if(!plan.ledger.bootstrapRealPrepared(plan.binding,plan.attemptId,plan.manifest))throw Error('bootstrap authority denied');
    if(!await confirmPrivateConsole(plan.expiresAt,plan.consoleOutput))throw Error('private console denied');check();
    if(!plan.ledger.bootstrapRealPrepared(plan.binding,plan.attemptId,plan.manifest))throw Error('bootstrap authority denied');
    migrationAttempted=true;plan.ledger.migrateBootstrap();reserved=true;check();
    if(!plan.ledger.bootstrapRealBound(plan.binding,plan.attemptId,plan.manifest))throw Error('bootstrap authority denied');
    const permit=plan.ledger.authorizeLaunch(plan.attemptId,plan.binding);plan.ledger.consumeLaunch(permit);check();
    creationAttempted=true;plan.onCreationAttempt();captured=await launch({executable:plan.executable,argv:p0Argv(plan.model),cwd:plan.cwd,env:plan.env,input:plan.input,
      stdoutLimit:P0_LIMITS.stdout,stderrLimit:P0_LIMITS.stderr,deadlineMs:P0_LIMITS.deadlineMs,cleanupMs:P0_LIMITS.cleanupMs,signal:stop.signal});
    if(!persistQuarantinedObservation(plan.ledger,plan.attemptId,captured))return Object.freeze({status:'unknown',durability:'failed',launchCount:1,
      remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
    const observation=makePrivateObservation(captured,{expiresAt:plan.expiresAt,signal:stop.signal,revalidate:check});
    deliverPrivateObservation(observation,{expiresAt:plan.expiresAt,signal:stop.signal},plan.consoleOutput);
    return Object.freeze({status:'unknown',durability:'recorded',launchCount:1,remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
  }catch{return Object.freeze({status:migrationAttempted||creationAttempted?'unknown':'blocked',durability:migrationAttempted?'unresolved':'approval_consumed',launchCount:creationAttempted?1:0,
    remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});}
  finally{clearTimeout(timer);plan.signal?.removeEventListener('abort',cancel);captured?.discard();try{plan.consoleOutput.close();}catch{}}
}

function officialBinding(record:any){
  return {taskId:'p0-'+record.attemptId,inputDigest:record.inputDigest,artifactDigest:null,resource:record.resourceDigest,
    authorityGeneration:record.authorityGeneration,executableDigest:record.executableDigest,model:record.model,argvDigest:record.argvDigest,
    // Preserve the exact complete operator record in the durable binding via
    // its digest, including route, identity evidence, scope and expiration.
    configurationDigest:hash(JSON.stringify({configuration:record.configurationDigest,approval:hash(JSON.stringify(record))})),
    limitsDigest:record.limitsDigest,disclosureDigest:record.disclosureDigest,
    recipient:'private-host',baseline:'3fe929710d669b75b480f221c9c8d98d7ae2d54f',worktree:record.privateRootDigest,reviewOf:null};
}
function officialRootBinding(record:any){return hash(JSON.stringify({root:record.privateRootDigest,resource:record.resourceDigest}));}

// Initializing a fresh domain is a separate human action. The operator must
// establish that no prior ledger is being replaced; absence of files alone
// cannot establish that fact. No provider process is created here.
export async function initializeStandaloneLedger(){
  const blocked=()=>Object.freeze({status:'blocked',reason:'host_initialization_denied'});
  if(process.platform!=='win32'||!process.stdin.isTTY||!process.stdout.isTTY)return blocked();
  let ledger:ConsultLedger|undefined;
  try{
    const initial=loadHostOperatorRecord(),{root,record}=initial;
    if(record.ledgerLifecycle!=='create')return blocked();
    resolveWindowsHostRoot('create');
    const rl=createInterface({input:process.stdin,output:process.stdout,terminal:true}),signal=AbortSignal.timeout(60000);
    let answer:string;try{answer=await rl.question('Confirm a new ledger only after checking that no previous ledger is being replaced. Type INITIALIZE NEW DCO LEDGER: ',{signal});}finally{rl.close();}
    if(answer!=='INITIALIZE NEW DCO LEDGER')return blocked();
    const revalidate=()=>{
      const next=loadHostOperatorRecord();
      if(next.root.toLowerCase()!==root.toLowerCase()||JSON.stringify(next.record)!==JSON.stringify(record))throw Error('initialization denied');
      resolveWindowsHostRoot('create');
    };
    revalidate();const binding=officialBinding(record),rootBinding=officialRootBinding(record),capability=Object.freeze({});
    realLedgerPlans.set(capability,{root,rootBinding,binding,attemptId:record.attemptId,lifecycle:'create',revalidate});
    ledger=new ConsultLedger(root,'create',{rootBinding,capacity:1,realCapability:capability});
    ledger.close();ledger=undefined;
    return Object.freeze({status:'initialized',providerLaunches:0});
  }catch{return blocked();}finally{try{ledger?.close();}catch{}}
}

// The public standalone entry takes no path, resource, model, authorization,
// executable, argument vector or environment from its caller. Only a trusted
// host's fixed private record can supply those choices. It is intentionally
// not registered as a DSH or model-facing tool.
export async function runStandaloneOfficial(){
  const blocked=()=>Object.freeze({status:'blocked',reason:'host_admission_denied',launchCount:0});
  if(process.platform!=='win32'||!process.stdin.isTTY||!process.stdout.isTTY)return blocked();
  let consoleOutput:ReturnType<typeof acquirePrivateConsole>|undefined,ledger:ConsultLedger|undefined,creationAttempted=false,intentAttempted=false,authorizationAttempted=false;
  let closeWatchers:(()=>void)|undefined,expiryTimer:ReturnType<typeof setTimeout>|undefined;
  const started=performance.now(),controller=new AbortController(),cancel=()=>cancelFirst(controller,'host_signal',started);
  try{
    const initial=loadHostOperatorRecord(),{root,record,folders}=initial;
    if(record.ledgerLifecycle!=='resume')return blocked();
    consoleOutput=acquirePrivateConsole(record.executionApproval==='approved');
    if(!await confirmPrivateConsole(record.expiresAt,consoleOutput))return blocked();
    resolveWindowsHostRoot('resume');
    const cwd=join(root,'work'),temp=join(root,'temp');
    const environment={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',USERPROFILE:folders.profile,APPDATA:folders.appData,
      LOCALAPPDATA:folders.localAppData,TEMP:temp,TMP:temp,PATH:'C:\\Windows\\System32;C:\\Windows'};
    const recordBytes=JSON.stringify(record),foldersBytes=JSON.stringify(folders);
    const revalidate=()=>{
      const next=loadHostOperatorRecord();
      if(next.root.toLowerCase()!==root.toLowerCase()||JSON.stringify(next.record)!==recordBytes||JSON.stringify(next.folders)!==foldersBytes)throw Error('host admission denied');
      resolveWindowsHostRoot('resume');verifyWindowsPrivateRoot(cwd,root,[]);verifyWindowsPrivateRoot(temp,root,[]);
      verifyOfficialExecutable(record.executablePath);if(readdirSync(cwd).length!==0)throw Error('host admission denied');
    };
    revalidate();if(readdirSync(cwd).length!==0)throw Error('host admission denied');
    const evidencePaths=(initial.configuration as {entries:{path:string}[]}).entries.map(x=>x.path);
    closeWatchers=watchHostEvidence([join(root,'approval.json'),join(root,'configuration.json'),...evidencePaths],controller,revalidate,started,record.expiresAt);
    expiryTimer=setTimeout(()=>cancelFirst(controller,'approval_expired',started),Math.max(1,record.expiresAt-Date.now()));
    const binding=officialBinding(record),rootBinding=officialRootBinding(record),ledgerCapability=Object.freeze({});
    realLedgerPlans.set(ledgerCapability,{root,rootBinding,binding,attemptId:record.attemptId,lifecycle:'resume',revalidate,continuation:record.continuation});
    ledger=new ConsultLedger(root,'resume',{rootBinding,capacity:1,realCapability:ledgerCapability});
    const capability=Object.freeze({});officialPlans.set(capability,{executable:record.executablePath,model:record.model,cwd,env:environment,
      signal:controller.signal,ledger,binding,attemptId:record.attemptId,expiresAt:record.expiresAt,revalidate,continuation:record.continuation,
      onIntentAttempt:()=>{intentAttempted=true;},onAuthorizationAttempt:()=>{authorizationAttempted=true;},onCreationAttempt:()=>{creationAttempted=true;}});
    process.on('SIGINT',cancel);process.on('SIGTERM',cancel);
    const result=await executeOfficialAttempt(capability);
    if(result.durability!=='recorded'||!('inspect' in result)||result.evidence.executionExit==='unknown'||result.evidence.reason!=='closed'){
      if('discard' in result)result.discard();
      return Object.freeze({status:'unknown',durability:result.durability,launchCount:creationAttempted?1:0,remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
    }
    deliverPrivateObservation(result,{expiresAt:record.expiresAt,signal:controller.signal},consoleOutput);
    return Object.freeze({status:'unknown',durability:'recorded',launchCount:1,remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
  }catch{return intentAttempted||authorizationAttempted||creationAttempted?Object.freeze({status:'unknown',durability:'unresolved',
    dispatch:creationAttempted?'possibly_sent':'not_started_locally',launchCount:creationAttempted?1:0,remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'}):blocked();}
  finally{
    process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);
    if(expiryTimer)clearTimeout(expiryTimer);try{closeWatchers?.();}catch{}
    try{ledger?.close();}catch{}try{consoleOutput?.close();}catch{}
  }
}

// Standalone trusted-host boundary; the fixed code-level interlock is checked
// before paths, credentials, records, a ledger, or a process are touched.
export async function runStandaloneBootstrap(){
  const blocked=()=>Object.freeze({status:'blocked',reason:'real_bootstrap_unavailable',launchCount:0});
  if(!REAL_BOOTSTRAP_ENABLED||process.platform!=='win32'||!process.stdin.isTTY||!process.stdout.isTTY)return blocked();
  let ledger:ConsultLedger|undefined,consoleOutput:ReturnType<typeof acquirePrivateConsole>|undefined,closeWatchers:(()=>void)|undefined,input:Buffer|undefined,approvalAttempted=false,creationAttempted=false;
  let outcome:any=blocked(),cleanupFailed=false;
  const controller=new AbortController(),started=performance.now(),cancel=()=>cancelFirst(controller,'host_signal',started);
  process.on('SIGINT',cancel);process.on('SIGTERM',cancel);
  try{
    const issued=issueHostBootstrapLedger(),p=issued.initial.record,initial=issued.initial;
    const revalidate=()=>{if(controller.signal.aborted)throw Error('bootstrap host denied');issued.revalidate();};
    revalidate();consoleOutput=acquirePrivateConsole(true);
    closeWatchers=watchHostEvidence([...initial.watchPaths,initial.cwd],controller,revalidate,started,p.decision.expiresAt);
    revalidate();ledger=new ConsultLedger(initial.root,'resume',{rootBinding:p.source.rootBinding,capacity:2,bootstrapRealCapability:issued.capability});
    revalidate();approvalAttempted=true;ledger.prepareBootstrapApproval();
    input=Buffer.from(initial.input,'utf8');const cap=Object.freeze({});
    officialBootstrapPlans.set(cap,{root:initial.root,boundary:initial.boundary,executable:p.executablePath,cwd:initial.cwd,temp:initial.temp,env:initial.env,input,
      model:p.manifest.model,ledger,binding:p.binding,manifest:p.manifest,attemptId:p.decision.newAttempt,expiresAt:p.decision.expiresAt,
      signal:controller.signal,revalidate,consoleOutput,onCreationAttempt:()=>{creationAttempted=true;}});
    outcome=await executeOfficialBootstrap(cap);
  }catch{outcome=approvalAttempted?Object.freeze({status:'unknown',durability:'unresolved',dispatch:creationAttempted?'possibly_sent':'not_started_locally',launchCount:creationAttempted?1:0,
    remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'}):blocked();}
  finally{process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);try{closeWatchers?.();}catch{cleanupFailed=true;}
    try{ledger?.close();}catch{cleanupFailed=true;}try{consoleOutput?.close();}catch{cleanupFailed=true;}try{input?.fill(0);}catch{cleanupFailed=true;}}
  if(cleanupFailed)return Object.freeze({status:'unknown',durability:'unresolved',cleanup:'unresolved',launchCount:outcome.launchCount??(creationAttempted?1:0),
    remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
  return outcome;
}
export async function executeFixtureAttempt(ledger:ConsultLedger,binding:any,input:string,options:FixtureOptions={},continuation?:unknown,fixtureAttemptId?:string){
  checkFixtureRequest(input,options);
  const revalidate=()=>{
    checkFixtureRequest(input,options);const actual=fixtureBindingData(options.mode??'normal',options.deadlineMs??5000);
    if(binding?.inputDigest!==hash(input)||binding?.resource!=='inert-resource'||binding?.model!=='inert-model'||
      Object.entries(actual).some(([key,value])=>binding?.[key]!==value))throw Error('fixture input denied');
  };
  if(continuation&&fixtureAttemptId!==undefined)throw Error('fixture attempt denied');
  return await executeAttempt(ledger,binding,revalidate,()=>runFixtureProcess(input,options),(continuation as any)?.newAttemptId??fixtureAttemptId,undefined,continuation,options.notAfter);
}

// Only a migrated disposable B1 fixture can use this entry. It reuses the
// pinned fixture creator, durable one-shot permit and private capture fence.
export async function executeBootstrapFixture(ledger:ConsultLedger,binding:any,input:string,id:string,signal?:AbortSignal){
  const revalidate=()=>{
    if(signal?.aborted||!(ledger instanceof ConsultLedger)||!ledger.bootstrapFixtureBound(binding,id)||binding.inputDigest!==hash(input)||
      Object.entries(fixtureBindingData('stderr',5000)).some(([key,value])=>binding[key]!==value))throw Error('bootstrap fixture denied');
    checkFixtureRequest(input,{mode:'stderr',deadlineMs:5000});
  };
  revalidate();const expiresAt=ledger.bootstrapFixtureExpiry(binding,id);
  const permit=ledger.authorizeLaunch(id,binding);ledger.consumeLaunch(permit);revalidate();
  let captured:any;
  try{captured=await runFixtureProcess(input,{mode:'stderr',deadlineMs:5000,notAfter:expiresAt,signal});}catch{return Object.freeze({status:'unknown',durability:'unresolved'});}
  if(!persistQuarantinedObservation(ledger,id,captured))return Object.freeze({status:'unknown',durability:'failed'});
  const observation=makePrivateObservation(captured,{expiresAt,signal,revalidate});
  return Object.freeze({status:'unknown',durability:'recorded',evidence:captured.evidence,inspect:observation.inspect,discard:observation.discard});
}

// Composed offline host: fixed fixture records, distinct capability, existing
// ledger and creator. Raw fixture bytes never leave this host function.
export async function runBootstrapFixtureHost(host:object){
  let ledger:ConsultLedger|undefined,closeWatchers:(()=>void)|undefined,result:any;
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const loaded=loadLegacyBootstrapFixture(host),record=loaded.record,expected=hash(JSON.stringify(record));
    const revalidate=()=>{if(controller.signal.aborted||hash(JSON.stringify(loadLegacyBootstrapFixture(host).record))!==expected)throw Error('fixture evidence changed');};
    closeWatchers=watchHostEvidence(['bootstrap-fixture.json','fixture-incident.md','fixture-observation.md'].map(x=>join(loaded.root,x)),controller,revalidate);
    timer=setTimeout(()=>controller.abort(),Math.max(1,record.decision.expiresAt-Date.now()));
    revalidate();ledger=new ConsultLedger(loaded.root,'resume',{rootBinding:loaded.rootBinding,capacity:2,bootstrapFixtureCapability:loaded.cap});
    revalidate();ledger.prepareBootstrapApproval();revalidate();ledger.migrateBootstrapFixture();revalidate();
    result=await executeBootstrapFixture(ledger,record.binding,record.input,record.decision.newAttempt,controller.signal);
    if(result.durability!=='recorded'||typeof result.inspect!=='function')return Object.freeze({status:'unknown',durability:result.durability});
    revalidate();const output=result.inspect();
    try{return Object.freeze({status:'unknown',durability:'recorded',stdoutBytes:output.stdout.length,stderrBytes:output.stderr.length});}
    finally{output.stdout.fill(0);output.stderr.fill(0);}
  }catch{throw Error('fixture host denied');}
  finally{if(timer)clearTimeout(timer);try{closeWatchers?.();}catch{}try{result?.discard?.();}catch{}try{ledger?.close();}catch{}}
}
