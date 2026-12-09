import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ManualAttemptRecord} from '../src/consult/manual-record.ts';
import {apply} from '../src/dsh/coop-tool.ts';
import {canonicalLedger,dailyPolicy,depsFor,installPolicy,observeResponse,workspace} from './fixtures/daily.ts';

function harness(root:string,deps:any,answer:any){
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
  apply(ctx,{root,deps});
  return {tool,agent,asked};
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
