import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {apply} from '../src/dsh/coop-tool.ts';
import {TelemetryStore} from '../src/telemetry/store.ts';
import {setTelemetryStore} from '../src/telemetry/current.ts';
import {canonicalLedger,dailyPolicy,depsFor,fixturePath,installPolicy,observeResponse,workspace} from './fixtures/daily.ts';

function harness(root:string,deps:any,answer:any){
  let tool:any;const asked:any[]=[];
  const session={id:'session-telemetry-coop',snapshotEvents:()=>[]};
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

test('telemetry storage failure does not change consultation authorization or result',async()=>{
  const ws=workspace(),root=mkdtempSync(join(tmpdir(),'dco-coop-telemetry-bad-'));
  try{
    const bad=join(root,'not-a-directory');writeFileSync(bad,'x');
    const store=new TelemetryStore(bad);setTelemetryStore(store);
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const approve=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>({answers:[{id:'dco-consult-approval',selected:['Approve']}]}));
    const completed=await approve.tool.execute({task:'Review a public-safe failure-isolation tradeoff.'},
      {agent:approve.agent,callId:'telemetry-failure-isolation',signal:new AbortController().signal});
    assert.equal(completed.status,'completed');
    assert.equal(store.stats('last').kind,'error');
  }finally{setTelemetryStore(undefined);ws.cleanup();rmSync(root,{recursive:true,force:true});}
});

test('host exception preserves unknown dispatch and does not disclose raw exception',async()=>{
  const ws=workspace(),root=mkdtempSync(join(tmpdir(),'dco-coop-telemetry-exception-'));
  try{
    const store=new TelemetryStore(root);setTelemetryStore(store);
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    writeFileSync(join(ws.daily,'requests'),'x');
    const approve=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>({answers:[{id:'dco-consult-approval',selected:['Approve']}]}));
    const result=await approve.tool.execute({task:'Review a public-safe exception-isolation tradeoff.'},
      {agent:approve.agent,callId:'telemetry-exception',signal:new AbortController().signal});
    assert.equal(result.status,'unknown');
    assert.doesNotMatch(result.reason,/request root denied|review a public-safe/i);
    const text=store.stats('last','session-telemetry-coop').text;
    assert.match(text,/unknown dispatch attempts: 1/);
    assert.match(text,/dispatchStarted=unknown/);
    const record=readdirSync(root).filter(name=>name.endsWith('.jsonl')).map(name=>readFileSync(join(root,name),'utf8')).join('\n');
    assert.match(record,/"dispatchStarted":null/);
    assert.doesNotMatch(record,/request root denied|exception-isolation/i);
  }finally{setTelemetryStore(undefined);ws.cleanup();rmSync(root,{recursive:true,force:true});}
});

test('cooperative completed, declined and unknown outcomes are observed without candidate text',async()=>{
  const ws=workspace(),root=mkdtempSync(join(tmpdir(),'dco-coop-telemetry-'));
  try{
    const store=new TelemetryStore(root);setTelemetryStore(store);
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const approve=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>({answers:[{id:'dco-consult-approval',selected:['Approve']}]}));
    const completed=await approve.tool.execute({task:'Review a public-safe concurrency tradeoff.'},
      {agent:approve.agent,callId:'telemetry-completed',signal:new AbortController().signal});
    assert.equal(completed.status,'completed');
    const reject=harness(ws.daily,depsFor(ws,canonicalLedger(ws.folders)),()=>({answers:[{id:'dco-consult-approval',selected:['Reject']}]}));
    const declined=await reject.tool.execute({task:'Review another public-safe tradeoff.'},
      {agent:reject.agent,callId:'telemetry-declined',signal:new AbortController().signal});
    assert.equal(declined.status,'declined');
    const timeout=harness(ws.daily,{...depsFor(ws,canonicalLedger(ws.folders),[fixturePath,'hang']),deadlineMs:200},
      ()=>({answers:[{id:'dco-consult-approval',selected:['Approve']}]}));
    const unknown=await timeout.tool.execute({task:'Review a public-safe timeout tradeoff.'},
      {agent:timeout.agent,callId:'telemetry-unknown',signal:new AbortController().signal});
    assert.equal(unknown.status,'unknown');
    const stats=store.stats('last','session-telemetry-coop').text;
    assert.match(stats,/observed consultation proposals: 3/);
    assert.match(stats,/completed=1 declined=1 unknown=1/);
    assert.match(stats,/possible dispatch attempts: 2/);
    const text=readdirSync(root).filter(name=>name.endsWith('.jsonl')).map(name=>readFileSync(join(root,name),'utf8')).join('\n');
    assert.doesNotMatch(text,/Review a public-safe|concurrency tradeoff|candidate/i);
  }finally{setTelemetryStore(undefined);ws.cleanup();rmSync(root,{recursive:true,force:true});}
});
