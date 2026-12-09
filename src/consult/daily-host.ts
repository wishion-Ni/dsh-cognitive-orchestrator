import {createHash,randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {closeSync,existsSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join,parse,resolve} from 'node:path';
import {canonical} from '../contracts.ts';
import {OfflineController} from '../run.ts';
import {createDcoProvider} from '../dsh/provider.ts';
import {SyntheticReleaseAuthority} from '../dsh/release.ts';
import {createDailyBackend} from '../providers/daily-backend.ts';
import {implementationDigest} from './code-integrity.ts';
import {DAILY_APPROVAL_WINDOW_MS,DAILY_PROCESS_DEADLINE_MS,buildDailyBundle,dailyContext,dailyPolicyTemplate,validateDailyBundle,validateDailyPolicy} from './daily-policy.ts';
import {manualExecutionEnvironment,manualEnvironmentDigest,verifyConfigurationEvidence} from './config-evidence.ts';
import {ManualAttemptRecord,inspectManualAttempts} from './manual-record.ts';
import {manualArgv} from './manual-manifest.ts';
import {verifyExecutable as verifyManualExecutable} from './manual-host.ts';
import {resolveWindowsHostFolders,verifyDailyPrivateRoot,verifyWindowsPrivateRoot} from './windows-private-root.ts';
import {EXPERT_AUTHORITY_FILE,EXPERT_REVOKED_FILE,authorityContinuityFailures,deriveExpertPolicy,readExpertAuthority,removeExpertAuthority,authorityFromPolicy} from './expert-availability.ts';
import {observeConsultation} from '../telemetry/current.ts';

const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const exact=(v:any,keys:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');

export type DailyOptions={
  verifyRoot?:boolean;
  folders?:any;
  ledgerRoot?:string;
  verifyExecutable?:()=>void;
  verifyConfiguration?:()=>void;
  inspectLedger?:boolean;
  now?:number;
  transitionFault?:(stage:string)=>void;
};
export type DailyDeps=DailyOptions&{argv?:readonly string[];env?:NodeJS.ProcessEnv;cwd?:string;deadlineMs?:number;backend?:(plan:any)=>any};

export function canonicalConsultRoot(folders=resolveWindowsHostFolders()){
  return join(folders.localAppData,'DCO','consult-private');
}
export function dailyRoot(){
  return join(canonicalConsultRoot(),'daily');
}

function readBounded(path:string,max:number){
  const st=lstatSync(path);if(st.isSymbolicLink()||!st.isFile()||st.size<1||st.size>max)throw Error('file denied');
  return readFileSync(path,'utf8');
}
function writeNew(path:string,text:string){
  const fd=openSync(path,'wx');try{writeFileSync(fd,text,'utf8');fsyncSync(fd);}finally{closeSync(fd);}
}
function depsFault(options:DailyOptions,stage:string){options.transitionFault?.(stage);}

export type DailyConsultInput={task:string;mode:'consult'|'review'|'solve'|'critique'|'investigate';dryRun:boolean;origin?:'daily'|'cooperative'};
export type DailyState={
  root:string;ledgerRoot:string;folders:any;cwd:string;temp:string;env:NodeJS.ProcessEnv;
  configured:boolean;policy?:any;policyDigest?:string;policyRaw?:string;enabled:boolean;enabledState?:any;disabled:boolean;
  authorizationMode?:'persistent'|'legacy'|'none';authorityGeneration?:string;
};

export function dailyConsultApplicability(ctx:any,agent:any,state:DailyState,context:any,input:DailyConsultInput,callId:string){
  return sha(canonical({callId,agent:agent.session.id,session:agent.session.id,policyDigest:state.policyDigest,
    authorityMode:state.authorizationMode??'none',authorityGeneration:state.authorityGeneration??null,
    policyImplementation:state.policy.implementationDigest,task:input.task,mode:input.mode,
    route:context.selection,context:context.config,cwd:context.cwd,enabled:state.enabled,disabled:state.disabled}));
}

function foldersFor(options:DailyOptions){return options.folders??resolveWindowsHostFolders();}

export function loadDailyState(root:string,options:DailyOptions={}):DailyState{
  if(typeof root!=='string'||!isAbsolute(root)||resolve(root)!==root)throw Error('daily root denied');
  const folders=foldersFor(options),ledgerRoot=options.ledgerRoot??canonicalConsultRoot(folders);
  const {cwd,temp,env}=manualExecutionEnvironment(folders);
  if(!existsSync(root))return Object.freeze({root,ledgerRoot,folders,cwd,temp,env,configured:false,enabled:false,disabled:true});
  const revoked=existsSync(join(root,EXPERT_REVOKED_FILE)),disabled=existsSync(join(root,'daily.disabled'))||revoked,policyPath=join(root,'policy.json');
  if(!existsSync(policyPath))return Object.freeze({root,ledgerRoot,folders,cwd,temp,env,configured:false,enabled:false,disabled});
  const authorityPath=join(root,EXPERT_AUTHORITY_FILE),hasAuthority=existsSync(authorityPath);
  const required=['policy.json'];if(existsSync(join(root,'daily.enabled')))required.push('daily.enabled');if(disabled)required.push('daily.disabled');if(revoked)required.push(EXPERT_REVOKED_FILE);if(hasAuthority)required.push(EXPERT_AUTHORITY_FILE);
  if(options.verifyRoot!==false)verifyDailyPrivateRoot(root,parse(root).root,required);
  const raw=readBounded(policyPath,65536);
  let value:any;try{value=JSON.parse(raw);}catch{throw Error('daily policy denied');}
  const now=options.now??Date.now();
  if(disabled){
    const historical=validateDailyPolicy(value,now,{historical:true});
    return Object.freeze({root,ledgerRoot,folders,cwd,temp,env,configured:true,policy:historical.policy,
      policyDigest:historical.policyDigest,policyRaw:raw,enabled:false,disabled:true,authorizationMode:'none'});
  }
  const authority=hasAuthority?readExpertAuthority(root):null;
  if(authority){
    const historical=validateDailyPolicy(value,now,{historical:true});
    if(historical.policy.implementationDigest!==implementationDigest())throw Error('daily implementation denied');
    if(historical.policy.environmentDigest!==manualEnvironmentDigest(cwd,env))throw Error('daily environment denied');
    const failures=authorityContinuityFailures(authority,historical.policy,historical.policyDigest,now);
    if(failures.length)throw Error('expert authority continuity: '+failures.join(','));
    const derived=deriveExpertPolicy(historical.policy,now);
    return Object.freeze({root,ledgerRoot,folders,cwd,temp,env,configured:true,policy:derived.policy,
      policyDigest:historical.policyDigest,policyRaw:raw,enabled:true,
      enabledState:{version:1,policyDigest:derived.policyDigest,enabledAt:now,expiresAt:derived.expiresAt},disabled:false,
      authorizationMode:'persistent',authorityGeneration:authority.generation});
  }
  const v=validateDailyPolicy(value,now);
  if(v.policy.environmentDigest!==manualEnvironmentDigest(cwd,env))throw Error('daily environment denied');
  let enabled=false,enabledState:any=undefined;
  const enabledPath=join(root,'daily.enabled');
  if(existsSync(enabledPath)){
    const er=readBounded(enabledPath,4096);
    try{enabledState=JSON.parse(er);}catch{enabledState=undefined;}
    if(exact(enabledState,['version','policyDigest','enabledAt','expiresAt'])&&enabledState.version===1&&
      enabledState.policyDigest===v.policyDigest&&Number.isSafeInteger(enabledState.enabledAt)&&Number.isSafeInteger(enabledState.expiresAt)&&
      enabledState.enabledAt<=now&&now<enabledState.expiresAt&&enabledState.expiresAt<=v.policy.expiresAt)enabled=true;
  }
  return Object.freeze({root,ledgerRoot,folders,cwd,temp,env,configured:true,policy:v.policy,policyDigest:v.policyDigest,
    policyRaw:raw,enabled,enabledState,disabled,authorizationMode:'legacy'});
}

function verifyHostPolicy(state:DailyState,options:DailyOptions={},ignoreAttemptId?:string){
  const policy=state.policy,now=options.now??Date.now();
  if(!policy)throw Error('daily policy missing');
  if(manualEnvironmentDigest(state.cwd,state.env)!==policy.environmentDigest)throw Error('daily environment denied');
  if(options.verifyRoot!==false){
    verifyWindowsPrivateRoot(state.cwd,state.ledgerRoot,[]);verifyWindowsPrivateRoot(state.temp,state.ledgerRoot,[]);
    verifyWindowsPrivateRoot(state.ledgerRoot,parse(state.ledgerRoot).root,['manual-execution.sqlite']);
  }
  try{
    if(options.verifyExecutable)options.verifyExecutable();
    else verifyManualExecutable(policy.executable);
  }catch{throw Error('daily executable denied');}
  try{
    if(options.verifyConfiguration)options.verifyConfiguration();
    else verifyConfigurationEvidence(policy.configuration,
      [state.folders.profile,state.folders.appData,state.folders.localAppData,state.folders.programData,canonicalConsultRoot(state.folders)],
      policy.configurationDigest,{model:policy.model,argvDigest:policy.argvDigest,coverageDigest:policy.coverageDigest,
        managedRoot:join(state.folders.programFiles,'ClaudeCode'),programFilesRoot:state.folders.programFiles,
        now,approvalIssuedAt:policy.issuedAt,requireExternalSources:true,approval:policy});
  }catch{throw Error('daily configuration denied');}
  const ledgerFile=join(state.ledgerRoot,'manual-execution.sqlite');
  if(!existsSync(ledgerFile))throw Error('daily ledger unavailable');
  if(options.inspectLedger){
    const rows=inspectManualAttempts(state.ledgerRoot);
    if(rows.some(r=>r.resource_digest!==policy.resourceDigest))throw Error('daily ledger mismatch');
    if(!rows.some(r=>r.resource_digest===policy.resourceDigest&&r.executable_digest===policy.executableDigest&&
      r.result_digest===policy.responseCompatibility.resultDigest&&r.purpose==='observation'&&
      r.frame_state==='object'&&r.state==='observed'&&r.local_closure==='observed'))throw Error('daily response unavailable');
    return Object.freeze({responseObserved:true,
      recordConflict:rows.some(r=>r.local_closure==='unknown'&&r.attempt_id!==ignoreAttemptId),rows});
  }
  let db:ManualAttemptRecord;
  try{db=new ManualAttemptRecord(state.ledgerRoot,'open');}catch{throw Error('daily ledger unavailable');}
  try{
    const rows=db.snapshot();
    if(rows.some(r=>r.resource_digest!==policy.resourceDigest))throw Error('daily ledger mismatch');
    if(!db.hasObservedFraming(policy.resourceDigest,policy.executableDigest,policy.responseCompatibility.resultDigest))
      throw Error('daily response unavailable');
    return Object.freeze({responseObserved:true,
      recordConflict:rows.some(r=>r.local_closure==='unknown'&&r.attempt_id!==ignoreAttemptId),rows});
  }finally{db.close();}
}

function verifyExecutionConfiguration(bundle:any,state:DailyState){
  try{
    verifyConfigurationEvidence(bundle.configuration,
      [state.folders.profile,state.folders.appData,state.folders.localAppData,state.folders.programData,canonicalConsultRoot(state.folders)],
      bundle.approval.configurationDigest,{model:state.policy.model,argvDigest:bundle.approval.argvDigest,
        coverageDigest:bundle.approval.coverageDigest,managedRoot:join(state.folders.programFiles,'ClaudeCode'),
        programFilesRoot:state.folders.programFiles,now:Date.now(),approvalIssuedAt:bundle.approval.issuedAt,
        requireExternalSources:true,approval:bundle.approval});
  }catch{throw Error('daily configuration denied');}
}

function hostFailure(error:unknown){
  const message=String((error as Error)?.message??'');
  if(message.includes('record conflict'))return 'record_conflict';
  if(message.includes('implementation'))return 'implementation_denied';
  if(message.includes('doctor')||message.includes('evidence expired'))return 'configuration_denied';
  if(message.includes('executable'))return 'executable_denied';
  if(message.includes('configuration'))return 'configuration_denied';
  if(message.includes('environment'))return 'environment_denied';
  if(message.includes('ledger'))return 'ledger_unavailable';
  if(message.includes('response'))return 'response_unavailable';
  return 'policy_stale';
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

function parseConsult(tokens:string[]){
  let mode='consult',dryRun=false,taskParts:string[]=[];
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i];
    if(token==='--mode'){mode=tokens[++i]??'';continue;}
    if(token==='--dry-run'){dryRun=true;continue;}
    if(token==='--input'||token==='--read')throw Error('mode denied');
    if(token.startsWith('--'))throw Error('mode denied');
    taskParts.push(token);
  }
  if(!['consult','review','solve','critique','investigate'].includes(mode))throw Error('mode denied');
  const task=taskParts.join(' ').trim();
  if(!task)throw Error('task denied');
  return {mode:mode as any,task,dryRun};
}

function outcomeText(code:string){
  const messages:Record<string,string>={
    disabled:'DCO daily is disabled. Install a current policy, then run /dco enable.',
    policy_missing:'No daily policy is installed. Use /dco policy validate <file> and /dco policy install <file>.',
    policy_stale:'The daily policy is expired or invalid. Run /dco ready to check evidence and renew/enable, or /dco policy renew for an applicability-only renewal.',
    task_denied:'The task text is empty, too large, or not valid public-safe text.',
    mode_denied:'Only public-safe text consultations are enabled. File inputs, --read and unsupported modes are deferred.',
    session_mismatch:'The caller Agent/Session or current route no longer matches the approved scope.',
    environment_denied:'The fixed private execution environment no longer matches the policy.',
    executable_denied:'The fixed Claude executable identity/signature/version/hash check failed.',
    configuration_denied:'The effective configuration or official client observation is missing, stale or contradictory.',
    implementation_denied:'The policy implementation identity changed. Renew/update requires a new implementation review binding.',
    ledger_unavailable:'The canonical consult-private/manual-execution.sqlite is unavailable. Daily does not create a ledger.',
    response_unavailable:'Retained response-compatibility evidence is unavailable for this resource/executable.',
    record_conflict:'The shared canonical ledger contains an unresolved or conflicting attempt. No automatic retry.',
    timeout:'The Claude process timed out. The attempt is retained as unknown; no automatic retry.',
    cancelled:'The consultation was cancelled. The attempt is retained as unknown; no automatic retry.',
    nonzero_exit:'The Claude process exited unsuccessfully. The attempt is retained as unknown; no automatic retry.',
    invalid_response:'Claude returned a response that does not satisfy the strict result envelope. No retry.',
    local_stop_unknown:'Local process closure was not observed. The attempt remains unresolved and blocks dispatch.',
    release_denied:'The result could not be published to the exact caller Session. The attempt is retained; no retry.',
    process_error:'The consultation failed before a verified result. The attempt is retained; no automatic retry.',
    pre_spawn_failure:'The attempt was known not to start. Local closure is recorded as observed with no result; no automatic retry.',
    authority_denied:'The current evidence did not authorize this exact human command.',
    not_configured:'No Daily policy or enablement is present. Daily is off.',
  };
  return 'DCO_DAILY_'+code.toUpperCase()+': '+(messages[code]??'The Daily operation did not complete.');
}

function persistRequest(root:string,bundle:any,verifyRoot:boolean){
  const dir=join(root,'requests');
  if(existsSync(dir)){const st=lstatSync(dir);if(st.isSymbolicLink()||!st.isDirectory())throw Error('request root denied');}
  else mkdirSync(dir,{recursive:true});
  if(verifyRoot)verifyWindowsPrivateRoot(dir,root,[]);
  const path=join(dir,bundle.requestId+'.json');if(existsSync(path))throw Error('request conflict');
  writeNew(path,JSON.stringify(bundle));return path;
}

function buildPlan(state:DailyState,bundle:any,deps:DailyDeps,revalidate:(attemptId?:string)=>void){
  return {root:state.root,ledgerRoot:state.ledgerRoot,approval:bundle.approval,approvalJson:JSON.stringify(bundle.approval),
    executable:state.policy.executable,argv:deps.argv??manualArgv(state.policy.model),cwd:deps.cwd??state.cwd,
    env:deps.env??state.env,stdoutLimit:65536,stderrLimit:16384,
    deadlineMs:deps.deadlineMs??DAILY_PROCESS_DEADLINE_MS,cleanupMs:1000,lastFailure:null,revalidateHost:revalidate,
    dispatchStarted:false,
    verifyLedger:()=>{if(deps.verifyRoot!==false)verifyWindowsPrivateRoot(state.ledgerRoot,parse(state.ledgerRoot).root,['manual-execution.sqlite']);}};
}

async function execute(ctx:any,agent:any,state:DailyState,bundle:any,context:any,deps:DailyDeps,signal:AbortSignal){
  const policy=state.policy;
  const revalidate=(ignoreAttemptId?:string)=>{
    const now=deps.now??Date.now();
    if(now>=bundle.approval.expiresAt)throw Error('approval expired');
    if(implementationDigest()!==bundle.approval.implementationDigest)throw Error('implementation changed');
    const current=loadDailyState(state.root,{...deps,now});
    if(!current.configured||current.policyDigest!==state.policyDigest||current.policyRaw!==state.policyRaw||
      current.authorizationMode!==state.authorizationMode||current.authorityGeneration!==state.authorityGeneration||
      !current.enabled||current.disabled)throw Error('policy changed');
    const host=verifyHostPolicy(current,{...deps,now},ignoreAttemptId);
    if(host.recordConflict)throw Error('record conflict');
    const expected=contextFor(ctx,agent).config;
    if(expected!==context.config)throw Error('session context changed');
  };
  try{revalidate();}catch{return {status:'unknown',code:'session_mismatch',dispatchStarted:false};}
  const plan=buildPlan(state,bundle,deps,revalidate);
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
    allowedTargets:['session-history','result-observer','coordinator'],pendingTtlMs:DAILY_APPROVAL_WINDOW_MS,trustedBackend:backend,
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
      return {status:'unknown',code,dispatchStarted:plan.dispatchStarted===true};
    }
    run.stage();
    try{
      const current=loadDailyState(state.root,{...deps,now:deps.now??Date.now()});
      if(!current.configured||!current.enabled||current.disabled||current.policyRaw!==state.policyRaw||
        current.authorizationMode!==state.authorizationMode||current.authorityGeneration!==state.authorityGeneration)
        throw Error('authority changed');
    }catch{return {status:'unknown',code:'authority_changed',dispatchStarted:true};}
    const publication=authority.publish({agent,session:agent.session,token});
    const parsed=JSON.parse(publication.json);
    return {status:'completed',dispatchStarted:true,text:parsed.text,receipt:{attemptId:publication.receipt.attemptId,sha256:publication.receipt.sha256,bytes:publication.receipt.bytes}};
  }catch{
    if(signal.aborted)return {status:'unknown',code:'cancelled',dispatchStarted:plan.dispatchStarted===true};
    return {status:'unknown',code:plan.lastFailure??'release_denied',dispatchStarted:plan.dispatchStarted===true};
  }finally{
    try{authority.dispose();}catch{}
  }
}

export function loadHistoricalPolicy(root:string,options:DailyOptions={}){
  if(typeof root!=='string'||!isAbsolute(root)||resolve(root)!==root)throw Error('daily root denied');
  const policyPath=join(root,'policy.json');
  if(!existsSync(policyPath))throw Error('daily policy missing');
  if(options.verifyRoot!==false)verifyDailyPrivateRoot(root,parse(root).root,['policy.json']);
  const raw=readBounded(policyPath,65536);
  let value:any;try{value=JSON.parse(raw);}catch{throw Error('daily policy denied');}
  const v=validateDailyPolicy(value,options.now??Date.now(),{historical:true});
  return Object.freeze({policy:v.policy,policyDigest:v.policyDigest,policyRaw:raw});
}

export function policyRenewalFailures(next:any,current:any,options:{refresh?:boolean}={}){
  const refresh=options.refresh===true,failures:string[]=[];
  const stable=['resourceDigest','nativeRoute','provider','adapterVersion','executable','executableDigest','executableVersion',
    'model','coordinatorProvider','coordinatorModel','classification','environmentDigest','recipientScope','toolScope','fileInputs',
    'ownerDomain','scopes','inputDigest','sessionDigest','dshConfigDigest','baseline'];
  for(const key of stable)if(canonical(next[key])!==canonical(current[key]))failures.push('stable.'+key);
  if(next.coverageDigest!==current.coverageDigest)failures.push('coverageDigest');
  if(canonical(next.responseCompatibility)!==canonical(current.responseCompatibility))failures.push('responseCompatibility');
  for(const flag of ['resourceAuthorized','residualRiskAuthorized','disclosureAuthorized','noTools'])
    if(next[flag]!==current[flag])failures.push('authority.'+flag);
  if(!(current.cooperativeAuthorized===undefined&&next.cooperativeAuthorized===true)&&
    next.cooperativeAuthorized!==current.cooperativeAuthorized)failures.push('cooperativeAuthorized');
  if(!refresh){
    if(canonical(next.economicEvidence)!==canonical(current.economicEvidence))failures.push('economicEvidence');
    const oldAtt=current.attestations.filter((a:any)=>a.kind!=='implementationReviewed');
    const newAtt=next.attestations.filter((a:any)=>a.kind!=='implementationReviewed');
    if(canonical(oldAtt)!==canonical(newAtt))failures.push('attestations');
  }else{
    for(const key of ['kind','source','resourceDigest','route','assertion','scope'])
      if(next.economicEvidence?.[key]!==current.economicEvidence?.[key])failures.push('economic.'+key);
    if(next.attestations.map((a:any)=>a.kind).sort().join(',')!==current.attestations.map((a:any)=>a.kind).sort().join(','))
      failures.push('attestations.kinds');
    if(canonical(next.configuration?.entries)!==canonical(current.configuration?.entries))failures.push('configuration.entries');
    if(next.configuration?.version!==current.configuration?.version)failures.push('configuration.version');
    for(const kind of ['windows-registry','server-managed']){
      const oldSource=current.configuration.externalSources.find((s:any)=>s.kind===kind);
      const newSource=next.configuration.externalSources.find((s:any)=>s.kind===kind);
      if(!oldSource||!newSource)failures.push('source.'+kind+'.missing');
      else{
        if(oldSource.assertion!==newSource.assertion)failures.push('source.'+kind+'.assertion');
        if(oldSource.evidenceDigest!==newSource.evidenceDigest)failures.push('source.'+kind+'.evidenceDigest');
        if(!Number.isSafeInteger(newSource.observedAt)||newSource.observedAt<oldSource.observedAt)
          failures.push('source.'+kind+'.observedAt');
      }
    }
  }
  const oldReview=current.attestations.find((a:any)=>a.kind==='implementationReviewed');
  const newReview=next.attestations.find((a:any)=>a.kind==='implementationReviewed');
  const reviewChanged=next.implementationReviewDigest!==current.implementationReviewDigest||canonical(oldReview)!==canonical(newReview);
  if(next.implementationDigest===current.implementationDigest){
    if(refresh){if(reviewChanged&&(!newReview||!oldReview||!Number.isSafeInteger(newReview.observedAt)||
      newReview.observedAt<oldReview.observedAt))failures.push('implementationReview');}
    else if(reviewChanged)failures.push('implementationReview');
  }else if(next.implementationReviewDigest===current.implementationReviewDigest||canonical(oldReview)===canonical(newReview))
    failures.push('implementationReview.notRenewed');
  return failures;
}

function validatePolicyRenewal(next:any,current:any,options:{refresh?:boolean}={}){
  const failure=policyRenewalFailures(next,current,options);
  if(failure.length)throw Error('daily policy renewal denied: '+failure.join(','));
  const refresh=options.refresh===true;
  if(!refresh)return;
  const oldReview=current.attestations.find((a:any)=>a.kind==='implementationReviewed');
  const newReview=next.attestations.find((a:any)=>a.kind==='implementationReviewed');
  if(next.implementationDigest===current.implementationDigest&&
    next.implementationReviewDigest!==current.implementationReviewDigest&&
    (!newReview||!oldReview||newReview.observedAt<oldReview.observedAt))throw Error('daily policy renewal denied: implementationReview');
}
function archiveDailyPolicy(root:string,current:any,options:DailyOptions){
  const archiveDir=join(root,'policies');
  if(existsSync(archiveDir)){
    const st=lstatSync(archiveDir);if(st.isSymbolicLink()||!st.isDirectory())throw Error('daily archive denied');
  }else mkdirSync(archiveDir);
  if(options.verifyRoot!==false)verifyWindowsPrivateRoot(archiveDir,root,[]);
  const archive=join(archiveDir,current.policyDigest+'.json');
  if(existsSync(archive)){if(readFileSync(archive,'utf8')!==current.policyRaw)throw Error('daily archive conflict');}
  else writeNew(archive,current.policyRaw!);
}

function stateForPolicy(root:string,policy:any,options:DailyOptions={}):DailyState{
  const folders=foldersFor(options),ledgerRoot=options.ledgerRoot??canonicalConsultRoot(folders);
  const {cwd,temp,env}=manualExecutionEnvironment(folders);
  return {root,ledgerRoot,folders,cwd,temp,env,configured:true,policy,policyDigest:undefined,policyRaw:undefined,enabled:true,disabled:false};
}

function evidenceDiagnostic(policy:any,now:number){
  const sources=policy?.configuration?.externalSources??[];
  const server=sources.find((s:any)=>s?.kind==='server-managed');
  const windows=sources.find((s:any)=>s?.kind==='windows-registry');
  const iso=(value:any)=>Number.isSafeInteger(value)?new Date(value).toISOString():'unknown';
  const remaining=(value:any,limit:number)=>{
    if(!Number.isSafeInteger(value))return 'unknown';
    const ms=value+limit-now;
    if(ms<=0)return 'expired';
    if(ms<3600000)return Math.floor(ms/60000)+'m';
    return Math.floor(ms/3600000)+'h'+Math.floor((ms%3600000)/60000)+'m';
  };
  const windowsAt=windows?.applicableAt??windows?.observedAt;
  return [
    `policy ${sha(canonical(policy)).slice(0,12)}... issued ${iso(policy?.issuedAt)} expires ${iso(policy?.expiresAt)}`,
    `doctor observation: observed ${iso(server?.observedAt)}; valid until ${iso(Number.isSafeInteger(server?.observedAt)?server.observedAt+86400000:undefined)} (${remaining(server?.observedAt,86400000)})`,
    `windows-registry: observed ${iso(windows?.observedAt)}; applicable until ${iso(Number.isSafeInteger(windowsAt)?windowsAt+3600000:undefined)} (${remaining(windowsAt,3600000)})`,
    `response compatibility: retained from ${iso(policy?.responseCompatibility?.observedAt)}; not re-observed`,
    `economic evidence: ${policy?.economicEvidence?.kind??'unknown'}; confirmed ${iso(policy?.economicEvidence?.confirmedAt)}`,
    `implementation review: observed ${iso(policy?.implementationReview?.observedAt)}; digest ${String(policy?.implementationReviewDigest??'').slice(0,12)}...`,
  ].join('\n');
}

function renewedPolicy(current:any,now:number){
  const renewed=structuredClone(current);
  renewed.issuedAt=now;
  const configuration=structuredClone(renewed.configuration);
  for(const source of configuration.externalSources){
    if(source.kind==='windows-registry'){
      // Preserve the original observation. Renewal refreshes only the
      // operator's current applicability; it is not a new registry read.
      source.applicableAt=now;
    }else source.applicableAt=now;
  }
  renewed.configuration=configuration;
  renewed.configurationDigest=sha(JSON.stringify(configuration));
  const server=configuration.externalSources.find((s:any)=>s.kind==='server-managed');
  const windows=configuration.externalSources.find((s:any)=>s.kind==='windows-registry');
  if(!server||!windows)throw Error('configuration source missing');
  const validity=[now+3600000,server.observedAt+86400000,server.applicableAt+3600000,
    (Number.isSafeInteger(windows.applicableAt)?windows.applicableAt:windows.observedAt)+3600000];
  if(renewed.economicEvidence?.kind==='official_control_verified')validity.push(renewed.economicEvidence.observedAt+3600000);
  renewed.expiresAt=Math.min(...validity);
  if(renewed.expiresAt<=now)throw Error('doctor or configuration evidence expired');
  validateDailyPolicy(renewed,now);
  return renewed;
}

function renewInstalledPolicy(root:string,current:any,deps:DailyDeps,now:number){
  const renewed=renewedPolicy(current.policy,now);
  validatePolicyRenewal(renewed,current.policy);
  const state=stateForPolicy(root,renewed,deps);
  const host=verifyHostPolicy(state,{...deps,now});
  if(host.recordConflict)throw Error('record conflict');
  archiveDailyPolicy(root,current,deps);
  writeFileSync(join(root,'policy.json'),JSON.stringify(renewed),'utf8');
  const enabled=join(root,'daily.enabled');if(existsSync(enabled))unlinkSync(enabled);
  return renewed;
}

function enableInstalledPolicy(root:string,policy:any,deps:DailyDeps,now:number){
  const state=stateForPolicy(root,policy,deps);
  const host=verifyHostPolicy(state,{...deps,now});
  if(host.recordConflict)throw Error('record conflict');
  const expiresAt=Math.min(policy.expiresAt,now+3600000);
  if(now>=expiresAt)throw Error('policy expired');
  const policyDigest=sha(canonical(policy));
  const enabledPath=join(root,'daily.enabled');
  const prior=existsSync(enabledPath)?readFileSync(enabledPath,'utf8'):null;
  writeFileSync(enabledPath,JSON.stringify({version:1,policyDigest,enabledAt:now,expiresAt}),'utf8');
  try{
    const marker=join(root,'daily.disabled');if(existsSync(marker))unlinkSync(marker);
  }catch(error){
    try{if(prior===null)unlinkSync(enabledPath);else writeFileSync(enabledPath,prior,'utf8');}catch{}
    throw error;
  }
  return {expiresAt,policyDigest};
}

function verifyDailyStateFiles(root:string,deps:DailyOptions){
  const required=['policy.json'];
  for(const name of ['daily.enabled','daily.disabled'])if(existsSync(join(root,name)))required.push(name);
  if(deps.verifyRoot!==false){verifyDailyPrivateRoot(root,parse(root).root,required);return;}
  for(const name of required){
    const path=join(root,name),stat=lstatSync(path);
    if(stat.isSymbolicLink()||!stat.isFile()||realpathSync(path).toLowerCase()!==path.toLowerCase())throw Error('daily state denied');
  }
}

// Small local write helper, not a general transaction framework. The caller
// keeps the disabled fence present across this write and removes it only after
// the new files have been verified. Replacement is a single rename: if it
// fails, the existing target is left untouched and the transition fails closed.
function writeVerifiedFile(path:string,text:string){
  const temp=path+'.tmp-'+randomUUID();
  try{
    const fd=openSync(temp,'wx');
    try{writeFileSync(fd,text,'utf8');fsyncSync(fd);}finally{closeSync(fd);}
    renameSync(temp,path);
    if(readFileSync(path,'utf8')!==text)throw Error('state write unverified');
  }catch(error){try{unlinkSync(temp);}catch{}throw error;}
}

function ensureTransitionFence(root:string,deps:DailyOptions){
  const path=join(root,'daily.disabled');
  if(!existsSync(path))writeVerifiedFile(path,'disabled');
  verifyDailyStateFiles(root,deps);
}

function transitionReady(root:string,current:any,renewed:any,deps:DailyDeps,now:number){
  const policy=renewed??current.policy,policyDigest=sha(canonical(policy));
  const policyPath=join(root,'policy.json'),enabledPath=join(root,'daily.enabled'),disabledPath=join(root,'daily.disabled');
  const priorEnabled=existsSync(enabledPath)?readFileSync(enabledPath,'utf8'):null;
  let wrotePolicy=false,wroteEnabled=false;
  try{
    ensureTransitionFence(root,deps);
    deps.transitionFault?.('after-fence');
    const initialHost=verifyHostPolicy(stateForPolicy(root,policy,deps),{...deps,now});
    if(initialHost.recordConflict)throw Error('record conflict');
    deps.transitionFault?.('after-host-verify');
    if(renewed){
      validatePolicyRenewal(renewed,current.policy,{refresh:false});
      archiveDailyPolicy(root,current,deps);
      writeVerifiedFile(policyPath,JSON.stringify(renewed));wrotePolicy=true;
      deps.transitionFault?.('after-policy-write');
    }
    const expiresAt=Math.min(policy.expiresAt,now+3600000);
    if(now>=expiresAt)throw Error('policy expired');
    writeVerifiedFile(enabledPath,JSON.stringify({version:1,policyDigest,enabledAt:now,expiresAt}));wroteEnabled=true;
    deps.transitionFault?.('after-enabled-write');
    const loaded=loadHistoricalPolicy(root,{...deps,now});
    if(loaded.policyDigest!==policyDigest)throw Error('ready policy unverified');
    const enabled=JSON.parse(readFileSync(enabledPath,'utf8'));
    if(!exact(enabled,['version','policyDigest','enabledAt','expiresAt'])||enabled.version!==1||enabled.policyDigest!==policyDigest||
      !Number.isSafeInteger(enabled.enabledAt)||!Number.isSafeInteger(enabled.expiresAt)||enabled.enabledAt>now||now>=enabled.expiresAt||
      enabled.expiresAt>policy.expiresAt)throw Error('ready enablement unverified');
    verifyDailyStateFiles(root,deps);
    const finalHost=verifyHostPolicy(stateForPolicy(root,policy,deps),{...deps,now});
    if(finalHost.recordConflict)throw Error('record conflict');
    deps.transitionFault?.('after-verify');
    // Commit point: all fallible validation is complete. No failure handling
    // may run after this fence removal.
    unlinkSync(disabledPath);
    return {expiresAt,policyDigest};
  }catch(error){
    // Fail closed. Keep or restore the fence; if even the fence cannot be
    // restored, remove the enabled marker rather than leave an accidental
    // enablement behind.
    if(!existsSync(disabledPath)){
      try{writeNew(disabledPath,'disabled');}catch{}
      if(!existsSync(disabledPath)){try{unlinkSync(enabledPath);}catch{}}
    }
    if(wroteEnabled){try{if(priorEnabled===null)unlinkSync(enabledPath);else writeVerifiedFile(enabledPath,priorEnabled);}catch{}}
    if(wrotePolicy){try{writeVerifiedFile(policyPath,current.policyRaw);}catch{}}
    throw error;
  }
}

function handleReady(root:string,deps:DailyDeps,now:number){
  if(!existsSync(root))return {kind:'error' as const,text:outcomeText('policy_missing')};
  if(existsSync(join(root,EXPERT_REVOKED_FILE)))
    return {kind:'error' as const,text:'DCO expert authority is revoked; run /dco expert enable explicitly.'};
  let current:any;
  try{current=loadHistoricalPolicy(root,{...deps,now});}catch{return {kind:'error' as const,text:outcomeText('policy_stale')};}
  try{verifyDailyStateFiles(root,deps);}catch{return {kind:'error' as const,text:outcomeText('policy_stale')};}
  const policy=current.policy,diagnostic=evidenceDiagnostic(policy,now);
  if(policy.implementationDigest!==implementationDigest())
    return {kind:'error' as const,text:outcomeText('implementation_denied')+'\n'+diagnostic};
  let state:any,loadFailed=false;
  try{state=loadDailyState(root,{...deps,now});}catch{loadFailed=true;}
  if(state&&state.enabled&&!state.disabled&&existsSync(join(root,EXPERT_AUTHORITY_FILE))){
    try{
      const host=verifyHostPolicy(state,{...deps,now});
      if(host.recordConflict)return {kind:'error' as const,text:outcomeText('record_conflict')+'\n'+diagnostic};
    }catch(error){return {kind:'error' as const,text:outcomeText(hostFailure(error))+'\n'+diagnostic};}
    return {kind:'success' as const,text:'DCO_DAILY_READY: already enabled under persistent expert authority; no hourly renewal or write performed.\n'+diagnostic};
  }
  if(state&&state.enabled&&!state.disabled&&now<policy.expiresAt){
    try{
      const host=verifyHostPolicy(state,{...deps,now});
      if(host.recordConflict)return {kind:'error' as const,text:outcomeText('record_conflict')+'\n'+diagnostic};
    }catch(error){return {kind:'error' as const,text:outcomeText(hostFailure(error))+'\n'+diagnostic};}
    return {kind:'success' as const,text:'DCO_DAILY_READY: already enabled until '+new Date(state.enabledState.expiresAt).toISOString()+
      ' under policy '+state.policyDigest+'. No renewal or write performed.\n'+diagnostic};
  }
  if(now<policy.expiresAt){
    if(loadFailed){
      try{verifyHostPolicy(stateForPolicy(root,policy,deps),{...deps,now});}
      catch(error){return {kind:'error' as const,text:outcomeText(hostFailure(error))+'\n'+diagnostic};}
      return {kind:'error' as const,text:outcomeText('policy_stale')+'\n'+diagnostic};
    }
    try{
      const result=transitionReady(root,current,null,deps,now);
      return {kind:'success' as const,text:'DCO_DAILY_READY: enabled until '+new Date(result.expiresAt).toISOString()+
        ' under policy '+result.policyDigest+'. No renewal or evidence refresh performed.\n'+diagnostic};
    }catch(error){return {kind:'error' as const,text:outcomeText(hostFailure(error))+'\n'+diagnostic};}
  }
  const server=policy.configuration.externalSources.find((s:any)=>s.kind==='server-managed');
  if(!server||!Number.isSafeInteger(server.observedAt)||now>=server.observedAt+86400000)
    return {kind:'error' as const,text:outcomeText('configuration_denied')+
      '\nThe original doctor observation is no longer within its 24-hour bound. Re-observation is required; do not fabricate a newer timestamp.\n'+diagnostic};
  let renewed:any;
  try{renewed=renewedPolicy(policy,now);}
  catch(error){return {kind:'error' as const,text:outcomeText('configuration_denied')+'\n'+String((error as Error).message)+'\n'+diagnostic};}
  try{
    const result=transitionReady(root,current,renewed,deps,now);
    return {kind:'success' as const,text:'DCO_DAILY_READY: policy renewed and enabled until '+new Date(result.expiresAt).toISOString()+
      ' under policy '+result.policyDigest+'. Only current applicability was refreshed; original observations were retained (doctor '+
      new Date(server.observedAt).toISOString()+').\n'+diagnostic};
  }catch(error){return {kind:'error' as const,text:outcomeText(hostFailure(error))+'\n'+diagnostic};}
}


function readPolicyFile(path:string,now:number){
  let value:any;try{value=JSON.parse(readBounded(path,65536));}catch{throw Error('daily policy denied');}
  return validateDailyPolicy(value,now);
}

function consultError(code:string,text=outcomeText(code),dispatchStarted=false){
  return {kind:'error' as const,text,code,dispatchStarted};
}

async function runDailyConsult(ctx:any,agent:any,state:DailyState,host:any,context:any,input:DailyConsultInput,
  root:string,deps:DailyDeps,signal:AbortSignal,now:number){
  const routeMatched=context.selection.provider===state.policy.coordinatorProvider&&context.selection.model===state.policy.coordinatorModel;
  if(!routeMatched)return consultError('session_mismatch');
  const argv=manualArgv(state.policy.model);
  const noTools=argv.includes('--tools')&&argv[argv.indexOf('--tools')+1]===''&&argv.includes('--disallowedTools')&&
    state.policy.toolScope==='none'&&state.policy.fileInputs===false;
  const evidence={humanAuthorized:true,currentApplicable:state.enabled,responseObserved:host.responseObserved,
    routeMatched,implementationReviewed:state.policy.implementationDigest===implementationDigest(),noTools};
  let built:any;try{built=buildDailyBundle(state.policy,input,context,evidence,now);}catch{return consultError('authority_denied');}
  const bundle=built.bundle;
  try{validateDailyBundle(bundle,state.policy,context,now);}catch{return consultError('session_mismatch');}
  try{verifyExecutionConfiguration(bundle,state);}catch{return consultError('configuration_denied');}
  if(input.dryRun){
    return {kind:'success' as const,text:['DCO consult preview (no dispatch).','task: '+input.task,
      'mode: '+input.mode+' | tools: none | model: '+state.policy.model,'inputs: none',
      'deadline: '+new Date(bundle.approval.expiresAt).toISOString(),
      'policy: '+bundle.approval.policyDigest.slice(0,12)+'...','request: '+bundle.requestId].join('\n')};
  }
  persistRequest(root,bundle,deps.verifyRoot!==false);
  const consultationId='daily-'+randomUUID(),startedWall=Date.now(),startedMono=performance.now();
  const result=await execute(ctx,agent,state,bundle,context,deps,signal);
  const dispatchStarted=result.dispatchStarted===true;
  const status=result.status==='completed'?'completed':
    result.code==='cancelled'&&!dispatchStarted?'cancelled':
      result.code==='timeout'&&!dispatchStarted?'expired':
        dispatchStarted?'unknown':'unavailable';
  if(input.origin!=='cooperative')observeConsultation({mode:'daily',sessionId:String(agent.session.id),proposalId:consultationId,status,
    dispatchStarted,proposedAt:startedWall,decisionAt:startedWall,completedAt:Date.now(),proposalToDecisionMs:0,
    decisionToResultMs:Math.max(0,performance.now()-startedMono),totalMs:Math.max(0,performance.now()-startedMono),
    attemptId:result.receipt?.attemptId??null,receiptSha256:result.receipt?.sha256??null,
    code:result.status==='completed'?'completed':String(result.code??'unknown'),taskBytes:Buffer.byteLength(input.task,'utf8')});
  if(result.status!=='completed')return consultError(result.code??'process_error',outcomeText(result.code??'process_error'),dispatchStarted);
  const receipt=result.receipt??{};
  return {kind:'success' as const,text:result.text+'\n\n--- DCO receipt ---\nstatus: completed\nattempt: '+String(receipt.attemptId??'')+'\nsha256: '+String(receipt.sha256??'')+'\nusage/billing/remote effects: unknown'};
}

export async function handleDailyConsult({ctx,agent,input,root:rootInput,signal,expectedApplicability,callId,deps={}}:{
  ctx:any;agent:any;input:DailyConsultInput;root?:string;signal:AbortSignal;expectedApplicability?:string;callId?:string;deps?:DailyDeps;
}){
  const testGuard=!!(globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild;
  let root:string;
  if(rootInput===undefined)root=dailyRoot();
  else{if(!testGuard&&rootInput!==dailyRoot())throw Error('daily test options denied');root=rootInput;}
  if(Object.keys(deps).length&&!testGuard)throw Error('daily test options denied');
  if(!input||input.mode!=='consult'||typeof input.task!=='string'||!input.task.trim()||!input.task.isWellFormed()||
    Buffer.byteLength(input.task,'utf8')>8192||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(input.task))
    return consultError('task_denied');
  const now=deps.now??Date.now();
  let state:DailyState;
  try{state=loadDailyState(root,{...deps,now});}catch{return consultError('policy_stale');}
  if(!state.configured)return consultError('policy_missing');
  if(state.disabled||!state.enabled)return consultError(state.disabled?'disabled':'not_configured');
  if(state.policy?.cooperativeAuthorized!==true)return consultError('authority_denied');
  if(typeof callId!=='string'||!callId||typeof expectedApplicability!=='string'||!expectedApplicability)
    return consultError('session_mismatch');
  let host:any;
  try{host=verifyHostPolicy(state,{...deps,now});}catch(error){return consultError(hostFailure(error));}
  if(host.recordConflict)return consultError('record_conflict');
  let context:any;
  try{context=dailyContext(ctx,agent);}catch{return consultError('session_mismatch');}
  if(dailyConsultApplicability(ctx,agent,state,context,input,callId)!==expectedApplicability)
    return consultError('session_mismatch');
  return runDailyConsult(ctx,agent,state,host,context,input,root,deps,signal,now);
}

function isoTime(value:unknown){return Number.isSafeInteger(value)?new Date(value as number).toISOString():'unknown';}
function remaining(value:unknown,limit:number,now:number){
  if(!Number.isSafeInteger(value))return 'unknown';
  const ms=Math.max(0,(value as number)+limit-now);
  return ms>0?Math.ceil(ms/60000)+'m':'0m';
}

/** Read-only owner-facing status. It never writes or performs remote work. */
export function expertStatus(root:string,options:DailyOptions={}){
  const now=options.now??Date.now(),lines:string[]=[];
  if(!existsSync(root))return {kind:'error' as const,text:'DCO expert: HOLD\nBLOCKER: DAILY_ROOT_MISSING'};
  const disabled=existsSync(join(root,'daily.disabled')),revoked=existsSync(join(root,'expert-revoked')),blocked=disabled||revoked,policyPath=join(root,'policy.json');
  if(blocked)lines.push('BLOCKER: OWNER_DISABLED_OR_REVOKED');
  if(!existsSync(policyPath))return {kind:'success' as const,text:'DCO expert: HOLD\nBLOCKER: POLICY_MISSING\nnext: install/recover a policy, then /dco expert enable'};
  let historical:any;
  try{historical=loadHistoricalPolicy(root,{...options,now});}
  catch{return {kind:'success' as const,text:'DCO expert: HOLD\nBLOCKER: POLICY_INVALID\nnext: repair/install policy'};}
  const impl=implementationDigest();
  if(historical.policy.implementationDigest!==impl)lines.push('BLOCKER: IMPLEMENTATION_MISMATCH');
  let authority:any=null,authorityFailure:string|null=null;
  if(existsSync(join(root,EXPERT_AUTHORITY_FILE))){
    try{if(options.verifyRoot!==false)verifyDailyPrivateRoot(root,parse(root).root,[EXPERT_AUTHORITY_FILE]);}
    catch{authorityFailure='authority ACL/path denied';}
  }
  if(!authorityFailure){try{authority=readExpertAuthority(root);}catch(error){authorityFailure=String((error as Error)?.message??'authority invalid');}}
  const official=historical.policy.configuration?.externalSources?.find((source:any)=>source?.kind==='server-managed');
  const doctorObserved=official?.observedAt;
  if(!Number.isSafeInteger(doctorObserved)||now-doctorObserved>=86400000)lines.push('BLOCKER: DOCTOR_EXPIRED');
  if(!blocked&&!authority&&!authorityFailure)lines.push('BLOCKER: EXPERT_AUTHORITY_MISSING');
  if(authorityFailure)lines.push('BLOCKER: EXPERT_AUTHORITY_INVALID');
  if(authority){
    const failures=authorityContinuityFailures(authority,historical.policy,historical.policyDigest,now);
    if(failures.length)lines.push('BLOCKER: EVIDENCE_CONTINUITY_MISMATCH ('+failures.join(', ')+')');
  }
  let derived:any=null;
  if(!blocked&&!authorityFailure&&authority){
    try{derived=deriveExpertPolicy(historical.policy,now);}
    catch(error){
      const message=String((error as Error)?.message??'');
      if(!lines.includes('BLOCKER: DOCTOR_EXPIRED'))lines.push('BLOCKER: '+ (message.includes('expired')?'DOCTOR_EXPIRED':message.includes('continuity')?'EVIDENCE_CONTINUITY_MISMATCH':'EVIDENCE_INVALID'));
    }
  }
  if(derived){
    const state:DailyState={root,ledgerRoot:options.ledgerRoot??canonicalConsultRoot(foldersFor(options)),
      folders:foldersFor(options),cwd:manualExecutionEnvironment(foldersFor(options)).cwd,
      temp:manualExecutionEnvironment(foldersFor(options)).temp,env:manualExecutionEnvironment(foldersFor(options)).env,
      configured:true,policy:derived.policy,policyDigest:derived.policyDigest,enabled:true,disabled:false};
    try{
      const host=verifyHostPolicy(state,{...options,now,inspectLedger:true});
      if(host.recordConflict)lines.push('BLOCKER: UNRESOLVED_ATTEMPT');
    }catch(error){lines.push('BLOCKER: '+hostFailure(error).toUpperCase());}
  }
  const readiness=lines.some(line=>line.startsWith('BLOCKER:'))?'HOLD':'READY';
  lines.unshift('DCO expert: '+readiness);
  lines.push('policy: '+historical.policyDigest);
  lines.push('implementation: '+(historical.policy.implementationDigest===impl?'current':'mismatch'));
  lines.push('doctor observedAt: '+isoTime(doctorObserved)+' (local '+ (Number.isSafeInteger(doctorObserved)?new Date(doctorObserved as number).toLocaleString():'unknown')+')');
  lines.push('doctor valid until: '+isoTime(Number.isSafeInteger(doctorObserved)?doctorObserved+86400000:undefined)+' remaining='+remaining(doctorObserved,86400000,now));
  lines.push('UTC now: '+new Date(now).toISOString());
  if(derived)lines.push('derived policy expiry: '+isoTime(derived.expiresAt)+' remaining='+remaining(derived.expiresAt,0,now));
  if(!lines.some(line=>line.startsWith('BLOCKER:')))lines.push('next: approve each expert consultation; no hourly /dco ready required');
  else if(lines.some(line=>line.includes('DOCTOR_EXPIRED')))lines.push('next: owner-only /dco expert refresh instruction, then prepare/update policy');
  else lines.push('next: /dco expert enable after policy/evidence repair; or /dco expert status for inspection');
  return {kind:'success' as const,text:lines.join('\n')};
}

/** Owner-only persistent enable. No remote observation; no policy write. */
export function enableExpert(root:string,options:DailyOptions={}){
  const now=options.now??Date.now();
  if(!existsSync(root))return {kind:'error' as const,text:'DCO expert: daily root missing'};
  let historical:any;
  try{historical=loadHistoricalPolicy(root,{...options,now});}catch{return {kind:'error' as const,text:'DCO expert: policy invalid or missing'};}
  if(historical.policy.implementationDigest!==implementationDigest())
    return {kind:'error' as const,text:'DCO expert: implementation mismatch'};
  let derived:any;
  try{derived=deriveExpertPolicy(historical.policy,now);}catch(error){return {kind:'error' as const,text:'DCO expert: '+String((error as Error)?.message??'evidence invalid')};}
  const folders=foldersFor(options),env=manualExecutionEnvironment(folders);
  const state:DailyState={root,ledgerRoot:options.ledgerRoot??canonicalConsultRoot(folders),folders,cwd:env.cwd,temp:env.temp,env:env.env,
    configured:true,policy:derived.policy,policyDigest:historical.policyDigest,enabled:true,disabled:false,
    authorizationMode:'persistent',authorityGeneration:undefined};
  const priorDisabled=existsSync(join(root,'daily.disabled')),priorRevoked=existsSync(join(root,EXPERT_REVOKED_FILE));
  let existing:any=null;try{existing=readExpertAuthority(root);}catch{existing=null;}
  if(existing&&!priorDisabled&&!priorRevoked){
    const failures=authorityContinuityFailures(existing,historical.policy,historical.policyDigest,now);
    if(!failures.length){
      try{
        const host=verifyHostPolicy({...state,authorityGeneration:existing.generation},{...options,now});
        if(host.recordConflict)return {kind:'error' as const,text:'DCO expert: unresolved attempt blocked enable'};
        return {kind:'success' as const,text:'DCO expert: already enabled under generation '+existing.generation+'; no new authority generation was created.'};
      }catch(error){return {kind:'error' as const,text:'DCO expert: '+hostFailure(error)};}
    }
  }
  const authorityPath=join(root,EXPERT_AUTHORITY_FILE),disabledPath=join(root,'daily.disabled'),revokedPath=join(root,EXPERT_REVOKED_FILE);
  const enabledPath=join(root,'daily.enabled');
  const priorEnabled=existsSync(enabledPath)?readFileSync(enabledPath,'utf8'):null;
  const generation=existing&&!priorDisabled&&!priorRevoked?existing.generation:randomUUID();
  let wroteAuthority=false,removedLegacy=false;
  try{
    // Fence first: no non-idempotent authority transition starts while legacy
    // enablement can still be observed as active.
    ensureTransitionFence(root,options);
    depsFault(options,'expert-after-fence');
    const host=verifyHostPolicy(state,{...options,now});
    if(host.recordConflict)throw Error('unresolved attempt');
    depsFault(options,'expert-after-host');
    if(existsSync(authorityPath)){
      const stat=lstatSync(authorityPath);
      if(stat.isSymbolicLink()||!stat.isFile())throw Error('authority path denied');
    }
    writeVerifiedFile(authorityPath,JSON.stringify(authorityFromPolicy(historical.policy,historical.policyDigest,now,generation)));
    wroteAuthority=true;
    const verified=readExpertAuthority(root);
    if(!verified||verified.generation!==generation)throw Error('authority readback failed');
    if(options.verifyRoot!==false)verifyDailyPrivateRoot(root,parse(root).root,[EXPERT_AUTHORITY_FILE]);
    depsFault(options,'expert-after-authority-write');
    if(priorEnabled!==null){unlinkSync(enabledPath);removedLegacy=true;}
    const finalHost=verifyHostPolicy({...state,authorityGeneration:generation},{...options,now});
    if(finalHost.recordConflict)throw Error('record conflict');
    depsFault(options,'expert-before-fence-removal');
    if(existsSync(revokedPath))unlinkSync(revokedPath);
    depsFault(options,'expert-before-final-fence');
    // Final commit: all fallible checks are complete. Only the last fence
    // removal remains; a failure here is rolled back below.
    unlinkSync(disabledPath);
    return {kind:'success' as const,text:'DCO expert: persistent availability enabled; generation '+generation+
      '; policy '+historical.policyDigest+'; derived validity until '+isoTime(derived.expiresAt)};
  }catch(error){
    // Keep/recreate the fence before any other recovery. The command must never
    // report failure while an old legacy enablement remains usable.
    if(!existsSync(disabledPath)){try{writeVerifiedFile(disabledPath,'disabled');}catch{try{unlinkSync(enabledPath);}catch{}}}
    if(!existsSync(revokedPath)&&priorRevoked){try{writeVerifiedFile(revokedPath,'revoked');}catch{}}
    if(wroteAuthority){try{unlinkSync(authorityPath);}catch{}}
    if(removedLegacy&&priorEnabled!==null){try{writeVerifiedFile(enabledPath,priorEnabled);}catch{}}
    if(!existsSync(disabledPath)){try{unlinkSync(enabledPath);}catch{}}
    return {kind:'error' as const,text:'DCO expert: enable failed closed ('+String((error as Error)?.message??'transition')+'); disabled state retained'};
  }
}

/** Owner-only persistent disable/revocation. This survives process restart. */
export function disableExpert(root:string,options:DailyOptions={}){
  if(!existsSync(root))return {kind:'error' as const,text:'DCO expert: daily root missing'};
  try{
    if(options.verifyRoot!==false)verifyDailyPrivateRoot(root,parse(root).root,[]);
    const marker=join(root,'daily.disabled');if(!existsSync(marker))writeNew(marker,'disabled');
    const revoked=join(root,EXPERT_REVOKED_FILE);if(!existsSync(revoked))writeNew(revoked,'revoked');
    removeExpertAuthority(root);
    const enabled=join(root,'daily.enabled');if(existsSync(enabled))unlinkSync(enabled);
    return {kind:'success' as const,text:'DCO expert: disabled and authority revoked; this survives restart.'};
  }catch{return {kind:'error' as const,text:'DCO expert: disable denied'};}
}

/** No remote diagnostic is run by DCO; this returns the exact owner action. */
export function refreshExpert(root:string,options:DailyOptions={}){
  const status=expertStatus(root,options);
  if(status.kind==='success'&&status.text.startsWith('DCO expert: READY'))
    return {kind:'success' as const,text:'DCO expert: evidence is fresh; no owner refresh required.'};
  const actions:string[]=[];
  if(status.text.includes('OWNER_DISABLED_OR_REVOKED'))actions.push('owner decision: /dco expert enable after reviewing policy (revocation is persistent)');
  if(status.text.includes('EXPERT_AUTHORITY_MISSING'))actions.push('run /dco expert enable explicitly; authority is missing');
  if(status.text.includes('IMPLEMENTATION_MISMATCH'))actions.push('prepare/review/update the policy for the current implementation');
  if(status.text.includes('CONFIGURATION_DENIED')||status.text.includes('EXECUTABLE_DENIED')||
    status.text.includes('ENVIRONMENT_DENIED')||status.text.includes('EVIDENCE_CONTINUITY_MISMATCH'))
    actions.push('re-inspect the changed environment/configuration and prepare/update policy');
  if(status.text.includes('UNRESOLVED_ATTEMPT'))actions.push('resolve the existing ledger attempt explicitly; do not retry');
  if(status.text.includes('DOCTOR_EXPIRED'))actions.push('owner runs one official claude doctor; then: node --no-warnings scripts/prepare-expert-policy.ts --policy <installed-policy> --evidence <trusted-evidence> --observation <sanitized-observation> --evidence-output <new-evidence> --output <new-policy> --response-observed-at <original-response-epoch> --implementation-review <review-digest> --review-observed-at <review-epoch> --now <current-epoch>; then /dco policy update and /dco expert enable');
  if(actions.length===0)return {kind:'success' as const,text:status.text};
  return {kind:'success' as const,text:'DCO expert: required actions\n- '+actions.join('\n- ')+'\n\n'+status.text};
}


export async function handleDailyCommand({ctx,agent,line,signal,root:rootInput,deps={}}:{ctx:any;agent:any;line:string;signal:AbortSignal;root?:string;deps?:DailyDeps}){
  if(!ctx||!agent?.session||typeof line!=='string'||!signal)throw Error('daily command denied');
  const testGuard=!!(globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild;
  let root:string;
  if(rootInput===undefined)root=dailyRoot();
  else{if(!testGuard&&rootInput!==dailyRoot())throw Error('daily test options denied');root=rootInput;}
  if(Object.keys(deps).length&&!testGuard)throw Error('daily test options denied');
  const tokens=parseArgs(line),sub=tokens[0]??'status',now=deps.now??Date.now();
  try{
    if(sub==='expert'){
      const action=tokens[1]??'status';
      if(action==='status')return expertStatus(root,{...deps,now});
      if(action==='enable')return enableExpert(root,{...deps,now});
      if(action==='disable')return disableExpert(root,{...deps,now});
      if(action==='refresh')return refreshExpert(root,{...deps,now});
      return {kind:'error' as const,text:'usage: /dco expert status | enable | disable | refresh'};
    }
    if(sub==='status'){
      let state:DailyState;try{state=loadDailyState(root,{...deps,now});}catch{return {kind:'error' as const,text:outcomeText('policy_stale')};}
      if(!state.configured)return {kind:'success' as const,text:'DCO daily: off (no policy).'};
      return {kind:'success' as const,text:'DCO daily: '+(state.disabled?'disabled marker present':state.enabled?'enabled until '+new Date(state.enabledState.expiresAt).toISOString():'off; run /dco enable')+'\npolicy: '+state.policyDigest};
    }
    if(sub==='disable'){
      if(!existsSync(root))throw Error('root denied');
      if(deps.verifyRoot!==false)verifyDailyPrivateRoot(root,parse(root).root,[]);
      const marker=join(root,'daily.disabled');if(!existsSync(marker))writeNew(marker,'disabled');
      removeExpertAuthority(root);
      return {kind:'success' as const,text:'DCO daily disabled. Future /dco consult calls are fenced.'};
    }
    if(sub==='enable'){
      if(existsSync(join(root,EXPERT_REVOKED_FILE)))
        return {kind:'error' as const,text:'DCO expert authority is revoked; run /dco expert enable explicitly.'};
      let state:DailyState;
      try{state=loadDailyState(root,{...deps,now});}catch{return {kind:'error' as const,text:outcomeText('policy_stale')};}
      if(!state.configured||!state.policy)return {kind:'error' as const,text:outcomeText('policy_missing')};
      try{
        const result=enableInstalledPolicy(root,state.policy,deps,now);
        return {kind:'success' as const,text:'DCO daily enabled until '+new Date(result.expiresAt).toISOString()+' under policy '+result.policyDigest+'.'};
      }catch(error){return {kind:'error' as const,text:outcomeText(hostFailure(error))};}
    }
    if(sub==='policy'){
      const action=tokens[1]??'template';
      if(action==='template')return {kind:'success' as const,text:JSON.stringify(dailyPolicyTemplate(now),null,2)};
      if(action==='renew'&&tokens[2])return {kind:'error' as const,text:'usage: /dco policy renew'};
      if(!['renew','validate','install','update'].includes(action))return {kind:'error' as const,text:'usage: /dco policy template | validate <file> | install <file> | update <file> | renew'};
      if(action!=='renew'&&!tokens[2])return {kind:'error' as const,text:'usage: /dco policy template | validate <file> | install <file> | update <file> | renew'};
      if(!existsSync(root))return {kind:'error' as const,text:outcomeText('policy_missing')};
      if(deps.verifyRoot!==false)verifyDailyPrivateRoot(root,parse(root).root,[]);
      if(action==='renew'){
        let current:any;
        try{current=loadHistoricalPolicy(root,{...deps,now});}catch{return {kind:'error' as const,text:outcomeText('policy_stale')};}
        if(current.policy.implementationDigest!==implementationDigest())return {kind:'error' as const,text:outcomeText('implementation_denied')};
        try{
          renewInstalledPolicy(root,current,deps,now);
          return {kind:'success' as const,text:'DCO policy renewed (current applicability only; original observations retained). Prior policy archived; run /dco enable.'};
        }catch(error){return {kind:'error' as const,text:outcomeText(hostFailure(error))};}
      }
      const path=resolve(tokens[2]),v=readPolicyFile(path,now);
      if(action==='validate'){
        const currentPath=join(root,'policy.json');
        if(!existsSync(currentPath))return {kind:'success' as const,text:'DCO policy valid. digest='+v.policyDigest};
        const current=loadHistoricalPolicy(root,{...deps,now});
        const failures=policyRenewalFailures(v.policy,current.policy,{refresh:true});
        if(failures.length)return {kind:'error' as const,text:'DCO policy schema valid; update preflight FAILED: '+failures.join(', ')};
        try{
          const host=verifyHostPolicy(stateForPolicy(root,v.policy,deps),{...deps,now});
          if(host.recordConflict)return {kind:'error' as const,text:'DCO policy host preflight FAILED: record_conflict'};
        }catch(error){return {kind:'error' as const,text:'DCO policy host preflight FAILED: '+hostFailure(error)};}
        return {kind:'success' as const,text:'DCO policy valid. digest='+v.policyDigest+'; update preflight PASS'};
      }
      if(action==='install'&&existsSync(join(root,'policy.json')))return {kind:'error' as const,text:'DCO policy already installed; use update.'};
      try{const host=verifyHostPolicy(stateForPolicy(root,v.policy,deps),{...deps,now});if(host.recordConflict)return {kind:'error' as const,text:outcomeText('record_conflict')};}
      catch(error){return {kind:'error' as const,text:outcomeText(hostFailure(error))};}
      if(action==='update'){
        const current=loadHistoricalPolicy(root,{...deps,now});
        const failures=policyRenewalFailures(v.policy,current.policy,{refresh:true});
        if(failures.length)return {kind:'error' as const,text:'DCO_DAILY_POLICY_UPDATE_REJECTED: '+failures.join(', ')};
        try{validatePolicyRenewal(v.policy,current.policy,{refresh:true});}catch(error){
          return {kind:'error' as const,text:'DCO_DAILY_POLICY_UPDATE_REJECTED: '+String((error as Error)?.message??'continuity')};
        }
        archiveDailyPolicy(root,current,deps);
        writeFileSync(join(root,'policy.json'),JSON.stringify(v.policy),'utf8');
        removeExpertAuthority(root);
        const enabled=join(root,'daily.enabled');if(existsSync(enabled))unlinkSync(enabled);
        return {kind:'success' as const,text:'DCO policy updated. digest='+v.policyDigest+'; prior policy retained; run /dco expert enable.'};
      }
      writeNew(join(root,'policy.json'),JSON.stringify(v.policy));
      return {kind:'success' as const,text:'DCO policy installed. digest='+v.policyDigest};
    }
    if(sub==='ready')return handleReady(root,deps,now);
    if(sub!=='consult')return {kind:'error' as const,text:'usage: /dco ready | consult [--dry-run] [--mode review] <task> | status | enable | disable | policy ...'};
    let state:DailyState;
    try{state=loadDailyState(root,{...deps,now});}catch{return {kind:'error' as const,text:outcomeText('policy_stale')};}
    if(!state.configured)return {kind:'error' as const,text:outcomeText('policy_missing')};
    if(state.disabled||!state.enabled)return {kind:'error' as const,text:outcomeText(state.disabled?'disabled':'not_configured')};
    let host:any;
    try{host=verifyHostPolicy(state,{...deps,now});}catch(error){return {kind:'error' as const,text:outcomeText(hostFailure(error))};}
    if(host.recordConflict)return {kind:'error' as const,text:outcomeText('record_conflict')};
    let parsed:any;
    try{parsed=parseConsult(tokens.slice(1));}catch{return {kind:'error' as const,text:outcomeText('mode_denied')};}
    let context:any;
    try{context=dailyContext(ctx,agent);}catch{return {kind:'error' as const,text:outcomeText('session_mismatch')};}
    return runDailyConsult(ctx,agent,state,host,context,parsed,root,deps,signal,now);
  }catch{
    return {kind:'error' as const,text:outcomeText('process_error')};
  }
}

function contextFor(ctx:any,agent:any){return dailyContext(ctx,agent);}
