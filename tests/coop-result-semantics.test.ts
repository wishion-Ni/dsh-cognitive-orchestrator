import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apply} from '../src/dsh/coop-tool.ts';
import {canonicalLedger,dailyPolicy,depsFor,fixturePath,installPolicy,observeResponse,workspace} from './fixtures/daily.ts';

function harness(root:string,deps:any,answer:any,proposalTtlMs?:number){
  let tool:any;const asked:any[]=[];
  const session={id:'session-coop-result',snapshotEvents:()=>[]};
  const agent={session,model:{current:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  const tools=[{name:'read',description:'Read',parameters:{type:'object'}}];
  const retention={sessionPersistence:true,sessionQuery:true,sessionProjections:true,storage:true,attachments:false};
  const ctx={tools:{register:(definition:any)=>{tool=definition;return()=>{};},schemas:()=>tools},
    llm:{listProviders:()=>[{id:'deepseek-account'}]},workingDirectory:{get:()=>process.cwd()},
    get:(name:string)=>retention[name as keyof typeof retention]??false,effect:(fn:any)=>fn(),
    userQuestions:{ask:async(request:any)=>{asked.push(request);return answer(request);}},
    agentDefaultModel:{currentSelection:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  apply(ctx,{root,deps,...proposalTtlMs===undefined?{}:{proposalTtlMs}});
  return {tool,agent,asked};
}

test('a completed consultation reports dispatchStarted true',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>({answers:[{id:'dco-consult-approval',selected:['Approve']}]}));
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'sem-completed',signal:new AbortController().signal});
    assert.equal(result.status,'completed');assert.equal(result.dispatchStarted,true);
  }finally{ws.cleanup();}
});

test('a post-dispatch timeout is unknown, never unavailable',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(ws.daily,{...depsFor(ws,canonicalLedger(ws.folders),[fixturePath,'hang']),deadlineMs:200},
      ()=>({answers:[{id:'dco-consult-approval',selected:['Approve']}]}));
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'sem-timeout',signal:new AbortController().signal});
    assert.equal(result.status,'unknown');
    assert.equal(result.dispatchStarted,true);
    assert.match(result.reason,/unknown|may have occurred/i);
    assert.doesNotMatch(result.reason,/not authorized|disabled|no execution occurred/i);
  }finally{ws.cleanup();}
});

test('a pre-dispatch policy rejection is unavailable with dispatchStarted false',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now,{cooperativeAuthorized:false});
    installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    let asks=0;const h=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>{asks++;return {answers:[]};});
    const result=await h.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:h.agent,callId:'sem-unavailable',signal:new AbortController().signal});
    assert.equal(result.status,'unavailable');assert.equal(result.dispatchStarted,false);assert.equal(asks,0);
  }finally{ws.cleanup();}
});

test('declined, cancelled and expired remain pre-dispatch outcomes',async()=>{
  const ws=workspace();try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const declinedHarness=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),
      ()=>({answers:[{id:'dco-consult-approval',selected:['Reject']}]}));
    const declined=await declinedHarness.tool.execute(
      {task:'Review a public-safe concurrency tradeoff.'},{agent:declinedHarness.agent,callId:'sem-declined',signal:new AbortController().signal});
    assert.equal(declined.status,'declined');assert.equal(declined.dispatchStarted,false);

    const controller=new AbortController();
    const cancelledHarness=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>{controller.abort();return {answers:[{id:'dco-consult-approval',selected:['Approve']}]};});
    const cancelled=await cancelledHarness.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:cancelledHarness.agent,callId:'sem-cancelled',signal:controller.signal});
    assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.dispatchStarted,false);

    const expiredHarness=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),async()=>{
      await new Promise(resolve=>setTimeout(resolve,5));
      return {answers:[{id:'dco-consult-approval',selected:['Approve']}]};
    },1);
    const expired=await expiredHarness.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:expiredHarness.agent,callId:'sem-expired',signal:new AbortController().signal});
    assert.equal(expired.status,'expired');assert.equal(expired.dispatchStarted,false);
  }finally{ws.cleanup();}
});
