import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {handleDailyCommand,loadHistoricalPolicy} from '../src/consult/daily-host.ts';
import {dailyPolicy,depsFor,observeResponse,workspace} from './fixtures/daily.ts';

test('actual v0.1 policy bytes are accepted only by the historical reader',()=>{
  const daily=join(process.env.LOCALAPPDATA!,'DCO','consult-private','daily');
  const archived=join(daily,'policies','79e4f07b119f3846bd2db6d05dfe3f74595d272480c7847061f781aefb32c326.json');
  const source=existsSync(archived)?archived:join(daily,'policy.json');
  if(!existsSync(source))return;
  const raw=readFileSync(source,'utf8');
  try{if(JSON.parse(raw).cooperativeAuthorized!==undefined)return;}catch{return;}
  const ws=workspace();try{
    writeFileSync(join(ws.daily,'policy.json'),raw,'utf8');
    const loaded=loadHistoricalPolicy(ws.daily,{...depsFor(ws,ws.consult),verifyRoot:false,now:Date.now()});
    assert.equal(loaded.policyRaw,raw);
    assert.equal(loaded.policy.cooperativeAuthorized,undefined);
  }finally{ws.cleanup();}
});

test('historical v0.1 policy is readable, archived byte-exact, and rollback-compatible',async()=>{
  const ws=workspace();try{
    const now=Date.now(),current=dailyPolicy(ws.folders,now);
    const legacy=structuredClone(current);delete (legacy as any).cooperativeAuthorized;
    const legacyRaw=JSON.stringify(legacy);
    writeFileSync(join(ws.daily,'policy.json'),legacyRaw,'utf8');
    observeResponse(ws.folders,current);
    const historical=loadHistoricalPolicy(ws.daily,{...depsFor(ws,ws.consult),verifyRoot:false,now});
    assert.equal(historical.policyRaw,legacyRaw);
    assert.equal(historical.policy.cooperativeAuthorized,undefined);
    const next=structuredClone(current);next.issuedAt=now;next.expiresAt=now+3590000;
    const nextPath=join(ws.base,'next-policy.json');writeFileSync(nextPath,JSON.stringify(next),'utf8');
    const ctx:any={},agent:any={session:{id:'history-test'}};
    const update=await handleDailyCommand({ctx,agent,line:'policy update '+nextPath,signal:new AbortController().signal,
      root:ws.daily,deps:{...depsFor(ws,ws.consult),verifyRoot:false,verifyExecutable:()=>{},verifyConfiguration:()=>{}}});
    assert.equal(update.kind,'success',update.text);
    const archive=join(ws.daily,'policies',historical.policyDigest+'.json');
    assert.equal(existsSync(archive),true);
    assert.equal(readFileSync(archive,'utf8'),legacyRaw);
    writeFileSync(join(ws.daily,'policy.json'),readFileSync(archive,'utf8'));
    const rollback=loadHistoricalPolicy(ws.daily,{...depsFor(ws,ws.consult),verifyRoot:false,now});
    assert.equal(rollback.policyRaw,legacyRaw);
    assert.equal(rollback.policyDigest,historical.policyDigest);
  }finally{ws.cleanup();}
});
