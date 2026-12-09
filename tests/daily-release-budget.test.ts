import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join,parse} from 'node:path';
import {performance} from 'node:perf_hooks';
import {handleDailyCommand} from '../src/consult/daily-host.ts';
import {verifyWindowsPrivateRoot} from '../src/consult/windows-private-root.ts';
import {SyntheticReleaseAuthority} from '../src/dsh/release.ts';
import {
  canonicalLedger,dailyPolicy,depsFor,fixturePath,installPolicy,observeResponse,workspace,
} from './fixtures/daily.ts';

const delayedFixture=fixturePath.replace('claude-synthetic.cjs','claude-delayed.cjs');
const enabled=process.env.DCO_DAILY_DELAY_TEST==='1';

function harness(cwd:string){
  const session={id:'session-daily-delay',snapshotEvents:()=>[]};
  const model={current:()=>({provider:'deepseek-account',model:'deepseek-flash'})};
  const agent={session,model};
  const tools=[{name:'read',description:'Read a file',parameters:{type:'object'}}];
  const providers=[{id:'deepseek-account'}];
  const retention={sessionPersistence:true,sessionQuery:true,sessionProjections:true,storage:true,attachments:false};
  const commands:any[]=[];
  const ctx={commands:{register:(d:any)=>{commands.push(d);return()=>{};}},tools:{schemas:()=>tools},
    llm:{listProviders:()=>providers},workingDirectory:{get:()=>cwd},
    get:(name:string)=>retention[name as keyof typeof retention]??false,effect:(fn:any)=>fn(),
    agentDefaultModel:{currentSelection:()=>({provider:'deepseek-account',model:'deepseek-flash'})}};
  return {ctx,agent};
}

test('daily release budget leaves publication margin at realistic elapsed time',{skip:!enabled,timeout:120_000},async()=>{
  const ws=workspace();const marker=join(ws.base,'delay-marker');
  const originalStage=SyntheticReleaseAuthority.prototype.stage;
  const originalPublish=SyntheticReleaseAuthority.prototype.publish;
  const timings={stageMs:0,publishMs:0};
  SyntheticReleaseAuthority.prototype.stage=function(this:any,...args:any[]){
    const start=performance.now();try{return originalStage.apply(this,args as any);}finally{timings.stageMs+=performance.now()-start;}
  };
  SyntheticReleaseAuthority.prototype.publish=function(this:any,...args:any[]){
    const start=performance.now();try{return originalPublish.apply(this,args as any);}finally{timings.publishMs+=performance.now()-start;}
  };
  try{
    const now=Date.now(),policy=dailyPolicy(ws.folders,now);
    installPolicy(ws.daily,policy,now);observeResponse(ws.folders,policy);
    const h=harness(process.cwd());
    const deps={...depsFor(ws,canonicalLedger(ws.folders),[delayedFixture,'62000',marker]),verifyExecutable:()=>{}};
    const startedAt=Date.now(),started=performance.now();
    const result=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'consult Review retry handling for the public test fixture.',
      signal:new AbortController().signal,root:ws.daily,deps});
    const totalMs=performance.now()-started,endedAt=Date.now();
    assert.equal(result.kind,'success',result.text);
    assert.match(result.text,/DCO receipt/);
    const startFile=marker+'.start',endFile=marker+'.end';
    assert.equal(existsSync(startFile),true,'fixture start marker missing');
    assert.equal(existsSync(endFile),true,'fixture end marker missing');
    const spawnAt=Number(readFileSync(startFile,'utf8')),exitAt=Number(readFileSync(endFile,'utf8'));
    const preSpawnMs=spawnAt-startedAt,subprocessMs=exitAt-spawnAt,postResultMs=endedAt-exitAt;
    const requestFile=readdirSync(join(ws.daily,'requests')).find(name=>name.endsWith('.json'));
    assert.ok(requestFile);
    const request=JSON.parse(readFileSync(join(ws.daily,'requests',requestFile),'utf8'));
    const approval=request.approval;
    const releaseMarginMs=approval.expiresAt-endedAt;
    const aclStart=performance.now();
    verifyWindowsPrivateRoot(join(process.env.LOCALAPPDATA!,'DCO','consult-private'),parse(join(process.env.LOCALAPPDATA!,'DCO','consult-private')).root,['manual-execution.sqlite']);
    const aclCheckMs=performance.now()-aclStart;
    const evidence={preSpawnMs,subprocessMs,candidateStageMs:timings.stageMs,publicationMs:timings.publishMs,
      postResultMs,totalMs,releaseMarginMs,aclCheckMs,approvalWindowMs:approval.expiresAt-approval.issuedAt,delayMs:62000};
    console.log('DAILY_RELEASE_BUDGET '+JSON.stringify(evidence));
    assert.ok(preSpawnMs>=0&&preSpawnMs<15_000,'pre-spawn overhead unexpectedly high');
    assert.ok(subprocessMs>=60_000,'delayed candidate did not run to realistic latency');
    assert.ok(timings.stageMs>=0&&timings.publishMs>=0);
    assert.ok(releaseMarginMs>15_000,'less than 15s publication margin');
    assert.ok(totalMs<75_000,'command exceeded the bounded subprocess budget');
    assert.ok(totalMs<approval.expiresAt-approval.issuedAt,'command exceeded approval window');
  }finally{
    SyntheticReleaseAuthority.prototype.stage=originalStage;
    SyntheticReleaseAuthority.prototype.publish=originalPublish;
    ws.cleanup();
  }
});
