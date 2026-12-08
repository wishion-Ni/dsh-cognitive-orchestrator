import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildDailyBundle,validateDailyPolicy} from '../src/consult/daily-policy.ts';
import {handleDailyCommand} from '../src/consult/daily-host.ts';
import {ManualAttemptRecord} from '../src/consult/manual-record.ts';
import {createDailyBackend} from '../src/providers/daily-backend.ts';
import {SyntheticReleaseAuthority} from '../src/dsh/release.ts';
import {dailyContext,dailyPolicy,fixturePath,sha} from './fixtures/daily.ts';

function workspace(){
  const root=mkdtempSync(join(tmpdir(),'dco-daily-root-')),cwd=mkdtempSync(join(tmpdir(),'dco-daily-cwd-'));
  return {root,cwd,cleanup(){try{rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:50});}catch{}try{rmSync(cwd,{recursive:true,force:true,maxRetries:10,retryDelay:50});}catch{}}};
}
function install(root:string,policy:any,now:number,enabled=true){
  const v=validateDailyPolicy(policy,now);
  writeFileSync(join(root,'policy.json'),JSON.stringify(v.policy),'utf8');
  if(enabled)writeFileSync(join(root,'daily.enabled'),JSON.stringify({version:1,policyDigest:v.policyDigest,enabledAt:now-1000,expiresAt:now+3600000}),'utf8');
  return v;
}
function harness(cwd:string,sessionId='session-daily-command-1'){
  const session={id:sessionId,snapshotEvents:()=>[]};
  let calls=0;
  const model={current:()=>{calls++;return calls===1?{provider:'deepseek-account',model:'deepseek-flash'}:{provider:'deepseek-account',model:'deepseek-flash'};}};
  const agent={session,model};
  const tools=[{name:'read',description:'Read a file',parameters:{type:'object'}},{name:'glob',description:'Find files',parameters:{}}];
  const providers=[{id:'deepseek-account'}];
  const retention={sessionPersistence:true,sessionQuery:true,sessionProjections:true,storage:true,attachment:false};
  const commands:any[]=[];
  const ctx={commands:{register:(d:any)=>{commands.push(d);return()=>{};}},tools:{schemas:()=>tools},llm:{listProviders:()=>providers},
    workingDirectory:{get:()=>cwd},get:(name:string)=>retention[name as keyof typeof retention]??false,
    effect:(fn:any)=>fn(),agentDefaultModel:{currentSelection:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  return {ctx,agent,commands,setRoute(mut:()=>any){model.current=mut;}};
}

test('daily command is default-off and creates no dispatch',async()=>{
  const w=workspace();try{
    const h=harness(w.cwd);let backends=0;
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult review this',signal:new AbortController().signal,
      root:w.root,deps:{verifyRoot:false,backend:()=>{backends++;throw Error('must not construct');}}});
    assert.equal(r.kind,'error');assert.match(r.text,/POLICY_MISSING/);assert.equal(backends,0);
  }finally{w.cleanup();}
});

test('daily command builds one exact request, one dispatch and one publication',async()=>{
  const w=workspace();try{
    const now=Date.now(),policy=dailyPolicy(now);install(w.root,policy,now);
    writeFileSync(join(w.cwd,'fixture.txt'),'export const retry = 1;\n','utf8');
    const h=harness(w.cwd);const backends:any[]=[];
    const preview=await handleDailyCommand({ctx:h.ctx,agent:h.agent,signal:new AbortController().signal,root:w.root,
      line:'consult --dry-run --mode review --input fixture.txt Review retry handling for the public test fixture.',deps:{verifyRoot:false}});
    assert.equal(preview.kind,'success');assert.match(preview.text,/preview \(no dispatch\)/);assert.equal(backends.length,0);
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,signal:new AbortController().signal,root:w.root,
      line:'consult --mode review --input fixture.txt Review retry handling for the public test fixture.',
      deps:{verifyRoot:false,argv:[fixturePath,'normal'],env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',ELECTRON_RUN_AS_NODE:'1'},
        backend:(plan)=>{const b=createDailyBackend(plan);backends.push(b);return b;}}});
    assert.equal(r.kind,'success',r.text);assert.match(r.text,/"mode":"review"/);assert.match(r.text,/DCO receipt/);
    assert.equal(backends.length,1);assert.equal(backends[0].invocations,1);
    const db=new ManualAttemptRecord(w.root,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.length,1);assert.equal(rows[0].state,'observed');assert.notEqual(rows[0].result_digest,null);
    const requestFiles=readdirSync(join(w.root,'requests'));
    assert.equal(requestFiles.length,1);
    const request=JSON.parse(readFileSync(join(w.root,'requests',requestFiles[0]),'utf8'));
    assert.equal(request.approval.mode,'daily');
  }finally{w.cleanup();}
});

test('daily policy install and enable are create-only human operations',async()=>{
  const w=workspace();try{
    const now=Date.now(),policy=dailyPolicy(now),path=join(w.cwd,'policy.json');
    writeFileSync(path,JSON.stringify(policy),'utf8');
    const h=harness(w.cwd);
    const validate=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy validate '+path,signal:new AbortController().signal,root:w.root,deps:{verifyRoot:false}});
    assert.equal(validate.kind,'success');assert.match(validate.text,/digest=/);
    const install=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy install '+path,signal:new AbortController().signal,root:w.root,deps:{verifyRoot:false}});
    assert.equal(install.kind,'success');
    const again=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy install '+path,signal:new AbortController().signal,root:w.root,deps:{verifyRoot:false}});
    assert.equal(again.kind,'error');assert.match(again.text,/already installed/i);
    const enable=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'enable',signal:new AbortController().signal,root:w.root,deps:{verifyRoot:false}});
    assert.equal(enable.kind,'success');assert.match(enable.text,/enabled until/);
    const status=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'status',signal:new AbortController().signal,root:w.root,deps:{verifyRoot:false}});
    assert.equal(status.kind,'success');assert.match(status.text,/enabled until/);
  }finally{w.cleanup();}
});

test('daily command refuses a route change before dispatch',async()=>{
  const w=workspace();try{
    const now=Date.now(),policy=dailyPolicy(now);install(w.root,policy,now);
    writeFileSync(join(w.cwd,'fixture.txt'),'public text\n','utf8');
    const h=harness(w.cwd);let backends=0;
    h.setRoute(()=>({provider:'deepseek-account',model:'other-model'}));
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,signal:new AbortController().signal,root:w.root,
      line:'consult --mode review --input fixture.txt Review retry handling.',
      deps:{verifyRoot:false,argv:[fixturePath,'normal'],env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',ELECTRON_RUN_AS_NODE:'1'},
        backend:()=>{backends++;throw Error('must not construct');}}});
    assert.equal(r.kind,'error');assert.match(r.text,/SESSION_MISMATCH/);assert.equal(backends,0);
  }finally{w.cleanup();}
});

test('daily timeout retains an unresolved attempt and denies automatic redispatch',async()=>{
  const w=workspace();try{
    const now=Date.now(),policy=dailyPolicy(now);install(w.root,policy,now);
    writeFileSync(join(w.cwd,'fixture.txt'),'public text\n','utf8');
    const h=harness(w.cwd);const backends:any[]=[];
    const deps={verifyRoot:false,argv:[fixturePath,'hang'],env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',ELECTRON_RUN_AS_NODE:'1'},
      deadlineMs:200,backend:(plan:any)=>{const b=createDailyBackend(plan);backends.push(b);return b;}};
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,signal:new AbortController().signal,root:w.root,
      line:'consult --mode review --input fixture.txt Review retry handling.',deps});
    assert.equal(r.kind,'error');assert.match(r.text,/TIMEOUT/);
    const after=await handleDailyCommand({ctx:h.ctx,agent:h.agent,signal:new AbortController().signal,root:w.root,
      line:'consult --mode review --input fixture.txt Review retry handling.',deps});
    assert.equal(after.kind,'error');assert.match(after.text,/RECORD_CONFLICT/);
    const db=new ManualAttemptRecord(w.root,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.length,1);assert.equal(rows[0].local_closure,'observed');assert.equal(rows[0].result_digest,null);
  }finally{w.cleanup();}
});

test('daily release authority binds the exact agent, session and task',async()=>{
  const w=workspace();try{
    const now=Date.now(),policy=dailyPolicy(now),ctx=dailyContext(w.cwd);
    const built=buildDailyBundle(policy,{task:'Review retry handling.',mode:'review',toolScope:'read',inputs:{'fixture.txt':'public text\n'}},ctx,now);
    const session={id:ctx.sessionId,snapshotEvents:()=>[]},agent={session};
    const otherSession={id:'session-daily-other',snapshotEvents:()=>[]},otherAgent={session:otherSession};
    const plan={root:w.root,approval:built.bundle.approval,approvalJson:JSON.stringify(built.bundle.approval),
      executable:process.execPath,argv:[fixturePath,'normal'],cwd:w.cwd,env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'},
      stdoutLimit:65536,stderrLimit:16384,deadlineMs:1000,cleanupMs:1000,lastFailure:null,revalidate:()=>{}};
    const backend=createDailyBackend(plan);
    const authority=new SyntheticReleaseAuthority({agent,session,task:built.bundle.approval.taskId,
      route:{provider:policy.coordinatorProvider,model:policy.coordinatorModel},cwd:w.cwd,config:ctx.config,
      readCwd:()=>w.cwd,readConfig:()=>ctx.config,now:()=>Date.now(),releaseExpires:built.bundle.approval.expiresAt,
      executionExpires:built.bundle.approval.expiresAt,classification:'public-safe',
      expectedBinding:{taskId:built.bundle.controllerOptions.host.taskId,resourceId:built.bundle.controllerOptions.host.resourceId,
        provider:built.bundle.controllerOptions.host.provider,adapterVersion:built.bundle.controllerOptions.host.adapterVersion,
        purpose:built.bundle.controllerOptions.host.purpose,audience:built.bundle.controllerOptions.host.audience,
        classification:built.bundle.controllerOptions.host.classification,grantId:built.bundle.controllerOptions.grant.id,
        baseline:built.bundle.controllerOptions.host.baseline,inputHashes:built.bundle.controllerOptions.grant.inputHashes,generation:0},
      allowedTargets:['session-history','result-observer','coordinator'],pendingTtlMs:75000,trustedBackend:backend});
    const signal=new AbortController().signal;
    assert.throws(()=>authority.admit({agent:otherAgent,session:otherSession,token:Symbol('other'),task:built.bundle.approval.taskId,signal}),/host identity denied/);
    assert.throws(()=>authority.admit({agent,session,token:Symbol('wrong-task'),task:'wrong-task',signal}),/invalid release intent/);
    authority.dispose();
  }finally{w.cleanup();}
});

test('daily cancellation is classified without retry and disable fences future calls',async()=>{
  const w=workspace();try{
    const now=Date.now(),policy=dailyPolicy(now);install(w.root,policy,now);
    writeFileSync(join(w.cwd,'fixture.txt'),'public text\n','utf8');
    const h=harness(w.cwd);const c=new AbortController();
    setTimeout(()=>c.abort(),50);
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,signal:c.signal,root:w.root,
      line:'consult --mode review --input fixture.txt Review retry handling.',
      deps:{verifyRoot:false,argv:[fixturePath,'hang'],env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',ELECTRON_RUN_AS_NODE:'1'}}});
    assert.equal(r.kind,'error');assert.match(r.text,/CANCELLED/);
    const d=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'disable',signal:new AbortController().signal,root:w.root,deps:{verifyRoot:false}});
    assert.equal(d.kind,'success');assert.match(d.text,/disabled/i);
    const after=await handleDailyCommand({ctx:h.ctx,agent:h.agent,signal:new AbortController().signal,root:w.root,
      line:'consult --mode review --input fixture.txt Review retry handling.',deps:{verifyRoot:false}});
    assert.equal(after.kind,'error');assert.match(after.text,/DISABLED/);
  }finally{w.cleanup();}
});
