import {createOfficialBackend} from './manual-backend.ts';
import {runDailyProcess} from '../consult/daily-process.ts';

export type DailyBackendPlan={
  root:string;ledgerRoot:string;approval:any;approvalJson:string;executable:string;argv:readonly string[];cwd:string;env:NodeJS.ProcessEnv;
  stdoutLimit:number;stderrLimit:number;deadlineMs:number;cleanupMs:number;lastFailure:string|null;
  revalidateHost?:(attemptId?:string)=>void;currentAttemptId?:string;verifyLedger?:()=>void;dispatchStarted?:boolean;
};

// The Daily command path uses the same branded official-backend seam as Manual,
// but its own fixed root, request and one-shot binding. No production Manual
// host, profile or session is relaxed by this composition.
export function createDailyBackend(plan:DailyBackendPlan){
  const binding={resourceDigest:plan.approval.resourceDigest,grantDigest:plan.approval.grantDigest,
    grantId:plan.approval.grantId,taskId:plan.approval.taskId,inputDigest:plan.approval.inputDigest,
    expiresAt:plan.approval.expiresAt,sessionDigest:plan.approval.sessionDigest,dshConfigDigest:plan.approval.dshConfigDigest,
    coordinatorProvider:plan.approval.coordinatorProvider,coordinatorModel:plan.approval.coordinatorModel};
  return createOfficialBackend(binding,
    (packet,input,signal,revalidate)=>runDailyProcess(plan,input,signal,packet.attemptId,revalidate),
    ()=>plan.revalidateHost?.(plan.currentAttemptId),{once:true});
}
