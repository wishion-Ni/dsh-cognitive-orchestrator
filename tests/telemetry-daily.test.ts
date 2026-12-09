import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {handleDailyCommand} from '../src/consult/daily-host.ts';
import {TelemetryStore} from '../src/telemetry/store.ts';
import {setTelemetryStore} from '../src/telemetry/current.ts';
import {canonicalLedger,dailyPolicy,depsFor,fixturePath,installPolicy,observeResponse,workspace} from './fixtures/daily.ts';

function harness(){
  const session={id:'session-telemetry-daily',snapshotEvents:()=>[]};
  const model={current:()=>({provider:'deepseek-account',model:'deepseek-flash'})};
  const agent={session,model};
  const tools=[{name:'read',description:'Read',parameters:{type:'object'}}];
  const retention={sessionPersistence:true,sessionQuery:true,sessionProjections:true,storage:true,attachments:false};
  const ctx={tools:{schemas:()=>tools},llm:{listProviders:()=>[{id:'deepseek-account'}]},workingDirectory:{get:()=>process.cwd()},
    get:(name:string)=>retention[name as keyof typeof retention]??false,effect:(fn:any)=>fn(),
    agentDefaultModel:{currentSelection:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  return {ctx,agent};
}

test('daily human consult path records one consultation with unknown cost and no task text',async()=>{
  const ws=workspace(),root=mkdtempSync(join(tmpdir(),'dco-daily-telemetry-'));
  try{
    const store=new TelemetryStore(root);setTelemetryStore(store);
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness();
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review a public-safe daily telemetry task.',
      signal:new AbortController().signal,root:ws.daily,deps:{...depsFor(ws,canonicalLedger(ws.folders),[fixturePath,'normal']),now}});
    assert.equal(r.kind,'success',r.text);
    const stats=store.stats('last','session-telemetry-daily').text;
    assert.match(stats,/observed consultation proposals: 1/);
    assert.match(stats,/completed=1/);
    assert.match(stats,/possible dispatch attempts: 1/);
    assert.match(stats,/cost: apiListPriceEquivalent=unknown/);
    assert.doesNotMatch(stats,/daily telemetry task/);
  }finally{setTelemetryStore(undefined);ws.cleanup();rmSync(root,{recursive:true,force:true});}
});
