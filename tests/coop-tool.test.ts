import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ManualAttemptRecord} from '../src/consult/manual-record.ts';
import {apply} from '../src/dsh/coop-tool.ts';
import {handleDailyConsult} from '../src/consult/daily-host.ts';
import {canonicalLedger,dailyPolicy,depsFor,installPolicy,observeResponse,workspace} from './fixtures/daily.ts';

function harness(root:string,deps:any,answer:any,proposalTtlMs?:number){
  let tool:any;const asked:any[]=[];
  const session={id:'session-coop-test',snapshotEvents:()=>[]};
  const agent={session,model:{current:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  const tools=[{name:'read',description:'Read',parameters:{type:'object'}}];
  const retention={sessionPersistence:true,sessionQuery:true,sessionProjections:true,storage:true,attachments:false};
  const ctx={tools:{register:(definition:any)=>{tool=definition;return()=>{};},schemas:()=>tools},
    llm:{listProviders:()=>[{id:'deepseek-account'}]},workingDirectory:{get:()=>process.cwd()},
    get:(name:string)=>retention[name as keyof typeof retention]??false,effect:(fn:any)=>fn(),
    userQuestions:{ask:async(request:any)=>{asked.push(request);return answer(request);}},
    agentDefaultModel:{currentSelection:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  apply(ctx,{root,deps,...proposalTtlMs===undefined?{}:{proposalTtlMs}});
  return {tool,agent,asked,ctx};
}

test('cooperative tool asks the exact caller and only dispatches after approval',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,{...depsFor(ws,canonicalLedger(ws.folders)),verifyExecutable:()=>{}},(request:any)=>{
      assert.equal(request.agent,h.agent);assert.equal(request.wait,undefined);
      return {answers:[{id:'dco-consult-approval',selected:['Approve']}]};
    });
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-coop',signal:new AbortController().signal});
    assert.equal(result.status,'completed');
    assert.match(result.candidate,/public-safe concurrency tradeoff/);
    assert.match(result.receipt.attemptId,/^[a-f0-9-]{36}$/);
    assert.equal(h.asked.length,1);
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,1);
  }finally{ws.cleanup();}
});

test('cooperative tool rejection never dispatches',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>({answers:[{id:'dco-consult-approval',selected:['Reject']}]}));
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-coop',signal:new AbortController().signal});
    assert.equal(result.status,'declined');assert.equal(result.candidate,undefined);
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,0);
  }finally{ws.cleanup();}
});

test('cooperative tool cancellation never dispatches',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>{throw Error('ASK_ABORTED');});
    await assert.rejects(()=>h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-coop',signal:new AbortController().signal}),/ASK_ABORTED/);
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,0);
  }finally{ws.cleanup();}
});

test('cooperative tool requires one unambiguous Approve',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),
      ()=>({answers:[{id:'dco-consult-approval',selected:['Approve','Reject']}]}));
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-coop',signal:new AbortController().signal});
    assert.equal(result.status,'declined');
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,0);
  }finally{ws.cleanup();}
});

test('cooperative tool preserves exact task text without slash parsing',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const task='Explain "quoted" input.\nline two\n--mode review\n--dry-run\nKeep these as task text.';
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),(request:any)=>{
      assert.ok(request.questions[0].detail.includes(task));
      assert.ok(request.questions[0].intent.display.detail.en.includes(task));
      return {answers:[{id:'dco-consult-approval',selected:['Approve']}]};
    });
    const result=await h.tool.execute({task},{agent:h.agent,callId:'call-exact',signal:new AbortController().signal});
    assert.equal(result.status,'completed');
    assert.ok(result.candidate.includes('--mode review'));
    assert.ok(result.candidate.includes('line two'));
  }finally{ws.cleanup();}
});

test('cooperative tool rejects duplicate call identity before any second dispatch',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),
      ()=>({answers:[{id:'dco-consult-approval',selected:['Approve']}]}));
    const exec={agent:h.agent,callId:'call-duplicate',signal:new AbortController().signal};
    await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},exec);
    await assert.rejects(()=>h.tool.execute({task:'Review another public-safe task.'},exec),/already used/);
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,1);
  }finally{ws.cleanup();}
});

test('cooperative tool rejects same Session ID with a replaced Session object',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    let h:any;
    h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>{
      h.agent.session={id:'session-coop-test',snapshotEvents:()=>[]};
      return {answers:[{id:'dco-consult-approval',selected:['Approve']}]};
    });
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-session-object',signal:new AbortController().signal});
    assert.equal(result.status,'unavailable');
    assert.match(result.reason,/Caller identity changed/);
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,0);
  }finally{ws.cleanup();}
});

test('cooperative structured entry rejects missing applicability binding',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>({answers:[]}));
    const input={task:'Review a public-safe concurrency tradeoff.',mode:'consult' as const,dryRun:false};
    const deps=depsFor(ws,canonicalLedger(ws.folders));
    const missingBoth=await handleDailyConsult({ctx:h.ctx,agent:h.agent,input,root:ws.daily,
      signal:new AbortController().signal,deps});
    assert.equal(missingBoth.kind,'error');assert.match(missingBoth.text,/SESSION_MISMATCH/);
    const missingExpected=await handleDailyConsult({ctx:h.ctx,agent:h.agent,input,root:ws.daily,
      signal:new AbortController().signal,callId:'call-direct',deps});
    assert.equal(missingExpected.kind,'error');assert.match(missingExpected.text,/SESSION_MISMATCH/);
    const missingCallId=await handleDailyConsult({ctx:h.ctx,agent:h.agent,input,root:ws.daily,
      signal:new AbortController().signal,expectedApplicability:'a'.repeat(64),deps});
    assert.equal(missingCallId.kind,'error');assert.match(missingCallId.text,/SESSION_MISMATCH/);
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,0);
  }finally{ws.cleanup();}
});

test('cooperative tool revalidates caller Session after approval',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    let h:any;
    h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>{
      h.agent.session={id:'session-switched',snapshotEvents:()=>[]};
      return {answers:[{id:'dco-consult-approval',selected:['Approve']}]};
    });
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-session',signal:new AbortController().signal});
    assert.equal(result.status,'unavailable');
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,0);
  }finally{ws.cleanup();}
});

test('cooperative tool revalidates context after approval',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>{
      h.ctx.workingDirectory.get=()=>process.cwd()+'\\different';
      return {answers:[{id:'dco-consult-approval',selected:['Approve']}]};
    });
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-context',signal:new AbortController().signal});
    assert.equal(result.status,'unavailable');
    assert.match(result.reason,/SESSION_MISMATCH/);
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,0);
  }finally{ws.cleanup();}
});

test('cooperative tool revalidates policy after approval',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>{
      installPolicy(ws.daily,dailyPolicy(ws.folders,now+1),now+1);
      return {answers:[{id:'dco-consult-approval',selected:['Approve']}]};
    });
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-policy',signal:new AbortController().signal});
    assert.equal(result.status,'unavailable');
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,0);
  }finally{ws.cleanup();}
});

test('cooperative tool rejects cancellation after approval',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const controller=new AbortController();
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>{
      controller.abort();
      return {answers:[{id:'dco-consult-approval',selected:['Approve']}]};
    });
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-cancel-after',signal:controller.signal});
    assert.equal(result.status,'cancelled');
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,0);
  }finally{ws.cleanup();}
});

test('cooperative tool rejects proposal expiry after approval',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),async()=>{
      await new Promise(resolve=>setTimeout(resolve,5));
      return {answers:[{id:'dco-consult-approval',selected:['Approve']}]};
    },1);
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-expired',signal:new AbortController().signal});
    assert.equal(result.status,'expired');
    const db=new ManualAttemptRecord(ws.consult,'open');const rows=db.snapshot();db.close();
    assert.equal(rows.filter(row=>row.purpose==='manual').length,0);
  }finally{ws.cleanup();}
});

test('cooperative tool refuses when policy does not authorize cooperation',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now,{cooperativeAuthorized:false});
    installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    let asks=0;const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>{asks++;return {answers:[]};});
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'call-noauth',signal:new AbortController().signal});
    assert.equal(result.status,'unavailable');assert.equal(asks,0);
  }finally{ws.cleanup();}
});
