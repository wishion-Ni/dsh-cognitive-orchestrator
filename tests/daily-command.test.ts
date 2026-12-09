import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,parse} from 'node:path';
import {canonical} from '../src/contracts.ts';
import {implementationDigest} from '../src/consult/code-integrity.ts';
import {runDailyProcess} from '../src/consult/daily-process.ts';
import {manualExecutionEnvironment} from '../src/consult/config-evidence.ts';
import {buildDailyBundle,validateDailyPolicy} from '../src/consult/daily-policy.ts';
import {handleDailyCommand,loadDailyState} from '../src/consult/daily-host.ts';
import {verifyDailyPrivateRoot} from '../src/consult/windows-private-root.ts';
import {ManualAttemptRecord} from '../src/consult/manual-record.ts';
import {createDailyBackend} from '../src/providers/daily-backend.ts';
import {createOfficialBackend} from '../src/providers/manual-backend.ts';
import {SyntheticReleaseAuthority} from '../src/dsh/release.ts';
import {
  canonicalLedger,dailyContext,dailyPolicy,depsFor,fixturePath,installPolicy,observeResponse,sha,
  unresolvedManualAttempt,workspace,
} from './fixtures/daily.ts';

function harness(cwd:string,sessionId='session-daily-command-1'){
  const session={id:sessionId,snapshotEvents:()=>[]};
  const model={current:()=>({provider:'deepseek-account',model:'deepseek-flash'})};
  const agent={session,model};
  const tools=[{name:'read',description:'Read a file',parameters:{type:'object'}},{name:'glob',description:'Find files',parameters:{}}];
  const providers=[{id:'deepseek-account'}];
  const retention={sessionPersistence:true,sessionQuery:true,sessionProjections:true,storage:true,attachments:false};
  const commands:any[]=[];
  const ctx={commands:{register:(d:any)=>{commands.push(d);return()=>{};}},tools:{schemas:()=>tools},llm:{listProviders:()=>providers},
    workingDirectory:{get:()=>cwd},get:(name:string)=>retention[name as keyof typeof retention]??false,
    effect:(fn:any)=>fn(),agentDefaultModel:{currentSelection:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  return {ctx,agent,commands,setRoute(mut:()=>any){model.current=mut;}};
}

test('daily is default-off without a policy or backend',async()=>{
  const ws=workspace();try{
    const h=harness(process.cwd());let backends=0;
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult review this',signal:new AbortController().signal,
      root:ws.daily,deps:{...depsFor(ws,ws.consult),backend:()=>{backends++;throw Error('must not construct');}}});
    assert.equal(r.kind,'error');assert.match(r.text,/POLICY_MISSING/);assert.equal(backends,0);
  }finally{ws.cleanup();}
});

test('missing canonical ledger is denied and never created',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);
    const h=harness(process.cwd());
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,
      deps:{...depsFor(ws,ws.consult),verifyExecutable:()=>{},verifyConfiguration:()=>{}}});
    assert.equal(r.kind,'error');assert.match(r.text,/LEDGER_UNAVAILABLE/);
    assert.equal(existsSync(join(ws.consult,'manual-execution.sqlite')),false);
  }finally{ws.cleanup();}
});

test('daily storage whitelist accepts policy.json and rejects Manual records',()=>{
  assert.throws(()=>verifyDailyPrivateRoot('C:\\missing','C:\\',['manual-approval.json']),/daily private root denied/);
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);
    let error:any;
    try{verifyDailyPrivateRoot(ws.daily,parse(ws.daily).root,['policy.json']);}catch(e){error=e;}
    if(error)assert.match(error.message,/private root denied \(ACL check/);
  }finally{ws.cleanup();}
});

test('daily builds one exact empty-input request, one dispatch and one canonical-ledger publication',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(process.cwd());const backends:any[]=[];
    const deps={...depsFor(ws,canonicalLedger(ws.folders)),backend:(plan:any)=>{const b=createDailyBackend(plan);backends.push(b);return b;}};
    const preview=await handleDailyCommand({ctx:h.ctx,agent:h.agent,signal:new AbortController().signal,root:ws.daily,
      line:'consult --dry-run --mode review Review retry handling for the public test fixture.',deps});
    assert.equal(preview.kind,'success');assert.match(preview.text,/preview \(no dispatch\)/);assert.equal(backends.length,0);
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,signal:new AbortController().signal,root:ws.daily,
      line:'consult --mode review Review retry handling for the public test fixture.',deps});
    assert.equal(r.kind,'success',r.text);assert.match(r.text,/DCO receipt/);
    assert.equal(backends.length,1);assert.equal(backends[0].invocations,1);
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(x=>x.purpose==='observation').length,1);
    assert.equal(rows.filter(x=>x.purpose==='manual'&&x.state==='observed').length,1);
    const requestFiles=readdirSync(join(ws.daily,'requests'));assert.equal(requestFiles.length,1);
    const request=JSON.parse(readFileSync(join(ws.daily,'requests',requestFiles[0]),'utf8'));
    assert.deepEqual(request.plannedRequest.inputRefs,[]);assert.equal(request.controllerOptions.grant.scopes.length,0);
  }finally{ws.cleanup();}
});

test('shared canonical ledger fences unresolved Manual and Daily attempts bidirectionally',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    unresolvedManualAttempt(ws.folders,policy);
    const h=harness(process.cwd());let backends=0;
    const deps={...depsFor(ws,canonicalLedger(ws.folders)),backend:()=>{backends++;throw Error('must not construct');}};
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,deps});
    assert.equal(r.kind,'error');assert.match(r.text,/RECORD_CONFLICT/);assert.equal(backends,0);
    const db=new ManualAttemptRecord(ws.consult,'open');
    assert.throws(()=>db.begin({taskDigest:sha('new-manual'),resourceDigest:policy.resourceDigest,grantDigest:sha('g'),
      authorizationDigest:sha('a'),allocationDigest:sha('l'),purpose:'manual',executableDigest:policy.executableDigest,
      attemptId:'11111111-1111-4111-8111-111111111111'}));
    db.close();
  }finally{ws.cleanup();}
});

test('shared canonical unresolved intent fences a later distinct mode attempt',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const db=new ManualAttemptRecord(ws.consult,'open');
    const pending={taskDigest:sha('daily-pending-task'),resourceDigest:policy.resourceDigest,grantDigest:sha('daily-pending-grant'),
      authorizationDigest:sha('daily-pending-auth'),allocationDigest:sha('daily-pending-allocation'),purpose:'manual' as const,
      executableDigest:policy.executableDigest,attemptId:'33333333-3333-4333-8333-333333333333'};
    db.begin(pending);
    assert.throws(()=>db.begin({...pending,taskDigest:sha('manual-distinct'),authorizationDigest:sha('manual-auth'),
      allocationDigest:sha('manual-allocation'),attemptId:'44444444-4444-4444-8444-444444444444'}));
    db.close();
  }finally{ws.cleanup();}
});

test('daily rejects wrong session/route before any process',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(process.cwd());h.setRoute(()=>({provider:'deepseek-account',model:'other-model'}));let backends=0;
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,
      deps:{...depsFor(ws,canonicalLedger(ws.folders)),backend:()=>{backends++;throw Error('must not construct');}}});
    assert.equal(r.kind,'error');assert.match(r.text,/SESSION_MISMATCH/);assert.equal(backends,0);
  }finally{ws.cleanup();}
});

test('daily runs Claude in the fixed private cwd, not the DSH project cwd',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(process.cwd()),deps=depsFor(ws,canonicalLedger(ws.folders),[fixturePath,'boundary']);
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,deps});
    assert.equal(r.kind,'success',r.text);
    const candidate=JSON.parse(r.text.split('\n\n--- DCO receipt')[0]);
    const expected=manualExecutionEnvironment(ws.folders).cwd;
    assert.equal(candidate.cwd,expected);assert.notEqual(candidate.cwd,process.cwd());
  }finally{ws.cleanup();}
});

test('daily denies mismatches and accepts actual configuration metadata',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(process.cwd()),base=depsFor(ws,canonicalLedger(ws.folders));
    let r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,
      deps:{...base,verifyExecutable:()=>{throw Error('mismatch');}}});
    assert.match(r.text,/EXECUTABLE_DENIED/);
    r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,
      deps:{...base,verifyConfiguration:()=>{throw Error('mismatch');}}});
    assert.match(r.text,/CONFIGURATION_DENIED/);
    r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,
      deps:{...base,verifyExecutable:undefined,verifyConfiguration:()=>{}}});
    assert.match(r.text,/EXECUTABLE_DENIED/);
    r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,
      deps:{...base,verifyExecutable:()=>{},verifyConfiguration:undefined}});
    assert.equal(r.kind,'success',r.text);
    const bad=dailyPolicy(ws.folders,now,{environmentDigest:'0'.repeat(64)});
    const badDaily=join(ws.base,'bad-daily');mkdirSync(badDaily);
    writeFileSync(join(badDaily,'policy.json'),JSON.stringify(bad),'utf8');
    assert.throws(()=>loadDailyState(badDaily,{...base,now}),/environment/);
  }finally{ws.cleanup();}
});

test('retained response predicate is required and reused without re-observation',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);canonicalLedger(ws.folders);
    const h=harness(process.cwd()),deps=depsFor(ws,canonicalLedger(ws.folders));
    let r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,deps});
    assert.equal(r.kind,'error');assert.match(r.text,/RESPONSE_UNAVAILABLE/);
    observeResponse(ws.folders,policy);
    r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,deps});
    assert.equal(r.kind,'success',r.text);
  }finally{ws.cleanup();}
});

test('first Daily release rejects file inputs and --read',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(process.cwd()),deps=depsFor(ws,canonicalLedger(ws.folders));
    for(const line of ['consult --input fixture.txt Review retry handling.','consult --read Review retry handling.']){
      const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line,signal:new AbortController().signal,root:ws.daily,deps});
      assert.equal(r.kind,'error');assert.match(r.text,/MODE_DENIED/);
    }
  }finally{ws.cleanup();}
});

test('policy install and update retain prior observations and archive policy',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);observeResponse(ws.folders,policy);
    const h=harness(process.cwd()),base=depsFor(ws,canonicalLedger(ws.folders)),path=join(ws.base,'policy.json');
    writeFileSync(path,JSON.stringify(policy),'utf8');
    let r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy install '+path,signal:new AbortController().signal,root:ws.daily,deps:base});
    assert.equal(r.kind,'success',r.text);
    const old=validateDailyPolicy(policy,now);
    const renewed=structuredClone(policy);renewed.issuedAt=now;renewed.expiresAt=now+3590000;
    const renewedPath=join(ws.base,'policy-renewed.json');writeFileSync(renewedPath,JSON.stringify(renewed),'utf8');
    r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy update '+renewedPath,signal:new AbortController().signal,root:ws.daily,deps:base});
    assert.equal(r.kind,'success',r.text);
    assert.ok(readFileSync(join(ws.daily,'policies',old.policyDigest+'.json'),'utf8').length>0);
    assert.equal(readFileSync(join(ws.daily,'policy.json'),'utf8'),JSON.stringify(renewed));
    assert.equal(readdirSync(ws.daily).includes('daily.enabled'),false);
  }finally{ws.cleanup();}
});

test('expired policy can be renewed without re-observing response compatibility',async()=>{
  const ws=workspace();try{
    const now=Date.now(),oldNow=now-7200000,old=dailyPolicy(ws.folders,oldNow);
    writeFileSync(join(ws.daily,'policy.json'),JSON.stringify(old),'utf8');observeResponse(ws.folders,old);
    const h=harness(process.cwd()),base=depsFor(ws,canonicalLedger(ws.folders));
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy renew',signal:new AbortController().signal,root:ws.daily,deps:base});
    assert.equal(r.kind,'success',r.text);
    const renewed=JSON.parse(readFileSync(join(ws.daily,'policy.json'),'utf8'));
    assert.ok(renewed.issuedAt>=now-1000);
    assert.equal(renewed.responseCompatibility.observedAt,old.responseCompatibility.observedAt);
    assert.equal(renewed.configuration.externalSources[1].observedAt,old.configuration.externalSources[1].observedAt);
    assert.equal(renewed.configuration.externalSources[1].observationDigest,old.configuration.externalSources[1].observationDigest);
    assert.equal(renewed.configuration.externalSources[1].provenanceDigest,old.configuration.externalSources[1].provenanceDigest);
    const oldWindows=old.configuration.externalSources[0],newWindows=renewed.configuration.externalSources[0];
    assert.equal(newWindows.observedAt,oldWindows.observedAt,'renewal must not invent a new registry observation');
    assert.equal(newWindows.applicableAt,renewed.issuedAt,'renewal may refresh current applicability');
    assert.ok(renewed.expiresAt>now);assert.ok(renewed.expiresAt<=renewed.issuedAt+3600000);
    assert.ok(renewed.expiresAt<=renewed.configuration.externalSources[1].observedAt+86400000);
    assert.ok(readFileSync(join(ws.daily,'policies',validateDailyPolicy(old,oldNow).policyDigest+'.json'),'utf8').length>0);
    assert.equal(readdirSync(ws.daily).includes('daily.enabled'),false);
  }finally{ws.cleanup();}
});

test('historical policy under a changed implementation can be archived and updated',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=dailyPolicy(ws.folders,now);
    const oldImpl='0'.repeat(64),oldRef=sha('old-implementation-review'),oldObs=now-2000;
    old.implementationDigest=oldImpl;
    old.implementationReview={referenceDigest:oldRef,observedAt:oldObs};
    old.implementationReviewDigest=sha(canonical({implementationDigest:oldImpl,referenceDigest:oldRef,observedAt:oldObs}));
    old.attestations=old.attestations.map((a:any)=>a.kind==='implementationReviewed'?{...a,referenceDigest:oldRef,observedAt:oldObs}:a);
    writeFileSync(join(ws.daily,'policy.json'),JSON.stringify(old),'utf8');observeResponse(ws.folders,old);
    const bright=structuredClone(old),nextRef=sha('new-implementation-review'),nextObs=now;
    bright.implementationDigest=implementationDigest();
    bright.implementationReview={referenceDigest:nextRef,observedAt:nextObs};
    bright.implementationReviewDigest=sha(canonical({implementationDigest:bright.implementationDigest,
      referenceDigest:nextRef,observedAt:nextObs}));
    bright.attestations=bright.attestations.map((a:any)=>a.kind==='implementationReviewed'
      ?{...a,referenceDigest:nextRef,observedAt:nextObs}:a);
    const brightOfficial=bright.configuration.externalSources.find((s:any)=>s.kind==='server-managed');
    brightOfficial.implementationDigest=bright.implementationDigest;
    bright.configurationDigest=sha(JSON.stringify(bright.configuration));
    bright.issuedAt=now;bright.expiresAt=now+3590000;
    const path=join(ws.base,'new-policy.json');writeFileSync(path,JSON.stringify(bright),'utf8');
    const h=harness(process.cwd()),base=depsFor(ws,canonicalLedger(ws.folders));
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy update '+path,signal:new AbortController().signal,root:ws.daily,deps:base});
    assert.equal(r.kind,'success',r.text);
    assert.ok(readFileSync(join(ws.daily,'policies',validateDailyPolicy(old,now,{historical:true}).policyDigest+'.json'),'utf8').length>0);
    const current=JSON.parse(readFileSync(join(ws.daily,'policy.json'),'utf8'));
    assert.equal(current.implementationDigest,implementationDigest());
    assert.notEqual(current.implementationReviewDigest,old.implementationReviewDigest);
  }finally{ws.cleanup();}
});

test('timeout and cancellation retain one canonical unknown attempt and do not retry',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(process.cwd()),base=depsFor(ws,canonicalLedger(ws.folders));
    let r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,
      deps:{...base,argv:[fixturePath,'hang'],deadlineMs:200}});
    assert.equal(r.kind,'error');assert.match(r.text,/TIMEOUT/);
    r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling.',signal:new AbortController().signal,root:ws.daily,
      deps:{...base,argv:[fixturePath,'normal']}});
    assert.equal(r.kind,'error');assert.match(r.text,/RECORD_CONFLICT/);
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(x=>x.purpose==='manual').length,1);
    const c=new AbortController();setTimeout(()=>c.abort(),50);
    const ws2=workspace();try{
      const p2=dailyPolicy(ws2.folders,now);installPolicy(ws2.daily,p2,now);observeResponse(ws2.folders,p2);
      const h2=harness(process.cwd());
      const r2=await handleDailyCommand({ctx:h2.ctx,agent:h2.agent,line:'consult Review retry handling.',signal:c.signal,root:ws2.daily,
        deps:{...depsFor(ws2,canonicalLedger(ws2.folders)),argv:[fixturePath,'hang']}});
      assert.equal(r2.kind,'error');assert.match(r2.text,/CANCELLED/);
    }finally{ws2.cleanup();}
  }finally{ws.cleanup();}
});

test('explicit enable still clears a disabled marker under a current policy',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now,true);observeResponse(ws.folders,policy);
    writeFileSync(join(ws.daily,'daily.disabled'),'disabled','utf8');
    const h=harness(process.cwd());
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'enable',signal:new AbortController().signal,root:ws.daily,
      deps:{...depsFor(ws,canonicalLedger(ws.folders)),now}});
    assert.equal(r.kind,'success',r.text);assert.match(r.text,/enabled until/);
    assert.equal(readdirSync(ws.daily).includes('daily.disabled'),false);
  }finally{ws.cleanup();}
});

test('legacy one-timestamp registry evidence renews into explicit applicability',async()=>{
  const ws=workspace();try{
    const now=Date.now(),oldNow=now-7200000,old=dailyPolicy(ws.folders,oldNow);
    const windows=old.configuration.externalSources.find((s:any)=>s.kind==='windows-registry');
    delete windows.applicableAt;
    old.configurationDigest=sha(JSON.stringify(old.configuration));
    writeFileSync(join(ws.daily,'policy.json'),JSON.stringify(old),'utf8');observeResponse(ws.folders,old);
    const h=harness(process.cwd());
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy renew',signal:new AbortController().signal,root:ws.daily,
      deps:{...depsFor(ws,canonicalLedger(ws.folders)),now}});
    assert.equal(r.kind,'success',r.text);
    const renewed=JSON.parse(readFileSync(join(ws.daily,'policy.json'),'utf8'));
    const converted=renewed.configuration.externalSources.find((s:any)=>s.kind==='windows-registry');
    assert.equal(converted.observedAt,oldNow-2000);
    assert.equal(converted.applicableAt,now);
  }finally{ws.cleanup();}
});

test('pre-spawn cancellation and expiry retain the intent without spawning',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now),ctx=dailyContext(process.cwd());
    installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const built=buildDailyBundle(policy,{task:'Review retry handling.',mode:'review'},ctx,
      {humanAuthorized:true,currentApplicable:true,responseObserved:true,routeMatched:true,implementationReviewed:true,noTools:true},now);
    const b=built.bundle,o=b.controllerOptions,exec=manualExecutionEnvironment(ws.folders);
    const input=canonical({request:b.plannedRequest,inputContents:{}});
    const plan:any={root:ws.daily,ledgerRoot:ws.consult,approval:b.approval,approvalJson:JSON.stringify(b.approval),
      executable:process.execPath,argv:[fixturePath,'normal'],cwd:exec.cwd,env:exec.env,
      stdoutLimit:65536,stderrLimit:16384,deadlineMs:60000,cleanupMs:1000,lastFailure:null,revalidateHost:()=>{}};
    const attemptId=randomUUID();
    let ledgerChecks=0;
    const blocked={...plan,verifyLedger:()=>{ledgerChecks++;throw Error('private root denied');}};
    await assert.rejects(()=>runDailyProcess(blocked,input,new AbortController().signal,randomUUID(),()=>{}),/ledger unavailable/);
    assert.equal(ledgerChecks,1);
    const aborted=new AbortController();aborted.abort();
    const r=await runDailyProcess(plan,input,aborted.signal,attemptId,()=>{});
    assert.equal(r,null);assert.equal(plan.lastFailure,'cancelled');
    const b2=buildDailyBundle(policy,{task:'Review expiry handling.',mode:'review'},ctx,
      {humanAuthorized:true,currentApplicable:true,responseObserved:true,routeMatched:true,implementationReviewed:true,noTools:true},now).bundle;
    const expired={...plan,approval:{...b2.approval,expiresAt:Date.now()-1},approvalJson:JSON.stringify({...b2.approval,expiresAt:Date.now()-1})};
    const input2=canonical({request:b2.plannedRequest,inputContents:{}});
    const r2=await runDailyProcess(expired,input2,new AbortController().signal,randomUUID(),()=>{});
    assert.equal(r2,null);assert.equal(expired.lastFailure,'timeout');
    const b3=buildDailyBundle(policy,{task:'Review pre-spawn host failure.',mode:'review'},ctx,
      {humanAuthorized:true,currentApplicable:true,responseObserved:true,routeMatched:true,implementationReviewed:true,noTools:true},now).bundle;
    const denied={...plan,approval:b3.approval,approvalJson:JSON.stringify(b3.approval),revalidateHost:()=>{throw Error('host denied');}};
    const input3=canonical({request:b3.plannedRequest,inputContents:{}});
    const r3=await runDailyProcess(denied,input3,new AbortController().signal,randomUUID(),()=>{});
    assert.equal(r3,null);assert.equal(denied.lastFailure,'pre_spawn_failure');
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    const local=rows.filter(x=>x.purpose==='manual');
    assert.equal(local.length,3);
    assert.ok(local.every(x=>x.local_closure==='observed'&&x.result_digest===null));
  }finally{ws.cleanup();}
});

test('backend enforces one-shot consumption at the capability layer',()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now),ctx=dailyContext(process.cwd());
    const b=buildDailyBundle(policy,{task:'Review retry handling.',mode:'review'},ctx,
      {humanAuthorized:true,currentApplicable:true,responseObserved:true,routeMatched:true,implementationReviewed:true,noTools:true},now).bundle;
    const o=b.controllerOptions;
    const packet={taskId:o.host.taskId,baseline:o.host.baseline,logicalId:'logical-backend-once',attemptId:randomUUID(),
      resourceId:o.host.resourceId,provider:o.host.provider,adapterVersion:o.host.adapterVersion,grantId:o.grant.id,
      inputHashes:o.grant.inputHashes,inputContents:o.inputs,reviewTarget:null,reviewContent:null,effectiveScope:[],
      deadline:o.budget.deadline,request:b.plannedRequest};
    const backend=createOfficialBackend({resourceDigest:b.approval.resourceDigest,grantDigest:b.approval.grantDigest,
      grantId:b.approval.grantId,taskId:b.approval.taskId,inputDigest:b.approval.inputDigest},
    async()=>({status:'completed',candidate:'once'}),()=>{},{once:true});
    const first=backend.start(packet,()=>{});
    assert.equal(first.sent,true);
    assert.throws(()=>backend.start(packet,()=>{}),/official backend consumed/);
  }finally{ws.cleanup();}
});

test('daily release authority binds exact agent, session and task',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now),ctx=dailyContext(process.cwd());
    const b=buildDailyBundle(policy,{task:'Review retry handling.',mode:'review'},ctx,
      {humanAuthorized:true,currentApplicable:true,responseObserved:true,routeMatched:true,implementationReviewed:true,noTools:true},now).bundle;
    const session={id:ctx.sessionId,snapshotEvents:()=>[]},agent={session},otherSession={id:'session-other',snapshotEvents:()=>[]},otherAgent={session:otherSession};
    const plan={root:ws.daily,ledgerRoot:ws.consult,approval:b.approval,approvalJson:JSON.stringify(b.approval),executable:policy.executable,
      argv:[fixturePath,'normal'],cwd:manualExecutionEnvironment(ws.folders).cwd,env:manualExecutionEnvironment(ws.folders).env,
      stdoutLimit:65536,stderrLimit:16384,deadlineMs:1000,cleanupMs:1000,lastFailure:null,revalidate:()=>{}};
    const backend=createDailyBackend(plan);
    const authority=new SyntheticReleaseAuthority({agent,session,task:b.approval.taskId,
      route:{provider:policy.coordinatorProvider,model:policy.coordinatorModel},cwd:plan.cwd,config:ctx.config,
      readCwd:()=>plan.cwd,readConfig:()=>ctx.config,now:()=>Date.now(),releaseExpires:b.approval.expiresAt,
      executionExpires:b.approval.expiresAt,classification:'public-safe',
      expectedBinding:{taskId:b.controllerOptions.host.taskId,resourceId:b.controllerOptions.host.resourceId,
        provider:b.controllerOptions.host.provider,adapterVersion:b.controllerOptions.host.adapterVersion,
        purpose:b.controllerOptions.host.purpose,audience:b.controllerOptions.host.audience,
        classification:b.controllerOptions.host.classification,grantId:b.controllerOptions.grant.id,
        baseline:b.controllerOptions.host.baseline,inputHashes:b.controllerOptions.grant.inputHashes,generation:0},
      allowedTargets:['session-history','result-observer','coordinator'],pendingTtlMs:75000,trustedBackend:backend});
    const signal=new AbortController().signal;
    assert.throws(()=>authority.admit({agent:otherAgent,session:otherSession,token:Symbol('other'),task:b.approval.taskId,signal}),/host identity denied/);
    assert.throws(()=>authority.admit({agent,session,token:Symbol('wrong'),task:'wrong-task',signal}),/invalid release intent/);
    authority.dispose();
  }finally{ws.cleanup();}
});
