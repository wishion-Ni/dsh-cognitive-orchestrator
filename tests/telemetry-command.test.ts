import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {TelemetryStore} from '../src/telemetry/store.ts';
import {getTelemetryStore,observeConsultation,setTelemetryStore} from '../src/telemetry/current.ts';
import {apply as dailyPlugin} from '../src/dsh/daily-plugin.ts';
import {apply as telemetryPlugin} from '../src/dsh/telemetry-plugin.ts';

function workspace(){
  const root=mkdtempSync(join(tmpdir(),'dco-telemetry-command-'));
  const store=new TelemetryStore(root);
  setTelemetryStore(store);
  const commands:any[]=[];
  const ctx={commands:{register:(definition:any)=>{commands.push(definition);return()=>{};}},effect:(fn:any)=>fn()};
  dailyPlugin(ctx);
  return {root,store,command:commands[0],cleanup(){setTelemetryStore(undefined);rmSync(root,{recursive:true,force:true});}};
}

test('stats and feedback are human commands available without Daily policy state',async()=>{
  const ws=workspace();try{
    const now=Date.now();
    ws.store.recordTurn({sessionKey:ws.store.sessionKey('session-a'),turn:1,at:now,durationMs:100,
      usage:{inputTokens:4,outputTokens:2,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0,totalTokens:6},
      coverage:'complete',attempts:1,sampled:1,invalidSamples:0,retries:0,outcome:'completed'});
    ws.store.recordConsultation({mode:'cooperative',sessionId:'session-a',proposalId:'proposal-command',status:'completed',
      dispatchStarted:true,proposedAt:now-100,decisionAt:now-50,completedAt:now,proposalToDecisionMs:50,
      decisionToResultMs:50,totalMs:100,attemptId:'a',receiptSha256:'b'.repeat(64),code:'completed',taskBytes:12});
    const stats=await ws.command.handler({rawInput:'stats',agent:{session:{id:'session-a'}},signal:new AbortController().signal});
    assert.equal(stats.kind,'success',stats.text);
    assert.match(stats.text,/observed turns: 1/);
    assert.match(stats.text,/field coverage: inputTokens:1 complete/);
    assert.match(stats.text,/observed consultation proposals: 1/);
    assert.match(stats.text,/latest consultation: proposal=proposal-command/);
    assert.match(stats.text,/dispatchStarted=true/);
    const feedback=await ws.command.handler({rawInput:'feedback proposal-command 1',agent:{session:{id:'session-a'}},signal:new AbortController().signal});
    assert.equal(feedback.kind,'success',feedback.text);
    const revision=await ws.command.handler({rawInput:'feedback proposal-command 4',agent:{session:{id:'session-a'}},signal:new AbortController().signal});
    assert.equal(revision.kind,'success',revision.text);
    const revised=await ws.command.handler({rawInput:'stats',agent:{session:{id:'session-a'}},signal:new AbortController().signal});
    assert.match(revised.text,/n=1 mean=4.00/);assert.match(revised.text,/revisions=2, unrated=0/);
    const clear=await ws.command.handler({rawInput:'stats clear',agent:{session:{id:'session-a'}},signal:new AbortController().signal});
    assert.equal(clear.kind,'success',clear.text);
    assert.match((await ws.command.handler({rawInput:'stats',agent:{session:{id:'session-a'}},signal:new AbortController().signal})).text,/observed turns: 0/);
  }finally{ws.cleanup();}
});

test('telemetry plugin refuses an untrusted root instead of falling back to cwd',()=>{
  try{
    const ctx={on:()=>()=>{},effect:(fn:any)=>fn()};
    telemetryPlugin(ctx,{root:process.cwd()});
    const store=getTelemetryStore();
    assert.equal(store.available,false);
  }finally{setTelemetryStore(undefined);}
});

test('consultation observations preserve status and possible-dispatch semantics without candidate data',()=>{
  const ws=workspace();try{
    const now=Date.now();
    for(const [index,status] of ['completed','unknown','declined','expired','cancelled','unavailable'].entries()){
      observeConsultation({mode:'cooperative',sessionId:'session-a',proposalId:'proposal-'+status,status:status as any,
        dispatchStarted:status==='completed'||status==='unknown',proposedAt:now-10,decisionAt:status==='declined'?null:now-5,
        completedAt:now,proposalToDecisionMs:status==='declined'?null:5,decisionToResultMs:5,totalMs:10,
        attemptId:status==='completed'?'attempt':null,receiptSha256:null,code:status,taskBytes:20});
    }
    const text=ws.store.stats('last','session-a').text;
    assert.match(text,/observed consultation proposals: 6/);
    assert.match(text,/completed=1 unknown=1 declined=1 expired=1 cancelled=1 unavailable=1/);
    assert.match(text,/possible dispatch attempts: 2/);
    assert.doesNotMatch(text,/candidate|task text/i);
  }finally{ws.cleanup();}
});
