import {createHash,randomUUID} from 'node:crypto';
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {canonical} from '../../src/contracts.ts';
import {implementationDigest} from '../../src/consult/code-integrity.ts';
import {
  manualExecutionEnvironment,manualEnvironmentDigest,officialClientObservationDigest,officialClientProvenanceDigest,
} from '../../src/consult/config-evidence.ts';
import {ManualAttemptRecord} from '../../src/consult/manual-record.ts';
import {manualArgv} from '../../src/consult/manual-manifest.ts';
import {DAILY_ATTESTATION_KINDS,DAILY_RECIPIENT_SCOPE,validateDailyPolicy} from '../../src/consult/daily-policy.ts';

(globalThis as any).__DCO_OFFLINE_GUARD__ ??= {r7SyntheticChild:true};

export const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
export const shaFile=(p:string)=>sha(readFileSync(p));
export const fixturePath=fileURLToPath(new URL('./claude-synthetic.cjs',import.meta.url));

export function workspace(){
  const base=mkdtempSync(join(tmpdir(),'dco-daily-'));
  const folders={profile:join(base,'profile'),appData:join(base,'appdata'),localAppData:join(base,'local'),
    programData:join(base,'programData'),programFiles:join(base,'programFiles')};
  for(const p of Object.values(folders))mkdirSync(p,{recursive:true});
  const consult=join(folders.localAppData,'DCO','consult-private');
  mkdirSync(join(consult,'work'),{recursive:true});mkdirSync(join(consult,'temp'),{recursive:true});
  const daily=join(consult,'daily');mkdirSync(daily);
  return {base,folders,consult,daily,cleanup(){try{rmSync(base,{recursive:true,force:true,maxRetries:10,retryDelay:50});}catch{}}};
}
export function canonicalLedger(folders:any){
  const root=join(folders.localAppData,'DCO','consult-private');
  try{const db=new ManualAttemptRecord(root,'open');db.close();}catch{const db=new ManualAttemptRecord(root,'create');db.close();}
  return root;
}
export function observeResponse(folders:any,policy:any){
  const root=canonicalLedger(folders),db=new ManualAttemptRecord(root,'open');
  const binding={taskDigest:sha('observation-task'),resourceDigest:policy.resourceDigest,grantDigest:sha('observation-grant'),
    authorizationDigest:sha('observation-authorization'),allocationDigest:sha('observation-allocation'),purpose:'observation' as const,
    executableDigest:policy.executableDigest,attemptId:randomUUID()};
  try{db.begin(binding);db.observe(binding,policy.responseCompatibility.resultDigest,'observed','object');}finally{db.close();}
  return root;
}
export function unresolvedManualAttempt(folders:any,policy:any){
  const root=canonicalLedger(folders),db=new ManualAttemptRecord(root,'open');
  const binding={taskDigest:sha('manual-unresolved-task'),resourceDigest:policy.resourceDigest,grantDigest:sha('manual-grant'),
    authorizationDigest:sha('manual-authorization'),allocationDigest:sha('manual-allocation'),purpose:'manual' as const,
    executableDigest:policy.executableDigest,attemptId:randomUUID()};
  try{db.begin(binding);}finally{db.close();}
  return binding;
}
function validConfiguration(folders:any,now:number,resourceDigest:string,executableDigest:string,environmentDigest:string,
  implementation:string,model:string,coverageDigest:string,inputDigest:string,sessionDigest:string,dshConfigDigest:string){
  const settingsPath=join(folders.profile,'settings.json');
  writeFileSync(settingsPath,'{"permissions":{}}\n','utf8');
  const st=lstatSync(settingsPath);
  const observedAt=now-2000,applicableAt=now-1000,reportDigest=sha('report');
  const server:any={kind:'server-managed',assertion:'official_client_observed',evidenceDigest:coverageDigest,observedAt,applicableAt,
    resourceDigest,route:'native_team_subscription',executableDigest,executableVersion:'2.1.334',environmentDigest,
    diagnostic:'claude_doctor',remoteStatus:'reported_none_configured',organizationPolicy:'not_reported',
    reportDigest,provenanceDigest:officialClientProvenanceDigest(reportDigest,observedAt),observationDigest:'',
    limitations:'Synthetic daily test does not claim complete hooks or destinations.',
    hookCoverage:'unknown',destinationCoverage:'unknown',scope:'ordinary_public_safe_p0',state:'current',
    changeStatus:'no_known_change',compatibility:'no_known_incompatibility',inputDigest,recipientSessionDigest:sessionDigest,
    recipientContextDigest:dshConfigDigest,implementationDigest:implementation,argvDigest:sha(JSON.stringify(manualArgv(model)))};
  server.observationDigest=officialClientObservationDigest(server);
  return {version:1,entries:[{ctimeMs:st.ctimeMs,exists:true,mtimeMs:st.mtimeMs,path:settingsPath,size:st.size}],
    externalSources:[{kind:'windows-registry',assertion:'operator-attested',evidenceDigest:coverageDigest,observedAt,applicableAt:now-1000},server]};
}
export function dailyPolicy(folders:any,now=Date.now(),overrides:any={}){
  const executable=process.execPath,resourceDigest=sha('daily-test-resource');
  const {cwd,env}=manualExecutionEnvironment(folders),environmentDigest=manualEnvironmentDigest(cwd,env);
  const coverageDigest=sha('coverage'),inputDigest=sha('daily-input-scope'),sessionDigest=sha('daily-session-scope'),
    dshConfigDigest=sha('daily-context-scope'),implementation=implementationDigest(),model='claude-sonnet-4-6',
    executableDigest=shaFile(executable);
  const configuration=validConfiguration(folders,now,resourceDigest,executableDigest,environmentDigest,implementation,model,
    coverageDigest,inputDigest,sessionDigest,dshConfigDigest);
  const reviewReference=sha('implementation-review'),reviewObservedAt=now-2000;
  const implementationReviewDigest=sha(canonical({implementationDigest:implementation,referenceDigest:reviewReference,
    observedAt:reviewObservedAt}));
  const policy={version:2,mode:'daily',resourceDigest,nativeRoute:'native_team_subscription',provider:'official-claude-code',
    adapterVersion:'official-cli-2.1.334',executable,executableDigest,executableVersion:'2.1.334',
    model,coordinatorProvider:'deepseek-account',coordinatorModel:'deepseek-flash',classification:'public-safe',
    argvDigest:sha(JSON.stringify(manualArgv(model))),environmentDigest,configuration,
    configurationDigest:sha(JSON.stringify(configuration)),coverageDigest,
    economicEvidence:{kind:'owner_attested_quota_stop',resourceDigest,route:'native_team_subscription',
      assertion:'allowance_exhaustion_stops_without_extra_charge',source:'resource_user',sourceDigest:sha('owner'),
      confirmedAt:now-2000,observedAt:null,scope:'ordinary_public_safe_p0',
      limitations:'Synthetic daily test is not a billing guarantee.',state:'current'},
    responseCompatibility:{verified:true,resultDigest:sha('response'),observedAt:now-7*86400000,
      executableDigest,resourceDigest,state:'current',scope:'ordinary_public_safe_p0'},
    implementationDigest:implementation,implementationReview:{referenceDigest:reviewReference,observedAt:reviewObservedAt},
    implementationReviewDigest,recipientScope:DAILY_RECIPIENT_SCOPE,toolScope:'none',fileInputs:false,
    ownerDomain:'personal',scopes:[],baseline:'e4bf60fd5ff8ad93a4b2c02d2c72dce53027ad18',
    inputDigest,sessionDigest,dshConfigDigest,resourceAuthorized:true,residualRiskAuthorized:true,disclosureAuthorized:true,noTools:true,
    cooperativeAuthorized:true,
    attestations:DAILY_ATTESTATION_KINDS.map(kind=>({kind,summary:'Stable daily test attestation for '+kind+' is current for this scope.',
      referenceDigest:kind==='implementationReviewed'?reviewReference:sha(kind),
      observedAt:kind==='implementationReviewed'?reviewObservedAt:now-2000})),issuedAt:now-1000,expiresAt:now+3590000,...overrides};
  return policy;
}
export function installPolicy(dailyRoot:string,policy:any,now=Date.now(),enabled=true){
  const v=validateDailyPolicy(policy,now);
  writeFileSync(join(dailyRoot,'policy.json'),JSON.stringify(v.policy),'utf8');
  if(enabled)writeFileSync(join(dailyRoot,'daily.enabled'),JSON.stringify({version:1,policyDigest:v.policyDigest,enabledAt:now-1000,expiresAt:Math.min(now+3590000,policy.expiresAt)}),'utf8');
  return v;
}
export function dailyContext(cwd:string,sessionId='session-daily-test-1'){
  const selection={provider:'deepseek-account',model:'deepseek-flash'};
  const tools=[{name:'read',description:'Read a file',parameters:{type:'object'}},{name:'glob',description:'Find files',parameters:{}}];
  const providers=[{id:'deepseek-account'}];
  const retention=[['sessionPersistence',true],['sessionQuery',true],['sessionProjections',true],['storage',true],['attachment',false]];
  const expected={selection,tools,providers,retention};
  return {sessionId,cwd,selection,tools,providers,retention,expected,config:canonical(expected)};
}
export function depsFor(ws:any,ledgerRoot:string,argv=[fixturePath,'normal']){
  return {folders:ws.folders,ledgerRoot,verifyRoot:false,verifyExecutable:()=>{},argv};
}
