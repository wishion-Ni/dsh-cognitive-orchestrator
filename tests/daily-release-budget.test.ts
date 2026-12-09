import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join,parse} from 'node:path';
import {performance} from 'node:perf_hooks';
import {handleDailyCommand} from '../src/consult/daily-host.ts';
import {verifyExecutable} from '../src/consult/manual-host.ts';
import {verifyWindowsPrivateRoot} from '../src/consult/windows-private-root.ts';
import {SyntheticReleaseAuthority} from '../src/dsh/release.ts';
import {
  canonicalLedger,dailyPolicy,depsFor,fixturePath,installPolicy,observeResponse,workspace,
} from './fixtures/daily.ts';

const delayedFixture=fixturePath.replace('claude-synthetic.cjs','claude-delayed.cjs');
const enabled=process.env.DCO_DAILY_DELAY_TEST==='1';
const canonicalRoot=join(process.env.LOCALAPPDATA!,'DCO','consult-private');
function installedExecutable(){return JSON.parse(readFileSync(join(canonicalRoot,'daily','policy.json'),'utf8')).executable as string;}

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

test('daily full-chain revalidation leaves room for a long candidate',{skip:!enabled,timeout:360_000},async()=>{
  const ws=workspace();const marker=join(ws.base,'delay-marker');
  const originalStage=SyntheticReleaseAuthority.prototype.stage;
  const originalPublish=SyntheticReleaseAuthority.prototype.publish;
  const timings={stageMs:0,publishMs:0,hostChecks:0,aclMs:0,executableMs:0};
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
    const deps={...depsFor(ws,canonicalLedger(ws.folders),[delayedFixture,'150000',marker]),
      verifyExecutable:()=>{
        timings.hostChecks++;
        const executableStart=performance.now();
        verifyExecutable(installedExecutable());
        timings.executableMs+=performance.now()-executableStart;
        // verifyHostPolicy performs three ACL checks and loadDailyState one more.
        for(let i=0;i<4;i++){
          const aclStart=performance.now();
          verifyWindowsPrivateRoot(canonicalRoot,parse(canonicalRoot).root,['manual-execution.sqlite']);
          timings.aclMs+=performance.now()-aclStart;
        }
      }};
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
    const evidence={preSpawnMs,subprocessMs,candidateStageMs:timings.stageMs,publicationMs:timings.publishMs,
      postResultMs,totalMs,releaseMarginMs,hostChecks:timings.hostChecks,aclChecks:timings.hostChecks*4,
      aclMs:timings.aclMs,executableMs:timings.executableMs,approvalWindowMs:approval.expiresAt-approval.issuedAt,
      processDeadlineMs:180000,delayMs:150000};
    console.log('DAILY_FULL_CHAIN_BUDGET '+JSON.stringify(evidence));
    assert.ok(timings.hostChecks>=8,'full-chain revalidation count unexpectedly low');
    assert.ok(subprocessMs>=150_000,'long inert candidate did not run');
    assert.ok(subprocessMs<180_000,'subprocess exceeded the bounded process deadline');
    assert.ok(timings.stageMs>=0&&timings.publishMs>=0);
    assert.ok(releaseMarginMs>15_000,'less than 15s publication margin');
    assert.ok(totalMs<300_000,'command exceeded the bounded approval budget');
  }finally{
    SyntheticReleaseAuthority.prototype.stage=originalStage;
    SyntheticReleaseAuthority.prototype.publish=originalPublish;
    ws.cleanup();
  }
});
