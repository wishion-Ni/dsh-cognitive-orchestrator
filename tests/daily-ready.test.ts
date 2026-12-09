import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,rmdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {canonical} from '../src/contracts.ts';
import {handleDailyCommand} from '../src/consult/daily-host.ts';
import {implementationDigest} from '../src/consult/code-integrity.ts';
import {canonicalLedger,dailyPolicy,depsFor,installPolicy,observeResponse,sha,unresolvedManualAttempt,workspace} from './fixtures/daily.ts';

function harness(){
  const session={id:'session-daily-ready-1',snapshotEvents:()=>[]};
  const model={current:()=>({provider:'deepseek-account',model:'deepseek-flash'})};
  const agent={session,model};
  const tools=[{name:'read',description:'Read a file',parameters:{type:'object'}}];
  const providers=[{id:'deepseek-account'}];
  const retention={sessionPersistence:true,sessionQuery:true,sessionProjections:true,storage:true,attachments:false};
  const ctx={tools:{schemas:()=>tools},llm:{listProviders:()=>providers},workingDirectory:{get:()=>process.cwd()},
    get:(name:string)=>retention[name as keyof typeof retention]??false,effect:(fn:any)=>fn(),
    agentDefaultModel:{currentSelection:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  return {ctx,agent};
}

function ready(ws:any,h:any,now:number,deps:any={}){
  return handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'ready',signal:new AbortController().signal,root:ws.daily,
    deps:{...depsFor(ws,canonicalLedger(ws.folders)),now,...deps}});
}

test('ready enables a current policy without renewal or evidence refresh',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const before=readFileSync(join(ws.daily,'policy.json'),'utf8');
    const h=harness(),r=await ready(ws,h,now);
    assert.equal(r.kind,'success',r.text);assert.match(r.text,/DCO_DAILY_READY/);assert.match(r.text,/enabled until/);
    assert.equal(readFileSync(join(ws.daily,'policy.json'),'utf8'),before,'current policy must not be rewritten');
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),true);
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),false);
  }finally{ws.cleanup();}
});

test('ready is idempotent when already validly enabled',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now,true);observeResponse(ws.folders,policy);
    const policyBefore=readFileSync(join(ws.daily,'policy.json'),'utf8');
    const enabledBefore=readFileSync(join(ws.daily,'daily.enabled'),'utf8');
    const h=harness(),r=await ready(ws,h,now);
    assert.equal(r.kind,'success',r.text);assert.match(r.text,/already enabled/);assert.match(r.text,/No renewal or write performed/);
    assert.equal(readFileSync(join(ws.daily,'policy.json'),'utf8'),policyBefore);
    assert.equal(readFileSync(join(ws.daily,'daily.enabled'),'utf8'),enabledBefore);
  }finally{ws.cleanup();}
});

test('ready renews an expired policy from retained evidence and enables it',async()=>{
  const ws=workspace();try{
    const now=Date.now(),oldNow=now-7200000,old=dailyPolicy(ws.folders,oldNow);
    writeFileSync(join(ws.daily,'policy.json'),JSON.stringify(old),'utf8');
    writeFileSync(join(ws.daily,'daily.disabled'),'disabled','utf8');
    observeResponse(ws.folders,old);
    const oldWindows=old.configuration.externalSources.find((s:any)=>s.kind==='windows-registry');
    const oldServer=old.configuration.externalSources.find((s:any)=>s.kind==='server-managed');
    const h=harness(),r=await ready(ws,h,now);
    assert.equal(r.kind,'success',r.text);assert.match(r.text,/policy renewed/);assert.match(r.text,/enabled until/);
    const renewed=JSON.parse(readFileSync(join(ws.daily,'policy.json'),'utf8'));
    assert.equal(renewed.issuedAt,now);assert.ok(renewed.expiresAt>now);
    const windows=renewed.configuration.externalSources.find((s:any)=>s.kind==='windows-registry');
    const server=renewed.configuration.externalSources.find((s:any)=>s.kind==='server-managed');
    assert.equal(windows.observedAt,oldWindows.observedAt,'original registry observation must be retained');
    assert.equal(windows.applicableAt,now,'registry applicability may be refreshed');
    assert.equal(server.observedAt,oldServer.observedAt,'doctor observation must be retained');
    assert.equal(server.applicableAt,now);
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),true);
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),false);
    assert.ok(readFileSync(join(ws.daily,'policies',sha(canonical(old))+'.json'),'utf8').length>0);
  }finally{ws.cleanup();}
});

test('ready refuses expired doctor evidence without writing policy or enablement',async()=>{
  const ws=workspace();try{
    const now=Date.now(),oldNow=now-25*3600000,old=dailyPolicy(ws.folders,oldNow);
    writeFileSync(join(ws.daily,'policy.json'),JSON.stringify(old),'utf8');
    observeResponse(ws.folders,old);
    const before=readFileSync(join(ws.daily,'policy.json'),'utf8');
    const h=harness(),r=await ready(ws,h,now);
    assert.equal(r.kind,'error');assert.match(r.text,/CONFIGURATION_DENIED|POLICY_STALE/);
    assert.match(r.text,/doctor/i);
    assert.equal(readFileSync(join(ws.daily,'policy.json'),'utf8'),before);
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false);
  }finally{ws.cleanup();}
});

test('ready refuses an implementation mismatch before any renewal write',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    policy.implementationDigest='0'.repeat(64);
    policy.implementationReviewDigest=sha(canonical({implementationDigest:policy.implementationDigest,
      referenceDigest:policy.implementationReview.referenceDigest,observedAt:policy.implementationReview.observedAt}));
    writeFileSync(join(ws.daily,'policy.json'),JSON.stringify(policy),'utf8');
    const before=readFileSync(join(ws.daily,'policy.json'),'utf8');
    const h=harness(),r=await ready(ws,h,now);
    assert.equal(r.kind,'error');assert.match(r.text,/IMPLEMENTATION_DENIED/);
    assert.equal(readFileSync(join(ws.daily,'policy.json'),'utf8'),before);
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false);
  }finally{ws.cleanup();}
});

test('ready refuses an unresolved canonical ledger attempt even when enabled',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now,true);observeResponse(ws.folders,policy);
    unresolvedManualAttempt(ws.folders,policy);
    const h=harness(),r=await ready(ws,h,now);
    assert.equal(r.kind,'error');assert.match(r.text,/RECORD_CONFLICT/);
  }finally{ws.cleanup();}
});

test('ready fails closed when host revalidation fails after an expired policy',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=dailyPolicy(ws.folders,now-7200000);
    writeFileSync(join(ws.daily,'policy.json'),JSON.stringify(old),'utf8');
    observeResponse(ws.folders,old);
    const before=readFileSync(join(ws.daily,'policy.json'),'utf8');
    const h=harness(),r=await ready(ws,h,now,{verifyConfiguration:()=>{throw Error('configuration changed');}});
    assert.equal(r.kind,'error');assert.match(r.text,/CONFIGURATION_DENIED/);
    assert.equal(readFileSync(join(ws.daily,'policy.json'),'utf8'),before);
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false);
  }finally{ws.cleanup();}
});

test('ready reports implementation identity and evidence validity in its output',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const h=harness(),r=await ready(ws,h,now);
    assert.equal(r.kind,'success',r.text);
    assert.match(r.text,/doctor observation/);assert.match(r.text,/windows-registry/);
    assert.match(r.text,/response compatibility: retained/);
    assert.equal(implementationDigest().length,64);
  }finally{ws.cleanup();}
});

test('ready clears an explicit disabled marker when the human invokes it',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    writeFileSync(join(ws.daily,'daily.disabled'),'disabled','utf8');
    const h=harness(),r=await ready(ws,h,now);
    assert.equal(r.kind,'success',r.text);assert.match(r.text,/enabled until/);
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),false);
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),true);
  }finally{ws.cleanup();}
});

test('ready rolls back a renewed policy when enablement fails',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=dailyPolicy(ws.folders,now-7200000);
    writeFileSync(join(ws.daily,'policy.json'),JSON.stringify(old),'utf8');observeResponse(ws.folders,old);
    const before=readFileSync(join(ws.daily,'policy.json'),'utf8');
    let checks=0;
    const h=harness(),r=await ready(ws,h,now,{verifyConfiguration:()=>{checks++;if(checks>1)throw Error('configuration changed');}});
    assert.equal(r.kind,'error');assert.match(r.text,/CONFIGURATION_DENIED/);
    assert.ok(checks>=2,'pre-check and enable revalidation both ran');
    assert.equal(readFileSync(join(ws.daily,'policy.json'),'utf8'),before,'failed enablement must not leave a renewed policy');
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false,'failed enablement must not leave enablement');
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),true,'failed transition must leave the fence');
  }finally{ws.cleanup();}
});

test('ready keeps the fence when the enabled-state write hits a real filesystem conflict',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now),policyPath=join(ws.daily,'policy.json'),enabledPath=join(ws.daily,'daily.enabled');
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const before=readFileSync(policyPath,'utf8');
    const h=harness(),r=await ready(ws,h,now,{transitionFault:(stage:string)=>{if(stage==='after-host-verify')mkdirSync(enabledPath);}});
    assert.equal(r.kind,'error',r.text);
    assert.equal(readFileSync(policyPath,'utf8'),before,'policy must be unchanged when enablement write fails');
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),true,'failed enablement write must leave the fence');
    assert.equal(existsSync(enabledPath),true);
    rmdirSync(enabledPath);
  }finally{ws.cleanup();}
});

test('ready leaves the fence after an interruption between policy and enable writes',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=dailyPolicy(ws.folders,now-7200000),policyPath=join(ws.daily,'policy.json');
    writeFileSync(policyPath,JSON.stringify(old),'utf8');observeResponse(ws.folders,old);
    const before=readFileSync(policyPath,'utf8');
    const h=harness(),r=await ready(ws,h,now,{transitionFault:(stage:string)=>{if(stage==='after-policy-write')throw Error('interrupted');}});
    assert.equal(r.kind,'error');
    assert.equal(readFileSync(policyPath,'utf8'),before,'interrupted transition must restore the prior policy');
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false);
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),true,'interrupted transition must leave the fence');
  }finally{ws.cleanup();}
});

test('ready leaves the fence after an interruption between enable and fence removal',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=dailyPolicy(ws.folders,now-7200000),policyPath=join(ws.daily,'policy.json');
    writeFileSync(policyPath,JSON.stringify(old),'utf8');observeResponse(ws.folders,old);
    const before=readFileSync(policyPath,'utf8');
    const h=harness(),r=await ready(ws,h,now,{transitionFault:(stage:string)=>{if(stage==='after-enabled-write')throw Error('interrupted');}});
    assert.equal(r.kind,'error');
    assert.equal(readFileSync(policyPath,'utf8'),before);
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false,'interrupted enablement must be removed');
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),true);
  }finally{ws.cleanup();}
});

test('ready leaves the fence after a late pre-commit fault',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=dailyPolicy(ws.folders,now-7200000),policyPath=join(ws.daily,'policy.json');
    writeFileSync(policyPath,JSON.stringify(old),'utf8');observeResponse(ws.folders,old);
    const before=readFileSync(policyPath,'utf8');
    const h=harness(),r=await ready(ws,h,now,{transitionFault:(stage:string)=>{if(stage==='after-verify')throw Error('interrupted');}});
    assert.equal(r.kind,'error');
    assert.equal(readFileSync(policyPath,'utf8'),before);
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false);
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),true,'pre-commit fault must leave the fence');
  }finally{ws.cleanup();}
});

test('ready refuses a valid disabled policy with an unresolved ledger attempt',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now),policyPath=join(ws.daily,'policy.json');
    installPolicy(ws.daily,policy,now,false);writeFileSync(join(ws.daily,'daily.disabled'),'disabled','utf8');
    observeResponse(ws.folders,policy);unresolvedManualAttempt(ws.folders,policy);
    const before=readFileSync(policyPath,'utf8');
    const h=harness(),r=await ready(ws,h,now);
    assert.equal(r.kind,'error');assert.match(r.text,/RECORD_CONFLICT/);
    assert.equal(readFileSync(policyPath,'utf8'),before);
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false);
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),true);
  }finally{ws.cleanup();}
});

test('ready refuses an expired renewable policy with an unresolved ledger attempt',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=dailyPolicy(ws.folders,now-7200000),policyPath=join(ws.daily,'policy.json');
    writeFileSync(policyPath,JSON.stringify(old),'utf8');observeResponse(ws.folders,old);
    unresolvedManualAttempt(ws.folders,old);
    const before=readFileSync(policyPath,'utf8');
    const h=harness(),r=await ready(ws,h,now);
    assert.equal(r.kind,'error');assert.match(r.text,/RECORD_CONFLICT/);
    assert.equal(readFileSync(policyPath,'utf8'),before,'conflict must reject before policy renewal');
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false);
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),true);
  }finally{ws.cleanup();}
});

test('a conflict appearing during final host revalidation refuses readiness',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now),policyPath=join(ws.daily,'policy.json');
    installPolicy(ws.daily,policy,now,false);observeResponse(ws.folders,policy);
    const before=readFileSync(policyPath,'utf8');
    const h=harness(),r=await ready(ws,h,now,{transitionFault:(stage:string)=>{
      if(stage==='after-enabled-write')unresolvedManualAttempt(ws.folders,policy);
    }});
    assert.equal(r.kind,'error');assert.match(r.text,/RECORD_CONFLICT/);
    assert.equal(readFileSync(policyPath,'utf8'),before);
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false,'final conflict must remove the new enablement');
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),true,'final conflict must leave the fence');
  }finally{ws.cleanup();}
});

test('ready checks state-file identity before renewing',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=dailyPolicy(ws.folders,now-7200000),policyPath=join(ws.daily,'policy.json');
    writeFileSync(policyPath,JSON.stringify(old),'utf8');observeResponse(ws.folders,old);
    const before=readFileSync(policyPath,'utf8');
    mkdirSync(join(ws.daily,'daily.enabled'));
    try{
      const h=harness(),r=await ready(ws,h,now);
      assert.equal(r.kind,'error');assert.match(r.text,/POLICY_STALE|CONFIGURATION_DENIED/);
      assert.equal(readFileSync(policyPath,'utf8'),before,'state-file rejection must precede renewal');
      assert.equal(existsSync(join(ws.daily,'daily.disabled')),false);
    }finally{rmdirSync(join(ws.daily,'daily.enabled'));}
  }finally{ws.cleanup();}
});

test('ready stays fail-closed when rollback itself cannot restore the old policy',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=dailyPolicy(ws.folders,now-7200000),policyPath=join(ws.daily,'policy.json');
    writeFileSync(policyPath,JSON.stringify(old),'utf8');observeResponse(ws.folders,old);
    const h=harness(),r=await ready(ws,h,now,{transitionFault:(stage:string)=>{
      if(stage==='after-policy-write'){rmSync(policyPath);mkdirSync(policyPath);throw Error('rollback failure');}
    }});
    assert.equal(r.kind,'error');
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),false,'failed rollback must not enable Daily');
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),true,'failed rollback must leave the fence');
    rmdirSync(policyPath);
  }finally{ws.cleanup();}
});
