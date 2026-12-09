import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {dailyPolicy,observeResponse,depsFor,canonicalLedger,installPolicy,unresolvedManualAttempt,workspace,sha} from './fixtures/daily.ts';
import {canonical} from '../src/contracts.ts';
import {loadDailyState,enableExpert,disableExpert,expertStatus,refreshExpert,policyRenewalFailures,handleDailyCommand,dailyConsultApplicability} from '../src/consult/daily-host.ts';
import {dailyContext} from './fixtures/daily.ts';
import {authorityContinuityFailures,authorityFromPolicy,readExpertAuthority,EXPERT_AUTHORITY_FILE,prepareExpertEvidence} from '../src/consult/expert-availability.ts';
import {prepareDailyPolicy} from '../scripts/prepare-daily-policy.ts';
import {validateDailyPolicy} from '../src/consult/daily-policy.ts';
import {apply as coopApply} from '../src/dsh/coop-tool.ts';
import {TelemetryStore} from '../src/telemetry/store.ts';
import {setTelemetryStore} from '../src/telemetry/current.ts';

const hash=(path:string)=>readFileSync(path,'utf8');
function snapshot(root:string){
  const out:Record<string,string>={};
  for(const name of readdirSync(root).sort())out[name]=hash(join(root,name));
  return out;
}
function coopHarness(root:string,deps:any){
  let tool:any;
  const session={id:'authority-consult-session',snapshotEvents:()=>[]};
  const agent={session,model:{current:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  const tools=[{name:'read',description:'Read',parameters:{type:'object'}}];
  const retention={sessionPersistence:true,sessionQuery:true,sessionProjections:true,storage:true,attachments:false};
  const ctx={tools:{register:(definition:any)=>{tool=definition;return()=>{};},schemas:()=>tools},
    llm:{listProviders:()=>[{id:'deepseek-account'}]},workingDirectory:{get:()=>process.cwd()},
    get:(name:string)=>retention[name as keyof typeof retention]??false,effect:(fn:any)=>fn(),
    userQuestions:{ask:async()=>({answers:[{id:'dco-consult-approval',selected:['Approve']}]})},
    agentDefaultModel:{currentSelection:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  coopApply(ctx,{root,deps});
  return {tool,agent};
}

test('persistent authority survives elapsed policy window without /dco ready',()=>{
  const ws=workspace();try{
    const old=Date.now()-2*3600000,policy=dailyPolicy(ws.folders,old);
    installPolicy(ws.daily,policy,old,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));
    const enabled=enableExpert(ws.daily,{...deps,now:old});
    assert.match(enabled.text,/persistent availability enabled/);
    assert.ok(readExpertAuthority(ws.daily),'authority persisted');
    const state=loadDailyState(ws.daily,{...deps,now:Date.now()});
    assert.equal(state.enabled,true);
    assert.ok(state.enabledState.expiresAt>Date.now());
    assert.ok(state.policy.issuedAt>Date.now()-60000,'internally derived current context');
  }finally{ws.cleanup();}
});

test('owner disable is persistent across fresh state loads',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));
    assert.match(enableExpert(ws.daily,{...deps,now}).text,/persistent availability enabled/);
    assert.match(disableExpert(ws.daily,{...deps,now}).text,/authority revoked/);
    assert.equal(loadDailyState(ws.daily,{...deps,now}).disabled,true);
    assert.equal(loadDailyState(ws.daily,{...deps,now}).enabled,false);
    assert.equal(readExpertAuthority(ws.daily),null);
  }finally{ws.cleanup();}
});

test('status is read-only and reports ready without remote work',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));
    enableExpert(ws.daily,{...deps,now});
    const before=snapshot(ws.daily);
    const ledger=join(canonicalLedger(ws.folders),'manual-execution.sqlite'),ledgerBefore=readFileSync(ledger);
    const status=expertStatus(ws.daily,{...deps,now});
    const after=snapshot(ws.daily);
    assert.match(status.text,/DCO expert: READY/);
    assert.deepEqual(after,before);
    assert.deepEqual(readFileSync(ledger),ledgerBefore);
  }finally{ws.cleanup();}
});

test('doctor evidence older than 24h blocks derivation and dispatch readiness',()=>{
  const ws=workspace();try{
    const old=Date.now()-25*3600000,policy=dailyPolicy(ws.folders,old);
    installPolicy(ws.daily,policy,old,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));
    assert.match(enableExpert(ws.daily,{...deps,now:old}).text,/persistent availability enabled/);
    assert.throws(()=>loadDailyState(ws.daily,{...deps,now:Date.now()}),/doctor observation expired/);
    const status=expertStatus(ws.daily,{...deps,now:Date.now()});
    assert.match(status.text,/DOCTOR_EXPIRED/);
  }finally{ws.cleanup();}
});

test('configuration, implementation and response continuity failures are named',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now),validated=validateDailyPolicy(policy,now).policy;
    const authority=authorityFromPolicy(validated,validateDailyPolicy(policy,now).policyDigest,now);
    const changed=structuredClone(validated);
    changed.executableDigest='a'.repeat(64);changed.implementationDigest='b'.repeat(64);
    changed.configurationDigest='c'.repeat(64);changed.responseCompatibility.resultDigest='d'.repeat(64);
    const failures=authorityContinuityFailures(authority,changed,validateDailyPolicy(policy,now).policyDigest,now);
    assert.ok(failures.includes('executableDigest'));
    assert.ok(failures.includes('implementationDigest'));
    assert.ok(failures.includes('configurationDigest'));
    assert.ok(failures.includes('responseCompatibility.resultDigest'));
  }finally{ws.cleanup();}
});

test('renewal preflight names a retained registry observation regression',()=>{
  const ws=workspace();try{
    const now=Date.now(),current=dailyPolicy(ws.folders,now),next=structuredClone(current);
    const windows=next.configuration.externalSources.find((source:any)=>source.kind==='windows-registry');
    windows.observedAt-=1;
    assert.deepEqual(policyRenewalFailures(next,current,{refresh:true}),['source.windows-registry.observedAt']);
  }finally{ws.cleanup();}
});

test('derived authority keeps the per-call applicability stable across minutes',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));enableExpert(ws.daily,{...deps,now});
    const a=loadDailyState(ws.daily,{...deps,now}),b=loadDailyState(ws.daily,{...deps,now:now+5*60000});
    const ctx={},agent={session:{id:'stable-call'}},context=dailyContext(ws.consult,'stable-call');
    const input={task:'Review a public-safe architecture question.',mode:'consult' as const,dryRun:false};
    assert.equal(a.policyDigest,b.policyDigest);
    assert.equal(dailyConsultApplicability(ctx,agent,a,context,input,'call-stable'),
      dailyConsultApplicability(ctx,agent,b,context,input,'call-stable'));
  }finally{ws.cleanup();}
});

test('owner command surface enables, reports and disables persistent authority',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));
    const base={ctx:{} as any,agent:{session:{id:'expert-command'}} as any,signal:new AbortController().signal,root:ws.daily,deps};
    const enabled=await handleDailyCommand({...base,line:'expert enable'});
    assert.equal(enabled.kind,'success',enabled.text);assert.match(enabled.text,/persistent availability enabled/);
    const ready=await handleDailyCommand({...base,line:'expert status'});
    assert.match(ready.text,/DCO expert: READY/);
    const disabled=await handleDailyCommand({...base,line:'expert disable'});
    assert.equal(disabled.kind,'success',disabled.text);
    const after=await handleDailyCommand({...base,line:'expert status'});
    assert.match(after.text,/OWNER_DISABLED/);
    const revokedReady=await handleDailyCommand({...base,line:'ready'});
    assert.equal(revokedReady.kind,'error');assert.match(revokedReady.text,/revoked/);
    const legacyEnable=await handleDailyCommand({...base,line:'enable'});
    assert.equal(legacyEnable.kind,'error');assert.match(legacyEnable.text,/revoked/);
  }finally{ws.cleanup();}
});

test('evidence preparation preserves the latest retained registry observation',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    const base={approval:{configurationDigest:policy.configurationDigest},configuration:structuredClone(policy.configuration),
      attestations:policy.attestations};
    const windows=base.configuration.externalSources.find((source:any)=>source.kind==='windows-registry');
    windows.observedAt-=10000;
    const observation={observedAt:now,diagnostic:'claude_doctor',remoteStatus:'reported_none_configured',
      organizationPolicy:'reported_loaded',changeStatus:'no_known_change',compatibility:'no_known_incompatibility',
      ownerAttested:true,limitations:'Sanitized synthetic observation for evidence helper regression.'};
    const prepared=prepareExpertEvidence(policy,base,JSON.stringify(observation),now);
    const currentWindows=policy.configuration.externalSources.find((source:any)=>source.kind==='windows-registry');
    assert.equal(prepared.registryObservedAt,currentWindows.observedAt);
    assert.ok(prepared.observedAt>=now-1);
    const missingStatus={...observation,remoteStatus:undefined};
    assert.throws(()=>prepareExpertEvidence(policy,base,JSON.stringify(missingStatus),now),/evidence status denied/);
  }finally{ws.cleanup();}
});

test('failed authority write leaves the disabled fence intact',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    writeFileSync(join(ws.daily,'daily.disabled'),'disabled','utf8');
    mkdirSync(join(ws.daily,EXPERT_AUTHORITY_FILE));
    const result=enableExpert(ws.daily,{...depsFor(ws,canonicalLedger(ws.folders)),now});
    assert.match(result.text,/failed closed/);
    assert.equal(readFileSync(join(ws.daily,'daily.disabled'),'utf8'),'disabled');
    assert.equal(loadDailyState(ws.daily,{...depsFor(ws,canonicalLedger(ws.folders)),now}).disabled,true);
  }finally{ws.cleanup();}
});

test('READY and HOLD are mutually exclusive for status',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));
    const disabled=expertStatus(ws.daily,{...deps,now});
    assert.equal(disabled.text.includes('DCO expert: READY'),false);
    assert.equal(disabled.text.includes('DCO expert: HOLD'),true);
    writeFileSync(join(ws.daily,'daily.disabled'),'disabled','utf8');
    const revoked=expertStatus(ws.daily,{...deps,now});
    assert.equal(revoked.text.includes('DCO expert: READY'),false);
    assert.equal(revoked.text.includes('DCO expert: HOLD'),true);
  }finally{ws.cleanup();}
});

test('disable and re-enable changes generation and invalidates old applicability',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));enableExpert(ws.daily,{...deps,now});
    const first=loadDailyState(ws.daily,{...deps,now}),context=dailyContext(ws.consult,'generation-call');
    const input={task:'Review a public-safe generation question.',mode:'consult' as const,dryRun:false};
    const oldBinding=dailyConsultApplicability({}, {session:{id:'generation-call'}}, first, context, input, 'generation-call');
    assert.equal(first.authorityGeneration,readExpertAuthority(ws.daily)?.generation);
    disableExpert(ws.daily,{...deps,now});enableExpert(ws.daily,{...deps,now});
    const second=loadDailyState(ws.daily,{...deps,now});
    assert.notEqual(second.authorityGeneration,first.authorityGeneration);
    const newBinding=dailyConsultApplicability({}, {session:{id:'generation-call'}}, second, context, input, 'generation-call');
    assert.notEqual(oldBinding,newBinding);
  }finally{ws.cleanup();}
});

test('refresh guidance follows the actual blocker',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));
    const missing=refreshExpert(ws.daily,{...deps,now});
    assert.match(missing.text,/authority is missing/);assert.doesNotMatch(missing.text,/official claude doctor/);
    writeFileSync(join(ws.daily,'daily.disabled'),'disabled','utf8');
    const disabled=refreshExpert(ws.daily,{...deps,now});
    assert.match(disabled.text,/OWNER_DISABLED_OR_REVOKED/);assert.doesNotMatch(disabled.text,/official claude doctor/);
  }finally{ws.cleanup();}
});

test('complete cooperative path works after the original hourly policy window',async()=>{
  const ws=workspace(),telemetryRoot=mkdtempSync(join(tmpdir(),'authority-telemetry-'));
  try{
    const store=new TelemetryStore(telemetryRoot);setTelemetryStore(store);
    const old=Date.now()-2*3600000,policy=dailyPolicy(ws.folders,old);
    installPolicy(ws.daily,policy,old,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));
    assert.match(enableExpert(ws.daily,{...deps,now:old}).text,/persistent availability enabled/);
    const h=coopHarness(ws.daily,deps);
    const result=await h.tool.execute({task:'Review a public-safe availability tradeoff.'},
      {agent:h.agent,callId:'authority-consult-call',signal:new AbortController().signal});
    assert.equal(result.status,'completed',JSON.stringify(result));
    assert.ok(result.candidate&&result.candidate.length>0);
    const stats=store.stats('last','authority-consult-session').text;
    assert.match(stats,/observed consultation proposals: 1/);
    assert.match(stats,/completed=1/);
  }finally{setTelemetryStore(undefined);ws.cleanup();rmSync(telemetryRoot,{recursive:true,force:true});}
});

test('invalid authority path is HOLD, never READY',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));enableExpert(ws.daily,{...deps,now});
    const authorityPath=join(ws.daily,EXPERT_AUTHORITY_FILE);
    rmSync(authorityPath,{force:true});mkdirSync(authorityPath);
    const status=expertStatus(ws.daily,{...deps,now});
    assert.equal(status.text.includes('DCO expert: READY'),false);
    assert.equal(status.text.includes('DCO expert: HOLD'),true);
    assert.match(status.text,/EXPERT_AUTHORITY_INVALID/);
  }finally{ws.cleanup();}
});

test('repeated enable is idempotent and preserves generation',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));enableExpert(ws.daily,{...deps,now});
    const generation=readExpertAuthority(ws.daily)?.generation;
    const again=enableExpert(ws.daily,{...deps,now});
    assert.match(again.text,/already enabled/);
    assert.equal(readExpertAuthority(ws.daily)?.generation,generation);
  }finally{ws.cleanup();}
});

test('last-stage enable fault keeps the disabled fence and never falls back to legacy enabled',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,true);observeResponse(ws.folders,policy);
    const deps={...depsFor(ws,canonicalLedger(ws.folders)),transitionFault:(stage:string)=>{
      if(stage==='expert-before-fence-removal')throw Error('synthetic final fault');
    }};
    const result=enableExpert(ws.daily,{...deps,now});
    assert.match(result.text,/failed closed/);
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),true);
    assert.equal(readExpertAuthority(ws.daily),null);
    const state=loadDailyState(ws.daily,{...deps,now});
    assert.equal(state.disabled,true);assert.equal(state.enabled,false);
  }finally{ws.cleanup();}
});

test('authority root ACL denial is HOLD, never READY',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const deps=depsFor(ws,canonicalLedger(ws.folders));enableExpert(ws.daily,{...deps,verifyRoot:false,now});
    const status=expertStatus(ws.daily,{...deps,verifyRoot:true,now});
    assert.equal(status.text.includes('DCO expert: READY'),false);
    assert.equal(status.text.includes('DCO expert: HOLD'),true);
  }finally{ws.cleanup();}
});

test('evidence helper -> prepareDailyPolicy -> continuity preflight is complete offline',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    policy.inputDigest=sha(canonical({scope:'daily-public-safe-text'}));
    policy.sessionDigest=sha(canonical({scope:'daily-caller-session'}));
    policy.dshConfigDigest=sha(canonical({scope:'daily-caller-context'}));
    const base={approval:{policyAdopted:true,resourceAuthorized:true,nativeRoute:true,noTools:true,retentionApproved:true,
      noMaterialConflict:true,residualRiskAuthorized:true,allocationAuthorized:true,manualApproved:true,implementationReviewed:true,
      disclosureAuthorized:true,resourceDigest:policy.resourceDigest,executable:policy.executable,executableDigest:policy.executableDigest,
      executableVersion:policy.executableVersion,model:policy.model,coverageDigest:policy.coverageDigest,
      responseEvidenceDigest:policy.responseCompatibility.resultDigest,configurationDigest:policy.configurationDigest,
      coordinatorProvider:policy.coordinatorProvider,coordinatorModel:policy.coordinatorModel,economicEvidence:policy.economicEvidence,
      baseline:policy.baseline},configuration:structuredClone(policy.configuration),attestations:policy.attestations};
    const observation={observedAt:now,diagnostic:'claude_doctor',remoteStatus:'reported_none_configured',
      organizationPolicy:'reported_loaded',changeStatus:'no_known_change',compatibility:'no_known_incompatibility',
      ownerAttested:true,limitations:'Sanitized synthetic observation for CLI helper offline regression.'};
    const refreshed=prepareExpertEvidence(policy,base,JSON.stringify(observation),now);
    const prepared=prepareDailyPolicy(refreshed.evidence,{folders:ws.folders,responseObservedAt:policy.responseCompatibility.observedAt,
      implementationReview:policy.implementationReview.referenceDigest,reviewObservedAt:policy.implementationReview.observedAt,
      now,cooperativeAuthorized:true});
    assert.deepEqual(policyRenewalFailures(prepared.policy,policy,{refresh:true}),[]);
  }finally{ws.cleanup();}
});

test('unresolved ledger attempt blocks persistent enable',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);const root=canonicalLedger(ws.folders);observeResponse(ws.folders,policy);unresolvedManualAttempt(ws.folders,policy);
    const result=enableExpert(ws.daily,{...depsFor(ws,root),now});
    assert.match(result.text,/unresolved attempt/);
    assert.equal(readExpertAuthority(ws.daily),null);
  }finally{ws.cleanup();}
});
