import {closeSync,existsSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join,parse,relative,resolve,sep} from 'node:path';
import {OfflineController} from '../run.ts';
import {createDcoProvider} from '../dsh/provider.ts';
import {SyntheticReleaseAuthority} from '../dsh/release.ts';
import {createDailyBackend} from '../providers/daily-backend.ts';
import {implementationDigest} from './code-integrity.ts';
import {buildDailyBundle,dailyContext,dailyPolicyTemplate,validateDailyBundle,validateDailyPolicy} from './daily-policy.ts';
import {resolveWindowsHostFolders,verifyWindowsPrivateRoot} from './windows-private-root.ts';
import {manualArgv} from './manual-manifest.ts';

const exact=(v:any,keys:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');

export type DailyDeps={verifyRoot?:boolean;now?:()=>number;argv?:readonly string[];env?:NodeJS.ProcessEnv;deadlineMs?:number;backend?:(plan:any)=>any};

export function dailyRoot(){
  const folders=resolveWindowsHostFolders();
  return join(folders.localAppData,'DCO','consult-private','daily');
}

function readBounded(path:string,max:number){
  const st=lstatSync(path);if(st.isSymbolicLink()||!st.isFile()||st.size<1||st.size>max)throw Error('file denied');
  return readFileSync(path,'utf8');
}
function writeNew(path:string,text:string){
  const fd=openSync(path,'wx');try{writeFileSync(fd,text,'utf8');fsyncSync(fd);}finally{closeSync(fd);}
}

export type DailyState={root:string;configured:boolean;policy?:any;policyDigest?:string;enabled:boolean;enabledState?:any;disabled:boolean};

export function loadDailyState(root:string,verifyRoot=true,now=Date.now()):DailyState{
  if(typeof root!=='string'||!isAbsolute(root)||resolve(root)!==root)throw Error('daily root denied');
  if(!existsSync(root))return Object.freeze({root,configured:false,enabled:false,disabled:true});
  const disabled=existsSync(join(root,'daily.disabled'));
  const policyPath=join(root,'policy.json');
  if(!existsSync(policyPath))return Object.freeze({root,configured:false,enabled:false,disabled});
  if(verifyRoot)verifyWindowsPrivateRoot(root,parse(root).root,['policy.json']);
  const raw=readBounded(policyPath,65536);
  let value:any;try{value=JSON.parse(raw);}catch{throw Error('daily policy denied');}
  const v=validateDailyPolicy(value,now);
  let enabled=false,enabledState:any=undefined;
  const enabledPath=join(root,'daily.enabled');
  if(existsSync(enabledPath)){
    const er=readBounded(enabledPath,4096);
    try{enabledState=JSON.parse(er);}catch{enabledState=undefined;}
    if(exact(enabledState,['version','policyDigest','enabledAt','expiresAt'])&&enabledState.version===1&&
      enabledState.policyDigest===v.policyDigest&&Number.isSafeInteger(enabledState.enabledAt)&&Number.isSafeInteger(enabledState.expiresAt)&&
      enabledState.enabledAt<=now&&now<enabledState.expiresAt)enabled=true;
  }
  return Object.freeze({root,configured:true,policy:v.policy,policyDigest:v.policyDigest,enabled,enabledState,disabled});
}

function contextFor(ctx:any,agent:any){return dailyContext(ctx,agent);}

function dailyEnvironment(){
  const allow=['SystemRoot','WINDIR','PATH','USERPROFILE','HOME','APPDATA','LOCALAPPDATA','TEMP','TMP','ProgramFiles','ProgramData'];
  const env:NodeJS.ProcessEnv={};
  for(const key of allow)if(typeof process.env[key]==='string')env[key]=process.env[key];
  return env;
}

function parseArgs(line:string){
  const tokens:string[]=[];let current='',quote='';
  for(const char of line){
    if(quote){if(char===quote)quote='';else current+=char;continue;}
    if(char==='"'||char==="'"){quote=char;continue;}
    if(/\s/.test(char)){if(current){tokens.push(current);current='';}continue;}
    current+=char;
  }
  if(quote)throw Error('unterminated quote');
  if(current)tokens.push(current);
  return tokens;
}

function readInputs(cwd:string,paths:string[]){
  const inputs:Record<string,string>={},realCwd=realpathSync(cwd);
  for(const item of paths){
    if(typeof item!=='string'||!item)throw Error('input denied');
    const abs=resolve(cwd,item),rel=relative(cwd,abs);
    if(!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw Error('input denied');
    const ref=rel.split(sep).join('/');
    if(Object.hasOwn(inputs,ref))continue;
    const st=lstatSync(abs);
    if(st.isSymbolicLink()||!st.isFile()||st.size<1||st.size>8192)throw Error('input denied');
    const real=realpathSync(abs),realRel=relative(realCwd,real);
    if(!realRel||realRel==='..'||realRel.startsWith('..'+sep)||isAbsolute(realRel))throw Error('input denied');
    const text=readFileSync(real,'utf8');
    if(!text.isWellFormed()||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))throw Error('input denied');
    inputs[ref]=text;
  }
  return inputs;
}

function outcomeText(code:string){
  const messages:Record<string,string>={
    disabled:'DCO daily is disabled. Install a current policy, then run /dco enable.',
    policy_missing:'No daily policy is installed. Use /dco policy validate <file> and /dco policy install <file>.',
    policy_stale:'The daily policy or its current enablement has expired. Revalidate it and run /dco enable again.',
    task_denied:'The task text is empty, too large, or not valid public-safe text.',
    input_denied:'An input file is missing, too large, non-text, or outside the working directory.',
    mode_denied:'Mode or tool scope is not supported by this Daily build.',
    session_mismatch:'The caller Agent/Session or current route no longer matches the approved scope.',
    record_conflict:'A prior unresolved or conflicting Daily attempt fences this request. Inspect status; do not retry automatically.',
    timeout:'The Claude process timed out. The attempt is retained as unknown; no automatic retry.',
    cancelled:'The consultation was cancelled. The attempt is retained as unknown; no automatic retry.',
    nonzero_exit:'The Claude process exited unsuccessfully. The attempt is retained as unknown; no automatic retry.',
    invalid_response:'Claude returned a response that does not satisfy the strict result envelope. No retry.',
    local_stop_unknown:'Local process closure was not observed. The attempt remains unresolved and blocks dispatch.',
    release_denied:'The result could not be published to the exact caller Session. The attempt is retained; no retry.',
    process_error:'The consultation failed before a verified result. The attempt is retained; no automatic retry.',
    not_configured:'No Daily policy or enablement is present. Daily is off.',
  };
  return 'DCO_DAILY_'+code.toUpperCase()+': '+(messages[code]??'The Daily operation did not complete.');
}

function parseConsult(tokens:string[],cwd:string){
  let mode='consult',toolScope='none',dryRun=false,taskParts:string[]=[],facts:string[]=[],accept:string[]=[],paths:string[]=[];
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i];
    if(token==='--mode'){mode=tokens[++i]??'';continue;}
    if(token==='--read'){toolScope='read';continue;}
    if(token==='--dry-run'){dryRun=true;continue;}
    if(token==='--input'){const value=tokens[++i];if(!value)throw Error('mode denied');paths.push(value);continue;}
    if(token==='--fact'){const value=tokens[++i];if(!value)throw Error('task denied');facts.push(value);continue;}
    if(token==='--accept'){const value=tokens[++i];if(!value)throw Error('task denied');accept.push(value);continue;}
    if(token.startsWith('--'))throw Error('mode denied');
    taskParts.push(token);
  }
  if(!['consult','review','solve','critique','investigate'].includes(mode))throw Error('mode denied');
  if(paths.length)toolScope='read';
  const task=taskParts.join(' ').trim();
  if(!task)throw Error('task denied');
  return {mode:mode as any,toolScope:toolScope as 'none'|'read',task,facts,acceptanceCriteria:accept,inputs:readInputs(cwd,paths),dryRun};
}

function persistRequest(root:string,bundle:any){
  const dir=join(root,'requests');
  if(existsSync(dir)){const st=lstatSync(dir);if(st.isSymbolicLink()||!st.isDirectory())throw Error('request root denied');}
  else mkdirSync(dir,{recursive:true});
  const path=join(dir,bundle.requestId+'.json');if(existsSync(path))throw Error('request conflict');
  writeNew(path,JSON.stringify(bundle));return path;
}

function buildPlan(policy:any,bundle:any,context:any,deps:DailyDeps,revalidate:()=>void){
  return {root:context.root,approval:bundle.approval,approvalJson:JSON.stringify(bundle.approval),
    executable:policy.executable,argv:deps.argv??manualArgv(policy.model),cwd:context.cwd,
    env:deps.env??dailyEnvironment(),stdoutLimit:65536,stderrLimit:16384,
    deadlineMs:deps.deadlineMs??Math.min(policy.maxDeadlineMs,60000),cleanupMs:1000,lastFailure:null,revalidate};
}

async function execute(ctx:any,agent:any,state:DailyState,bundle:any,context:any,deps:DailyDeps,signal:AbortSignal){
  const policy=state.policy;
  const revalidate=()=>{
    const now=(deps.now??Date.now)();
    if(now>=bundle.approval.expiresAt)throw Error('approval expired');
    if(implementationDigest()!==bundle.approval.implementationDigest)throw Error('implementation changed');
    const current=loadDailyState(state.root,deps.verifyRoot!==false,now);
    if(!current.configured||current.policyDigest!==bundle.approval.policyDigest||!current.enabled||current.disabled)throw Error('policy changed');
    const expected=contextFor(ctx,agent).config;
    if(expected!==context.config)throw Error('session context changed');
  };
  try{revalidate();}catch{return {status:'unknown',code:'session_mismatch'};}
  const plan=buildPlan(policy,bundle,{...context,root:state.root},deps,revalidate);
  const backend=deps.backend?deps.backend(plan):createDailyBackend(plan);
  const token=Symbol('daily-consult');
  const authority=new SyntheticReleaseAuthority({
    agent,session:agent.session,task:bundle.approval.taskId,
    route:{provider:policy.coordinatorProvider,model:policy.coordinatorModel},
    cwd:context.cwd,config:context.config,
    readCwd:()=>ctx.workingDirectory.get(agent.session),readConfig:()=>contextFor(ctx,agent).config,
    now:()=>Date.now(),releaseExpires:bundle.approval.expiresAt,executionExpires:bundle.approval.expiresAt,
    classification:'public-safe',
    expectedBinding:{taskId:bundle.controllerOptions.host.taskId,resourceId:bundle.controllerOptions.host.resourceId,
      provider:bundle.controllerOptions.host.provider,adapterVersion:bundle.controllerOptions.host.adapterVersion,
      purpose:bundle.controllerOptions.host.purpose,audience:bundle.controllerOptions.host.audience,
      classification:bundle.controllerOptions.host.classification,grantId:bundle.controllerOptions.grant.id,
      baseline:bundle.controllerOptions.host.baseline,inputHashes:bundle.controllerOptions.grant.inputHashes,generation:0},
    allowedTargets:['session-history','result-observer','coordinator'],pendingTtlMs:75000,trustedBackend:backend,
  });
  const controller=new OfflineController({...bundle.controllerOptions,trustedBackend:backend,clock:()=>Date.now()});
  const owned=createDcoProvider(()=>controller,{safeFailures:false});
  owned.bindParent(agent);owned.bindManagedAuthority(authority);
  let run:any;
  try{
    authority.admit({agent,session:agent.session,token,task:bundle.approval.taskId,signal});
    run=await owned.toolProvider.startManaged({parent:agent,signal,prompt:[{type:'text',text:JSON.stringify(bundle.plannedRequest)}]},authority,token);
    const result=await run.result;
    await run.dispose();
    if(result.stopReason!=='completed'){
      const code=signal.aborted?'cancelled':plan.lastFailure??(result.stopReason==='aborted'?'cancelled':'process_error');
      return {status:'unknown',code};
    }
    run.stage();
    const publication=authority.publish({agent,session:agent.session,token});
    const parsed=JSON.parse(publication.json);
    return {status:'completed',text:parsed.text,receipt:{attemptId:publication.receipt.attemptId,sha256:publication.receipt.sha256,bytes:publication.receipt.bytes}};
  }catch(error){
    if(signal.aborted)return {status:'unknown',code:'cancelled'};
    return {status:'unknown',code:plan.lastFailure??'release_denied'};
  }finally{
    try{authority.dispose();}catch{}
  }
}

export async function handleDailyCommand({ctx,agent,line,signal,root=dailyRoot(),deps={}}:{ctx:any;agent:any;line:string;signal:AbortSignal;root?:string;deps?:DailyDeps}){
  if(!ctx||!agent?.session||typeof line!=='string'||!signal)throw Error('daily command denied');
  const tokens=parseArgs(line);
  const sub=tokens[0]??'status';
  const now=(deps.now??Date.now)();
  try{
    if(sub==='status'){
      let state:DailyState;try{state=loadDailyState(root,deps.verifyRoot!==false,now);}catch{return {kind:'error' as const,text:outcomeText('policy_stale')};}
      if(!state.configured)return {kind:'success' as const,text:'DCO daily: off (no policy).'};
      return {kind:'success' as const,text:'DCO daily: '+(state.disabled?'disabled marker present':state.enabled?'enabled until '+new Date(state.enabledState.expiresAt).toISOString():'off; run /dco enable')+'\npolicy: '+state.policyDigest};
    }
    if(sub==='disable'){
      if(!existsSync(root))throw Error('root denied');
      const marker=join(root,'daily.disabled');if(!existsSync(marker))writeNew(marker,'disabled');
      return {kind:'success' as const,text:'DCO daily disabled. Future /dco consult calls are fenced.'};
    }
    if(sub==='enable'){
      const state=loadDailyState(root,deps.verifyRoot!==false,now);
      if(!state.configured||!state.policy)return {kind:'error' as const,text:outcomeText('policy_missing')};
      const expiresAt=Math.min(state.policy.expiresAt,now+3600000);
      if(now>=expiresAt)return {kind:'error' as const,text:outcomeText('policy_stale')};
      writeFileSync(join(root,'daily.enabled'),JSON.stringify({version:1,policyDigest:state.policyDigest,enabledAt:now,expiresAt}),'utf8');
      const marker=join(root,'daily.disabled');if(existsSync(marker))unlinkSync(marker);
      return {kind:'success' as const,text:'DCO daily enabled until '+new Date(expiresAt).toISOString()+' under policy '+state.policyDigest+'.'};
    }
    if(sub==='policy'){
      const action=tokens[1]??'template';
      if(action==='template')return {kind:'success' as const,text:JSON.stringify(dailyPolicyTemplate(now),null,2)};
      if(!['validate','install'].includes(action)||!tokens[2])return {kind:'error' as const,text:'usage: /dco policy template | validate <file> | install <file>'};
      const path=resolve(tokens[2]);const raw=readBounded(path,65536);let value:any;
      try{value=JSON.parse(raw);}catch{return {kind:'error' as const,text:outcomeText('policy_stale')};}
      const v=validateDailyPolicy(value,now);
      if(action==='validate')return {kind:'success' as const,text:'DCO policy valid. digest='+v.policyDigest};
      if(!existsSync(root))return {kind:'error' as const,text:outcomeText('policy_missing')};
      if(deps.verifyRoot!==false)verifyWindowsPrivateRoot(root,parse(root).root,[]);
      if(existsSync(join(root,'policy.json')))return {kind:'error' as const,text:'DCO policy already installed; refuse to overwrite.'};
      writeNew(join(root,'policy.json'),JSON.stringify(v.policy));return {kind:'success' as const,text:'DCO policy installed. digest='+v.policyDigest};
    }
    if(sub!=='consult')return {kind:'error' as const,text:'usage: /dco consult [--mode review] [--read] [--input <file>] <task> | status | enable | disable | policy ...'};
    let state:DailyState;
    try{state=loadDailyState(root,deps.verifyRoot!==false,now);}catch{return {kind:'error' as const,text:outcomeText('policy_stale')};}
    if(!state.configured)return {kind:'error' as const,text:outcomeText('policy_missing')};
    if(state.disabled||!state.enabled)return {kind:'error' as const,text:outcomeText(state.disabled?'disabled':'not_configured')};
    let parsed:any;
    try{parsed=parseConsult(tokens.slice(1),ctx.workingDirectory.get(agent.session));}
    catch(error){const message=String((error as Error)?.message??'');return {kind:'error' as const,text:outcomeText(message.includes('input')?'input_denied':message.includes('mode')?'mode_denied':'task_denied')};}
    let context:any;
    try{context=dailyContext(ctx,agent);}catch{return {kind:'error' as const,text:outcomeText('session_mismatch')};}
    if(context.selection.provider!==state.policy.coordinatorProvider||context.selection.model!==state.policy.coordinatorModel)
      return {kind:'error' as const,text:outcomeText('session_mismatch')};
    let built:any;try{built=buildDailyBundle(state.policy,parsed,context,now);}catch{return {kind:'error' as const,text:outcomeText('task_denied')};}
    const bundle=built.bundle;
    try{validateDailyBundle(bundle,state.policy,context,now);}catch{return {kind:'error' as const,text:outcomeText('session_mismatch')};}
    if(parsed.dryRun){
      return {kind:'success' as const,text:['DCO consult preview (no dispatch).','task: '+parsed.task,
        'mode: '+parsed.mode+' | tools: '+parsed.toolScope+' | model: '+state.policy.model,
        'inputs: '+(Object.keys(parsed.inputs).join(', ')||'none'),
        'deadline: '+new Date(bundle.approval.expiresAt).toISOString(),
        'policy: '+bundle.approval.policyDigest.slice(0,12)+'...',
        'request: '+bundle.requestId].join('\n')};
    }
    persistRequest(root,bundle);
    const result=await execute(ctx,agent,state,bundle,context,deps,signal);
    if(result.status!=='completed')return {kind:'error' as const,text:outcomeText(result.code??'process_error')};
    const receipt=result.receipt??{};
    return {kind:'success' as const,text:result.text+'\n\n--- DCO receipt ---\nstatus: completed\nattempt: '+String(receipt.attemptId??'')+'\nsha256: '+String(receipt.sha256??'')+'\nusage/billing/remote effects: unknown'};
  }catch{
    return {kind:'error' as const,text:outcomeText('process_error')};
  }
}
