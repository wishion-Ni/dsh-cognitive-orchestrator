import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {dailyPolicy,observeResponse,depsFor,canonicalLedger,installPolicy,unresolvedManualAttempt,workspace} from './fixtures/daily.ts';
import {loadDailyState,enableExpert,disableExpert,expertStatus,policyRenewalFailures,handleDailyCommand,dailyConsultApplicability} from '../src/consult/daily-host.ts';
import {dailyContext} from './fixtures/daily.ts';
import {authorityContinuityFailures,authorityFromPolicy,readExpertAuthority,EXPERT_AUTHORITY_FILE} from '../src/consult/expert-availability.ts';
import {validateDailyPolicy} from '../src/consult/daily-policy.ts';

const hash=(path:string)=>readFileSync(path,'utf8');
function snapshot(root:string){
  const out:Record<string,string>={};
  for(const name of readdirSync(root).sort())out[name]=hash(join(root,name));
  return out;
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
    const status=expertStatus(ws.daily,{...deps,now});
    const after=snapshot(ws.daily);
    assert.match(status.text,/DCO expert: READY/);
    assert.deepEqual(after,before);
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
