import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {basename} from 'node:path';
import {performance} from 'node:perf_hooks';
import {captureConsultProcess} from '../consult/capture.ts';
import {cancelFirst} from '../consult/cancellation.ts';
import {loadFixedManualHost} from '../consult/manual-host.ts';
import {ManualAttemptRecord} from '../consult/manual-record.ts';
import {parseOfficialManualResponse,inspectResponseFraming,supportsObservedFraming} from './manual-response.ts';

// This is a code-level interlock, not a configuration switch. Changing it
// requires separate reviewed implementation and explicit live authorization.
// Manual-only activation candidate; the retained disable fence and all host gates remain mandatory.
export const REAL_MANUAL_ENABLED=true;
// Review-required observation-only candidate; current evidence and explicit operator authorization remain mandatory.
export const REAL_OBSERVATION_ENABLED=true;
export function realModeEnabled(mode:unknown){return mode==='observation'?REAL_OBSERVATION_ENABLED:mode==='manual'?REAL_MANUAL_ENABLED:false;}
export const MANUAL_PROCESS_DEADLINE_MS=60000;
export const MANUAL_PROCESS_CLEANUP_MS=1000;
// Includes bounded synchronous host revalidation before/after the 60s child.
export const MANUAL_PUBLICATION_TTL_MS=300000;
const fixture=fileURLToPath(new URL('../../tests/fixtures/claude-synthetic.cjs',import.meta.url));
const fixtureHash='9c0eee0d9097f72f1074301dc597b3f3f15281bbac82facaa085a0d32988355b';
const officialPlans=new WeakMap<object,any>();
type Plan={executable:string;argv:readonly string[];cwd:string;env:NodeJS.ProcessEnv;input:Buffer;
 stdoutLimit:number;stderrLimit:number;deadlineMs:number;cleanupMs:number;signal?:AbortSignal};

// Adapted from the reviewed PR #7 shared launch primitive. The plan is never
// supplied by dco_delegate or by model text; launch itself is module-private.
async function launch(plan:Plan){
 const child=spawn(plan.executable,[...plan.argv],{shell:false,cwd:plan.cwd,env:plan.env,windowsHide:true,stdio:['pipe','pipe','pipe']});
 const started=performance.now(),stop=new AbortController(),cancel=()=>stop.abort(plan.signal?.reason);
 let pending:ReturnType<typeof captureConsultProcess>;
 plan.signal?.addEventListener('abort',cancel,{once:true});if(plan.signal?.aborted)cancel();
 try{
  try{pending=captureConsultProcess(child,{stdoutLimit:plan.stdoutLimit,stderrLimit:plan.stderrLimit,
   deadlineMs:plan.deadlineMs,cleanupMs:plan.cleanupMs,signal:stop.signal,authorize:()=>true});}
  catch{
   child.on('error',()=>{});try{child.kill();}catch{}child.stdin?.destroy();child.stdout?.destroy();child.stderr?.destroy();
   throw Error('capture unavailable');
  }
  try{child.stdin!.end(plan.input);}catch{cancelFirst(stop,'stdin_failure',started,'unknown','unknown','process');}
  return await pending;
 }finally{plan.signal?.removeEventListener('abort',cancel);}
}

// Trusted host issuance uses a fixed known-folder root and exact approved
// manifest. Each disabled mode is rejected before host paths or evidence are inspected.
function issueOfficialCapability(mode:'manual'|'observation'){
 if(!realModeEnabled(mode))throw Error('real manual consultation disabled');
 const initial=loadFixedManualHost(mode),approval=initial.record,capability=Object.freeze({});
 const revalidate=()=>{
  const current=loadFixedManualHost(mode);
  if(current.recordDigest!==initial.recordDigest||current.configurationDigest!==initial.configurationDigest||
    current.root.toLowerCase()!==initial.root.toLowerCase()||Date.now()>=approval.expiresAt)throw Error('manual authorization changed');
 };
 officialPlans.set(capability,{initial,approval,revalidate,used:false,mode});
 return capability;
}

export function issueOfficialManualCapability(){return issueOfficialCapability('manual');}
export function issueOfficialObservationCapability(){return issueOfficialCapability('observation');}

export function officialManualBinding(capability:object){
 if(!REAL_MANUAL_ENABLED)throw Error('real manual consultation disabled');
 const p=officialPlans.get(capability);if(!p||p.used||p.mode!=='manual')throw Error('official manual capability unavailable');
 return Object.freeze({resourceDigest:p.approval.resourceDigest,grantDigest:p.approval.grantDigest,grantId:p.approval.grantId,
  taskId:p.approval.taskId,inputDigest:p.approval.inputDigest,expiresAt:p.approval.expiresAt,
  sessionDigest:p.approval.sessionDigest,dshConfigDigest:p.approval.dshConfigDigest,
  coordinatorProvider:p.approval.coordinatorProvider,coordinatorModel:p.approval.coordinatorModel});
}
export function revalidateOfficialManual(capability:object){
 if(!REAL_MANUAL_ENABLED)throw Error('real manual consultation disabled');
 const p=officialPlans.get(capability);if(!p)throw Error('official manual capability unavailable');
 p.revalidate();
}
// Module-private launch is reached only after durable intent and revalidation.
async function runOfficialExecution(mode:'manual'|'observation',capability:object,input:string,signal?:AbortSignal,attemptId?:string,revalidateCore?:()=>void){
 if(!realModeEnabled(mode))throw Error('real manual consultation disabled');
 const p=officialPlans.get(capability);
 if(!p||p.mode!==mode||p.used||typeof input!=='string'||!input.isWellFormed()||Buffer.byteLength(input)>8192||
  createHash('sha256').update(input,'utf8').digest('hex')!==p.approval.inputDigest)throw Error('official manual capability unavailable');
 if(typeof attemptId!=='string'||!/^[a-f0-9-]{36}$/.test(attemptId)||typeof revalidateCore!=='function')throw Error('manual attempt denied');
 p.used=true;let record:ManualAttemptRecord|undefined,captured:any,started=false,intentAttempted=false,observationAttempted=false,cleanupFailed=false;
 let output:any=Object.freeze({status:'disabled',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
 const binding={taskDigest:p.approval.inputDigest,resourceDigest:p.approval.resourceDigest,grantDigest:p.approval.grantDigest,authorizationDigest:p.initial.recordDigest,allocationDigest:p.approval.allocationDigest,purpose:mode,executableDigest:p.approval.executableDigest,attemptId};
 const inputBytes=Buffer.from(input,'utf8');
 const expiryAbort=new AbortController(),onAbort=()=>expiryAbort.abort();
 signal?.addEventListener('abort',onAbort,{once:true});if(signal?.aborted)onAbort();
 const expiryTimer=setTimeout(()=>expiryAbort.abort(),Math.max(0,p.approval.expiresAt-Date.now()));
 try{
  p.revalidate();record=new ManualAttemptRecord(p.initial.root,'open');
  intentAttempted=true;record.begin(binding);p.revalidate();revalidateCore();
  await new Promise<void>(resolve=>setImmediate(resolve));
  if(expiryAbort.signal.aborted||Date.now()>=p.approval.expiresAt)throw Error('manual launch denied');
  p.revalidate();revalidateCore();
  started=true;
  captured=await launch({executable:p.approval.executable,argv:p.initial.argv,cwd:p.initial.cwd,env:p.initial.env,
   input:inputBytes,stdoutLimit:65536,stderrLimit:16384,deadlineMs:MANUAL_PROCESS_DEADLINE_MS,cleanupMs:MANUAL_PROCESS_CLEANUP_MS,signal:expiryAbort.signal});
  if(captured.evidence.executionExit!=='successful'){
   observationAttempted=true;record.observe(binding,null,captured.evidence.localClosure);captured.discard();
   output=Object.freeze({status:'unknown_in_flight',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
  }else{
   const bytes=captured.inspect();
   try{
    if(mode==='observation'){
     const framing=inspectResponseFraming(bytes.stdout),resultDigest=createHash('sha256').update(bytes.stdout).digest('hex');
     observationAttempted=true;record.observe(binding,resultDigest,captured.evidence.localClosure,supportsObservedFraming(bytes.stdout)?'object':'invalid');p.revalidate();revalidateCore();
     if(expiryAbort.signal.aborted||Date.now()>=p.approval.expiresAt)throw Error('private observation denied');
     output=Object.freeze({status:'observed',framing,resultDigest,attemptId:binding.attemptId,
      remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
    }else{
     const parsed=parseOfficialManualResponse(bytes.stdout,65536);
     const resultDigest=createHash('sha256').update(parsed.candidate,'utf8').digest('hex');
     observationAttempted=true;record.observe(binding,resultDigest,captured.evidence.localClosure);p.revalidate();revalidateCore();
     if(expiryAbort.signal.aborted||Date.now()>=p.approval.expiresAt)throw Error('manual observation denied');
     output=Object.freeze({status:'completed',candidate:parsed.candidate,resultDigest,attemptId:binding.attemptId,
      remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown',compatibility:'unverified'});
    }
   }finally{bytes.stdout.fill(0);bytes.stderr.fill(0);}
  }
 }catch{
  // Preserve an already observed close after malformed output, but never
  // repeat a failed or ambiguous persistence transition.
  if(record&&captured&&!observationAttempted){observationAttempted=true;try{record.observe(binding,null,captured.evidence.localClosure);}catch{}}
  output=Object.freeze({status:intentAttempted?'unknown_in_flight':'disabled',dispatch:started?'possibly_sent':'not_started_locally',
   remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
 }finally{
  try{captured?.discard();}catch{cleanupFailed=true;}
  try{record?.close();}catch{cleanupFailed=true;}
  clearTimeout(expiryTimer);signal?.removeEventListener('abort',onAbort);inputBytes.fill(0);
 }
 if(cleanupFailed)return Object.freeze({status:'unknown_in_flight',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
 return output;
}
export function runOfficialManualProcess(capability:object,input:string,signal?:AbortSignal,attemptId?:string,revalidateCore?:()=>void){
 return runOfficialExecution('manual',capability,input,signal,attemptId,revalidateCore);
}
// Observation returns structural metadata only to a trusted private operator;
// it does not produce a candidate or enter the DSH managed release path.
export function runOfficialObservation(capability:object,input:string,signal?:AbortSignal,attemptId?:string){
 return runOfficialExecution('observation',capability,input,signal,attemptId,()=>{});
}
// Fixed inert fixture uses the identical spawn/capture path. It cannot select
// another executable, working directory, environment, argv or process script.
export async function runInertManualProcess(input:string,mode:'normal'|'hang'|'exit-nonzero'|'invalid-utf8'='normal',signal?:AbortSignal,deadlineMs=5000){
 if(!['normal','hang','exit-nonzero','invalid-utf8'].includes(mode)||typeof input!=='string'||!input.isWellFormed()||
  Buffer.byteLength(input,'utf8')>8192||!Number.isSafeInteger(deadlineMs)||deadlineMs<1||deadlineMs>5000||signal?.aborted)throw Error('inert input denied');
 const host=process.release.name==='node'&&/^node(?:\.exe)?$/i.test(basename(process.execPath));
 const guarded=process.release.name==='node'&&!!process.versions.electron&&basename(process.execPath)==='DeepSeek Harness.exe'&&
  process.env.ELECTRON_RUN_AS_NODE==='1'&&(globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild===true;
 if((!host&&!guarded)||lstatSync(fixture).isSymbolicLink()||createHash('sha256').update(readFileSync(fixture,'utf8').replace(/\r\n/g,'\n')).digest('hex')!==fixtureHash)
  throw Error('inert fixture denied');
 realpathSync(process.execPath);
 const cwd=realpathSync(fileURLToPath(new URL('../..',import.meta.url)));
 return launch({executable:process.execPath,argv:[fixture,mode],cwd,
  env:{SystemRoot:process.env.SystemRoot??'C:\\Windows',WINDIR:process.env.WINDIR??'C:\\Windows',...(guarded?{ELECTRON_RUN_AS_NODE:'1'}:{})},
  input:Buffer.from(input,'utf8'),stdoutLimit:65536,stderrLimit:16384,deadlineMs,cleanupMs:1000,signal});
}
