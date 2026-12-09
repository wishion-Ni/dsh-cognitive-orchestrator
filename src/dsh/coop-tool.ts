import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {dailyConsultApplicability,dailyRoot,handleDailyConsult,loadDailyState} from '../consult/daily-host.ts';
import {dailyContext} from '../consult/daily-policy.ts';
import {implementationDigest} from '../consult/code-integrity.ts';
import {observeConsultation} from '../telemetry/current.ts';

// Cooperative consultation tool. The model may propose a consultation, but a
// live human answer is required before the existing Daily host can dispatch.
// The verified candidate is returned through the normal tool-result path, so
// the calling Agent continues with it; no user/assistant message is fabricated.
const MAX_TASK_BYTES=8192;
const RECEIPT_BOUNDARY='\n\n--- DCO receipt ---';

export const inject=['tools','userQuestions','llm','workingDirectory','agentDefaultModel'];

function publicTask(task:string){
  return task.isWellFormed()&&task.trim().length>0&&Buffer.byteLength(task,'utf8')<=MAX_TASK_BYTES&&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(task);
}

function splitReceipt(text:string){
  const at=text.lastIndexOf(RECEIPT_BOUNDARY);
  if(at<0)return {candidate:text,receipt:null};
  const receiptText=text.slice(at+RECEIPT_BOUNDARY.length);
  const attempt=/attempt: ([a-f0-9-]{36})/.exec(receiptText)?.[1]??null;
  const sha256=/sha256: ([a-f0-9]{64})/.exec(receiptText)?.[1]??null;
  return {candidate:text.slice(0,at),receipt:attempt&&sha256?{attemptId:attempt,sha256}:null};
}

const PROPOSAL_TTL_MS=120_000;
export function apply(ctx:any,testOptions?:{root?:string;deps?:any;proposalTtlMs?:number}){
  if(!ctx||typeof ctx.tools?.register!=='function'||typeof ctx.userQuestions?.ask!=='function')
    throw Error('cooperative consultation host unavailable');
  const guard=!!(globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild;
  const hasTestOptions=!!testOptions&&(Object.hasOwn(testOptions,'root')||Object.hasOwn(testOptions,'deps')||Object.hasOwn(testOptions,'proposalTtlMs'));
  if(hasTestOptions&&!guard)throw Error('cooperative test options denied');
  const root=hasTestOptions?testOptions.root:undefined;
  const deps=hasTestOptions?testOptions.deps:undefined;
  const proposalTtlMs=hasTestOptions&&testOptions.proposalTtlMs!==undefined?testOptions.proposalTtlMs:PROPOSAL_TTL_MS;
  if(!Number.isSafeInteger(proposalTtlMs)||proposalTtlMs<1||proposalTtlMs>PROPOSAL_TTL_MS)throw Error('proposal ttl invalid');
  const usedCallIds=new Set<string>();
  const dispose=ctx.tools.register({
    name:'dco_consult',
    description:'Ask the human to approve one bounded, public-safe Claude consultation for a specific task. Do not call for private data, files, tools, or automatic follow-up. A rejection performs no dispatch.',
    parameters:{
      task:{type:'string',required:true,description:'Public-safe plain-text task for the one consultation; no file inputs, secrets, or tool access.'},
    },
    output:{
      schema:{
        type:'object',additionalProperties:false,required:['status','proposalId'],
        properties:{status:{type:'string'},proposalId:{type:'string'},dispatchStarted:{type:'boolean'},
          candidate:{type:'string'},receipt:{type:'object',additionalProperties:false,required:['attemptId','sha256'],
            properties:{attemptId:{type:'string'},sha256:{type:'string'}}},
          reason:{type:'string'}},
      },
      render:(_:any,value:any)=>[{type:'text',text:value?.candidate??value?.reason??String(value?.status??'unavailable')}],
    },
    async execute(args:any,exec:any){
      if(!exec?.agent?.session||!exec.signal||exec.signal.aborted)throw Error('cooperative caller unavailable');
      if(typeof args?.task!=='string'||!publicTask(args.task))throw Error('public-safe task required');
      if(typeof exec.callId!=='string'||!exec.callId||usedCallIds.has(exec.callId))throw Error('consultation call already used');
      const originalAgent=exec.agent,originalSession=exec.agent.session,originalCallId=exec.callId,originalSignal=exec.signal;
      usedCallIds.add(originalCallId);
      const proposalId='dco-coop-'+randomUUID();
      const task=args.task;
      const startedWall=Date.now(),startedMono=performance.now();
      let decisionWall:number|null=null,decisionMono:number|null=null;
      const observe=(status:'completed'|'unavailable'|'declined'|'expired'|'cancelled'|'unknown',
        extra:{dispatchStarted:boolean|null}&Record<string,any>)=>{
        observeConsultation({mode:'cooperative',sessionId:String(originalSession.id),proposalId,status,
          dispatchStarted:extra.dispatchStarted,
          proposedAt:startedWall,decisionAt:decisionWall,completedAt:Date.now(),
          proposalToDecisionMs:decisionMono===null?null:Math.max(0,decisionMono-startedMono),
          decisionToResultMs:decisionMono===null?null:Math.max(0,performance.now()-decisionMono),
          totalMs:Math.max(0,performance.now()-startedMono),taskBytes:Buffer.byteLength(task,'utf8'),
          attemptId:extra.attemptId??null,receiptSha256:extra.receiptSha256??null,code:extra.code??null});
      };
      const now=Date.now(),proposalExpiresAt=now+proposalTtlMs,consultRoot=root??dailyRoot();
      let state:any,context:any;
      try{
        state=loadDailyState(consultRoot,{...deps,now});
        if(!state.configured||!state.enabled||state.disabled||state.policy.cooperativeAuthorized!==true||
          state.policy.implementationDigest!==implementationDigest()){
          observe('unavailable',{code:'disabled',dispatchStarted:false});
          return {status:'unavailable',proposalId,dispatchStarted:false,reason:'Cooperative consultation is not authorized or is disabled.'};
        }
        context=dailyContext(ctx,originalAgent);
        if(context.selection.provider!==state.policy.coordinatorProvider||context.selection.model!==state.policy.coordinatorModel){
          observe('unavailable',{code:'route_mismatch',dispatchStarted:false});
          return {status:'unavailable',proposalId,dispatchStarted:false,reason:'The current route does not match the Daily policy.'};
        }
      }catch{observe('unavailable',{code:'policy_stale',dispatchStarted:false});return {status:'unavailable',proposalId,dispatchStarted:false,reason:'Daily is disabled or its policy is not current.'};}
      const input={task,mode:'consult' as const,dryRun:false,origin:'cooperative' as const};
      const expectedApplicability=dailyConsultApplicability(ctx,originalAgent,state,context,input,originalCallId);
      const answer=await ctx.userQuestions.ask({
        questions:[{
          id:'dco-consult-approval',header:'DCO consultation',
          question:'Approve one bounded Claude consultation for this task?',
          detail:'Proposal '+proposalId+'\n\n'+task+'\n\nScope: public-safe plain text, no tools, no file inputs.',
          options:[{label:'Approve',description:'Run exactly one bounded consultation.'},{label:'Reject',description:'Do not call Claude.'}],
          intent:{kind:'approval',approve:'Approve',reject:'Reject',subject:{name:'Claude consultation'},
            display:{question:{en:'Approve one Claude consultation?'},
              detail:{en:'Proposal '+proposalId+'\n\n'+task+'\n\nScope: public-safe plain text, no tools, no file inputs.'}}},
        }],
        agent:originalAgent,signal:originalSignal,
      });
      const selected=answer?.answers?.find((item:any)=>item.id==='dco-consult-approval')?.selected;
      decisionWall=Date.now();decisionMono=performance.now();
      if(!Array.isArray(selected)||selected.length!==1||selected[0]!=='Approve'){
        observe('declined',{code:'declined',dispatchStarted:false});
        return {status:'declined',proposalId,dispatchStarted:false,reason:'User did not approve this consultation.'};
      }
      if(exec.agent!==originalAgent||originalAgent.session!==originalSession||
        exec.callId!==originalCallId||exec.signal!==originalSignal){
        observe('unavailable',{code:'identity_changed',dispatchStarted:false});
        return {status:'unavailable',proposalId,dispatchStarted:false,reason:'Caller identity changed during confirmation.'};
      }
      if(originalSignal.aborted){observe('cancelled',{code:'cancelled',dispatchStarted:false});return {status:'cancelled',proposalId,dispatchStarted:false,reason:'Consultation was cancelled before dispatch.'};}
      if(Date.now()>=proposalExpiresAt){observe('expired',{code:'proposal_expired',dispatchStarted:false});return {status:'expired',proposalId,dispatchStarted:false,reason:'Consultation proposal expired before execution.'};}
      let result:any;
      try{
        result=await handleDailyConsult({ctx,agent:originalAgent,input,root,signal:originalSignal,
          expectedApplicability,callId:originalCallId,deps});
      }catch{
        observe('unknown',{code:'exception',dispatchStarted:null});
        return {status:'unknown',proposalId,reason:'Consultation host failed before a verified result; execution is not established.'};
      }
      if(result.kind!=='success'){
        const dispatchStarted=result.dispatchStarted===true;
        if(dispatchStarted){
          observe('unknown',{code:result.code??'unknown',dispatchStarted:true});
          return {status:'unknown',proposalId,dispatchStarted:true,
            reason:'Execution outcome is unknown; a dispatch may have occurred and no automatic retry is allowed. '+result.text};
        }
        if(result.code==='cancelled'){
          observe('cancelled',{code:'cancelled',dispatchStarted:false});
          return {status:'cancelled',proposalId,dispatchStarted:false,reason:'Consultation was cancelled before dispatch. '+result.text};
        }
        if(result.code==='timeout'){
          observe('expired',{code:'approval_expired',dispatchStarted:false});
          return {status:'expired',proposalId,dispatchStarted:false,reason:'The approval window expired before dispatch; no execution occurred. '+result.text};
        }
        observe('unavailable',{code:result.code??'unavailable',dispatchStarted:false});
        return {status:'unavailable',proposalId,dispatchStarted:false,reason:result.text};
      }
      const parts=splitReceipt(result.text);
      observe('completed',{dispatchStarted:true,attemptId:parts.receipt?.attemptId??null,
        receiptSha256:parts.receipt?.sha256??null,code:'completed'});
      return {status:'completed',proposalId,dispatchStarted:true,candidate:parts.candidate,...parts.receipt?{receipt:parts.receipt}:{}};
    },
  });
  if(typeof ctx.effect==='function')ctx.effect(()=>dispose);
  return dispose;
}
