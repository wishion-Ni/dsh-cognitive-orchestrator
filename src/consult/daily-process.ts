import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {launchClaude} from '../providers/claude-launch.ts';
import {parseOfficialManualResponse} from '../providers/manual-response.ts';
import {ManualAttemptRecord} from './manual-record.ts';

const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');

export type DailyProcessPlan={
  root:string;ledgerRoot:string;approval:any;approvalJson:string;
  executable:string;argv:readonly string[];cwd:string;env:NodeJS.ProcessEnv;
  stdoutLimit:number;stderrLimit:number;deadlineMs:number;cleanupMs:number;
  lastFailure:string|null;revalidateHost?:(attemptId?:string)=>void;currentAttemptId?:string;verifyLedger?:()=>void;
  dispatchStarted?:boolean;
};

// A Daily attempt uses the ONE canonical ManualAttemptRecord in consult-private,
// opened read/write but never created, copied, migrated or reset. Purpose stays
// 'manual' so the existing schema and cross-mode conflict rules apply unchanged.
export async function runDailyProcess(plan:DailyProcessPlan,input:string,signal:AbortSignal|undefined,attemptId:string,revalidate:()=>void){
  if(!plan||typeof input!=='string'||!input.isWellFormed()||Buffer.byteLength(input,'utf8')>32768||
    typeof attemptId!=='string'||!/^[a-f0-9-]{36}$/.test(attemptId)||typeof revalidate!=='function')throw Error('daily process denied');
  if(sha(input)!==plan.approval.inputDigest)throw Error('daily input denied');
  plan.lastFailure=null;
  try{plan.verifyLedger?.();}catch{plan.lastFailure='ledger_unavailable';throw Error('daily ledger unavailable');}
  const file=join(plan.ledgerRoot,'manual-execution.sqlite');
  if(!existsSync(file)){plan.lastFailure='ledger_unavailable';throw Error('daily ledger unavailable');}
  let record:ManualAttemptRecord|undefined,captured:any,intentWritten=false,spawnAttempted=false;
  plan.dispatchStarted=false;
  const binding={taskDigest:plan.approval.inputDigest,resourceDigest:plan.approval.resourceDigest,
    grantDigest:plan.approval.grantDigest,authorizationDigest:sha(plan.approvalJson),
    allocationDigest:plan.approval.allocationDigest,purpose:'manual' as const,
    executableDigest:plan.approval.executableDigest,attemptId};
  try{
    record=new ManualAttemptRecord(plan.ledgerRoot,'open');
    record.begin(binding);intentWritten=true;revalidate();
    plan.currentAttemptId=attemptId;plan.revalidateHost?.(attemptId);
    if(signal?.aborted||Date.now()>=plan.approval.expiresAt){
      record.observe(binding,null,'observed');
      plan.lastFailure=signal?.aborted?'cancelled':'timeout';
      return null;
    }
    spawnAttempted=true;plan.dispatchStarted=true;
    captured=await launchClaude({executable:plan.executable,argv:plan.argv,cwd:plan.cwd,env:plan.env,
      input:Buffer.from(input,'utf8'),stdoutLimit:plan.stdoutLimit,stderrLimit:plan.stderrLimit,
      deadlineMs:plan.deadlineMs,cleanupMs:plan.cleanupMs,signal});
    if(captured.evidence.executionExit!=='successful'){
      const local=captured.evidence.localClosure;
      record.observe(binding,null,local);
      plan.lastFailure=captured.evidence.reason==='timeout'?'timeout':captured.evidence.reason==='cancelled'?'cancelled':
        local!=='observed'?'local_stop_unknown':'nonzero_exit';
      captured.discard();
      return null;
    }
    const bytes=captured.inspect();
    try{
      const parsed=parseOfficialManualResponse(bytes.stdout,65536);
      record.observe(binding,sha(parsed.candidate),captured.evidence.localClosure);
      return {status:'completed',candidate:parsed.candidate,resultDigest:sha(parsed.candidate),attemptId};
    }catch{
      record.observe(binding,null,captured.evidence.localClosure);
      plan.lastFailure='invalid_response';
      return null;
    }finally{bytes.stdout.fill(0);bytes.stderr.fill(0);}
  }catch(error){
    if(record&&intentWritten&&!spawnAttempted){
      try{record.observe(binding,null,'observed');}catch{}
      plan.lastFailure='pre_spawn_failure';
    }else{
      plan.lastFailure=spawnAttempted?'process_error':'record_conflict';
      if(record&&spawnAttempted&&captured&&captured.evidence?.localClosure){
        try{record.observe(binding,null,captured.evidence.localClosure);}catch{}
      }
    }
    try{captured?.discard();}catch{}
    return null;
  }finally{
    try{captured?.discard();}catch{}
    try{record?.close();}catch{}
  }
}
