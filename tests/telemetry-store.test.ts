import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {TelemetryStore} from '../src/telemetry/store.ts';

function tempStore(options:any={}){
  const root=mkdtempSync(join(tmpdir(),'dco-telemetry-'));
  return {root,store:new TelemetryStore(root,options),cleanup(){rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:50});}};
}
function turn(store:TelemetryStore,sessionId:string,turnNumber:number,at:number,coverage='complete'){
  store.recordTurn({sessionKey:store.sessionKey(sessionId),turn:turnNumber,at,startedAt:at-1000,durationMs:1000,
    wallDurationMs:1000,provider:'deepseek-account',model:'deepseek-flash',
    usage:{inputTokens:4,outputTokens:2,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:1,totalTokens:6},
    coverage,attempts:1,sampled:1,invalidSamples:0,retries:0,toolCalls:0,outcome:'completed',errorCode:null,
    context:{pressureTokens:6,contextWindow:64000,source:'provider_anchor'},sessionUsage:null});
}

test('store records turns, consultations, tools and human feedback',()=>{
  const {store,cleanup}=tempStore();try{
    const now=Date.now();
    turn(store,'session-a',1,now-2000);
    turn(store,'session-a',2,now-1000,'missing');
    store.recordTool({sessionKey:store.sessionKey('session-a'),turn:1,at:now-1500,callId:'call-1',name:'read',
      wallDurationMs:10,observedDurationMs:12,outcome:'completed',errorCode:null});
    store.recordConsultation({mode:'cooperative',sessionId:'session-a',proposalId:'proposal-1',status:'completed',
      dispatchStarted:true,proposedAt:now-900,decisionAt:now-800,completedAt:now-500,proposalToDecisionMs:100,
      decisionToResultMs:300,totalMs:400,attemptId:'attempt-1',receiptSha256:'a'.repeat(64),code:'completed',taskBytes:42});
    assert.equal(store.recordFeedback('proposal-1',3),true);
    assert.equal(store.recordFeedback('missing-proposal',2),false);
    assert.equal(store.recordFeedback('proposal-1',9),false);
    const stats=store.stats('last','session-a');
    assert.equal(stats.kind,'success',stats.text);
    assert.match(stats.text,/observed turns: 2/);
    assert.match(stats.text,/complete=1 partial=0 missing=1/);
    assert.match(stats.text,/observed consultation proposals: 1/);
    assert.match(stats.text,/completed=1/);
    assert.match(stats.text,/possible dispatch attempts: 1/);
    assert.match(stats.text,/human-rated benefit: n=1 mean=3.00 levels=0:0 1:0 2:0 3:1 4:0/);
    assert.match(stats.text,/input=4/);assert.match(stats.text,/output=2/);
  }finally{cleanup();}
});

test('store deduplicates replayed records and separates sessions',()=>{
  const {store,cleanup}=tempStore();try{
    const now=Date.now();turn(store,'session-a',1,now);turn(store,'session-a',1,now);turn(store,'session-b',1,now);
    const all=store.stats('last');assert.match(all.text,/observed turns: 2/);
    const a=store.stats('session','session-a');assert.match(a.text,/observed turns: 1/);
    const b=store.stats('session','session-b');assert.match(b.text,/observed turns: 1/);
  }finally{cleanup();}
});

test('store never writes prompt, candidate, tool payload or raw session identifiers',()=>{
  const {root,store,cleanup}=tempStore();try{
    const now=Date.now();store.recordTurn({sessionKey:store.sessionKey('raw-session-id'),turn:1,at:now,
      prompt:'PRIVATE_PROMPT_SENTINEL',candidate:'PRIVATE_CANDIDATE_SENTINEL',arguments:'PRIVATE_ARGS',result:'PRIVATE_RESULT',
      usage:{inputTokens:1,outputTokens:1,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0,totalTokens:2},
      coverage:'complete',attempts:1,sampled:1,invalidSamples:0,retries:0,outcome:'completed'});
    const text=readFileSync(join(root,'events.jsonl'),'utf8');
    assert.doesNotMatch(text,/PRIVATE_PROMPT_SENTINEL|PRIVATE_CANDIDATE_SENTINEL|PRIVATE_ARGS|PRIVATE_RESULT|raw-session-id/);
  }finally{cleanup();}
});

test('turn context estimate and session cumulative usage remain separate from turn usage',()=>{
  const {root,store,cleanup}=tempStore();try{
    const now=Date.now();store.recordTurn({sessionKey:store.sessionKey('session-a'),turn:1,at:now,durationMs:1,
      usage:{inputTokens:4,outputTokens:2,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0,totalTokens:6},
      coverage:'complete',attempts:1,sampled:1,invalidSamples:0,retries:0,outcome:'completed',
      context:{pressureTokens:100,contextWindow:1000,source:'provider_anchor'},
      sessionUsage:{inputTokens:40,outputTokens:20,cacheReadTokens:3,cacheWriteTokens:2,reasoningTokens:1,totalTokens:60}});
    const record=JSON.parse(readFileSync(join(root,'events.jsonl'),'utf8').trim());
    assert.equal(record.usage.inputTokens,4);
    assert.equal(record.sessionUsage.inputTokens,40);
    assert.equal(record.context.pressureTokens,100);
    assert.equal(record.context.source,'provider_anchor');
  }finally{cleanup();}
});

test('feedback revisions aggregate only the latest human rating',()=>{
  const {store,cleanup}=tempStore();try{
    const now=Date.now();
    store.recordConsultation({mode:'cooperative',sessionId:'session-a',proposalId:'revision-proposal',status:'completed',
      dispatchStarted:true,proposedAt:now-10,decisionAt:now-5,completedAt:now,proposalToDecisionMs:5,decisionToResultMs:5,
      totalMs:10,attemptId:'a',receiptSha256:null,code:'completed',taskBytes:10});
    assert.equal(store.recordFeedback('revision-proposal',1),true);
    assert.equal(store.recordFeedback('revision-proposal',3),true);
    const stats=store.stats('last','session-a').text;
    assert.match(stats,/n=1 mean=3.00/);
    assert.match(stats,/revisions=2, unrated=0/);
    assert.match(stats,/latest consultation: proposal=revision-proposal/);
  }finally{cleanup();}
});

test('store refuses a symlinked root or events target',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-telemetry-link-'));
  const real=join(root,'real'),link=join(root,'link');
  try{
    mkdirSync(real);
    symlinkSync(real,link,'junction');
    const linked=new TelemetryStore(link);
    assert.equal(linked.available,false);
    const {store,cleanup}=tempStore();
    try{
      store.recordConsultation({mode:'cooperative',sessionId:'session-a',proposalId:'link-proposal',status:'completed',
        dispatchStarted:true,proposedAt:1,decisionAt:2,completedAt:3,proposalToDecisionMs:1,decisionToResultMs:1,
        totalMs:2,attemptId:'a',receiptSha256:null,code:'completed',taskBytes:1});
      unlinkSync(join(store.root,'events.jsonl'));
      const outsideDir=join(root,'outside-dir');mkdirSync(outsideDir);symlinkSync(outsideDir,join(store.root,'events.jsonl'),'junction');
      assert.equal(store.recordFeedback('link-proposal',2),false);
    }finally{cleanup();}
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('store clear removes only telemetry records',()=>{
  const {root,store,cleanup}=tempStore();try{
    turn(store,'session-a',1,Date.now());
    assert.ok(readdirSync(root).some(name=>name.endsWith('.jsonl')));
    const result=store.clear();assert.equal(result.kind,'success',result.text);
    assert.equal(readdirSync(root).some(name=>name.endsWith('.jsonl')),false);
    assert.match(store.stats('last').text,/observed turns: 0/);
  }finally{cleanup();}
});

test('stats reports corrupt records and bounded read coverage',()=>{
  const {root,store,cleanup}=tempStore();try{
    turn(store,'session-a',1,Date.now());
    appendFileSync(join(root,'events.jsonl'),'{not-json}\n',{encoding:'utf8'});
    const stats=store.stats('last');
    assert.equal(stats.kind,'success');
    assert.match(stats.text,/read coverage: files=1 truncated=false corrupt=1/);
  }finally{cleanup();}
});

test('cross-turn token aggregation rejects overflow',()=>{
  const {store,cleanup}=tempStore();try{
    for(let turn=1;turn<=2;turn++)store.recordTurn({sessionKey:store.sessionKey('session-a'),turn,at:Date.now(),
      usage:{inputTokens:Number.MAX_SAFE_INTEGER,outputTokens:0,cacheReadTokens:0,cacheWriteTokens:0,reasoningTokens:0,totalTokens:0},
      coverage:'complete',attempts:1,sampled:1,invalidSamples:0,retries:0,outcome:'completed'});
    const stats=store.stats('last','session-a').text;
    assert.match(stats,/tokens \(complete turns only\): input=unknown/);
  }finally{cleanup();}
});

test('unrated is distinct from a zero rating',()=>{
  const {store,cleanup}=tempStore();try{
    const now=Date.now();
    for(const proposalId of ['zero-proposal','unrated-proposal'])
      store.recordConsultation({mode:'cooperative',sessionId:'session-a',proposalId,status:'completed',dispatchStarted:true,
        proposedAt:now-10,decisionAt:now-5,completedAt:now,proposalToDecisionMs:5,decisionToResultMs:5,totalMs:10,
        attemptId:'a',receiptSha256:null,code:'completed',taskBytes:1});
    assert.equal(store.recordFeedback('zero-proposal',0),true);
    const stats=store.stats('last','session-a').text;
    assert.match(stats,/n=1 mean=0.00 levels=0:1 1:0 2:0 3:0 4:0/);
    assert.match(stats,/unrated=1/);
  }finally{cleanup();}
});

test('store reports unavailable without throwing when the root is a file',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-telemetry-bad-'));
  try{
    const file=join(root,'not-a-directory');writeFileSync(file,'x');
    const store=new TelemetryStore(file);
    assert.equal(store.available,false);
    assert.doesNotThrow(()=>store.recordTurn({sessionKey:'s',turn:1,at:1}));
    assert.equal(store.stats('last').kind,'error');
    assert.equal(store.command('stats','session').kind,'error');
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('store rotates bounded files and keeps the newest records readable',()=>{
  const {root,store,cleanup}=tempStore({maxBytes:1024,maxFiles:2,maxAgeMs:60_000});try{
    const now=Date.now();for(let i=0;i<20;i++)turn(store,'session-a',i+1,now+i);
    const files=readdirSync(root).filter(name=>name.endsWith('.jsonl'));
    assert.ok(files.length<=2,'bounded files');
    const stats=store.stats('last');assert.equal(stats.kind,'success');
    assert.match(stats.text,/observed turns: [1-9][0-9]*/);
  }finally{cleanup();}
});
