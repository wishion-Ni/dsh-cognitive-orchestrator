import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,realpathSync,openSync,readSync,closeSync} from 'node:fs';
import {basename,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureConsultProcess} from './capture.ts';
import {p0Argv,p0Input,P0_LIMITS} from './p0-manifest.ts';
import type {ConsultLedger} from './ledger.ts';

// No executable, command line or environment can be supplied by a request to
// either public entry point. Official plans are capabilities held exclusively
// by the host; fixture identity never creates an official capability.
type OfficialPlan={executable:string;model:string;cwd:string;env:NodeJS.ProcessEnv;signal?:AbortSignal;
  ledger:ConsultLedger;binding:any;attemptId:string;revalidate:()=>void};
const officialPlans=new WeakMap<object,OfficialPlan>();
type RealLedgerPlan={root:string;rootBinding:string;binding:any;attemptId:string;revalidate:()=>void};
const realLedgerPlans=new WeakMap<object,RealLedgerPlan>();
// This map has no issuer yet. A future private host loader must validate the
// actual resource, configuration and operator decision before issuing either
// this ledger capability or the separate one-shot process capability.
export function realLedgerPolicy(capability:object,root:string){
  const plan=realLedgerPlans.get(capability);
  if(!plan||plan.binding?.resource==='inert-resource'||plan.binding?.model==='inert-model'||
    resolve(root).toLowerCase()!==resolve(plan.root).toLowerCase())throw Error('real ledger denied');
  return Object.freeze({rootBinding:plan.rootBinding,capacity:1,authorize:(binding:any,action:string,evidence:any)=>{
    if(!['intent','launch'].includes(action)||JSON.stringify(binding)!==JSON.stringify(plan.binding)||evidence?.attemptId!==plan.attemptId||
      (action==='intent'&&evidence?.allocation!==1))return false;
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
const fixtureEnv=()=>({SystemRoot:process.env.SystemRoot??'C:\\Windows',WINDIR:process.env.WINDIR??'C:\\Windows'});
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
  const pending=captureConsultProcess(child,{stdoutLimit:plan.stdoutLimit,stderrLimit:plan.stderrLimit,deadlineMs:plan.deadlineMs,
    cleanupMs:plan.cleanupMs,signal:plan.signal,authorize:()=>true});
  child.stdin!.end(plan.input);
  return await pending;
}

// Official capability creation is intentionally not exported. The host
// admission implementation must populate this map only after its checks and
// the ledger's irreversible launch authorization. Until then every real call
// is denied before process creation.
async function runOfficialProcess(plan:OfficialPlan){
  return await launch({executable:plan.executable,argv:p0Argv(plan.model),cwd:plan.cwd,env:plan.env,input:p0Input(),
    stdoutLimit:P0_LIMITS.stdout,stderrLimit:P0_LIMITS.stderr,deadlineMs:P0_LIMITS.deadlineMs,cleanupMs:P0_LIMITS.cleanupMs,signal:plan.signal});
}

export function checkFixtureIdentity(){
  if(process.release.name!=='node'||!/^node(?:\.exe)?$/i.test(basename(process.execPath))||lstatSync(fixture).isSymbolicLink()||
    hash(readFileSync(fixture,'utf8').replace(/\r\n/g,'\n'))!==fixtureHash)throw Error('fixture identity');
  realpathSync(process.execPath);
}
type FixtureOptions={mode?:'normal'|'stderr'|'hang'|'overflow-out'|'overflow-err';deadlineMs?:number;signal?:AbortSignal};
function checkFixtureRequest(input:string,options:FixtureOptions){
  const mode=options.mode??'normal',deadlineMs=options.deadlineMs??5000;
  if(typeof input!=='string'||!input.isWellFormed()||Buffer.byteLength(input)>8192||!['normal','stderr','hang','overflow-out','overflow-err'].includes(mode)||
    !Number.isSafeInteger(deadlineMs)||deadlineMs<1||deadlineMs>5000||options.signal?.aborted)throw Error('fixture input denied');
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
async function executeAttempt(ledger:ConsultLedger,binding:any,revalidate:()=>void,create:()=>Promise<any>,attemptId?:string){
  revalidate();const attempt=ledger.begin(binding,1,attemptId);revalidate();
  const permit=ledger.authorizeLaunch(attempt,binding);ledger.consumeLaunch(permit);
  try{return {attempt,capture:await create()};}catch{return {attempt,capture:null};}
}
// This entry requires an opaque host-created capability bound to its own
// ledger and manifest. Supplying a fixture callback or fabricated object
// cannot create the capability. The authority issuer is not yet implemented.
export async function executeOfficialAttempt(capability:object){
  const plan=officialPlans.get(capability);if(!plan)throw Error('official launch denied');
  officialPlans.delete(capability);
  const execution=await executeAttempt(plan.ledger,plan.binding,plan.revalidate,()=>runOfficialProcess(plan),plan.attemptId);
  if(!execution.capture)return Object.freeze({status:'unknown',durability:'unresolved',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
  const captured=execution.capture,observed=captured.evidence;
  try{
    plan.ledger.observe(execution.attempt,{localClosure:observed.localClosure,outcome:'unknown',resultDigest:null,
      spawnObserved:observed.spawnObserved,exitObserved:observed.exitObserved,closeObserved:observed.closeObserved,
      exitCode:observed.exitCode,signal:observed.signal,reason:observed.reason});
  }catch{
    captured.discard();return Object.freeze({status:'unknown',durability:'failed',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
  }
  // This one-shot handle is host-private; no result or release is created.
  return Object.freeze({status:'unknown',durability:'recorded',evidence:observed,inspect:()=>captured.inspect(),discard:()=>captured.discard(),
    remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
}
export async function executeFixtureAttempt(ledger:ConsultLedger,binding:any,input:string,options:FixtureOptions={}){
  checkFixtureRequest(input,options);
  const revalidate=()=>{
    checkFixtureRequest(input,options);const actual=fixtureBindingData(options.mode??'normal',options.deadlineMs??5000);
    if(binding?.inputDigest!==hash(input)||binding?.resource!=='inert-resource'||binding?.model!=='inert-model'||
      Object.entries(actual).some(([key,value])=>binding?.[key]!==value))throw Error('fixture input denied');
  };
  return await executeAttempt(ledger,binding,revalidate,()=>runFixtureProcess(input,options));
}
