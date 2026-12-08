import {canonical,digest,validatePacket} from '../contracts.ts';
import {issueOfficialManualCapability,officialManualBinding,revalidateOfficialManual,runOfficialManualProcess} from './manual-process.ts';

const issued=new WeakMap<object,{binding:any;revalidate:()=>void}>();
export const isOfficialManualBackend=(value:unknown)=>typeof value==='object'&&value!==null&&issued.has(value);
export const isOfficialBackend=isOfficialManualBackend;
export function officialBackendBinding(value:object){const v=issued.get(value);if(!v)throw Error('official backend denied');return v.binding;}
export function revalidateOfficialBackend(value:object){const v=issued.get(value);if(!v)throw Error('official backend denied');v.revalidate();}

export type OfficialBackendRun=(packet:any,input:string,signal:AbortSignal,revalidate:()=>void)=>Promise<any>;

// Shared trusted-host seam. Only host code may construct these; the model-facing
// tool never receives the backend or its binding. The fixed Manual and the
// Daily command path both use this exact once-only dispatch/publication shape.
export function createOfficialBackend(binding:any,run:OfficialBackendRun,revalidate:()=>void,options:{once?:boolean}={}){
  if(!binding||typeof run!=='function'||typeof revalidate!=='function')throw Error('official backend denied');
  let calls=0,active=false,unresolved=false,used=false;
  const backend=Object.freeze({
    get invocations(){return calls;},
    start(packet:any,revalidateCore:()=>void){
      if(options.once===true&&used)throw Error('official backend consumed');
      validatePacket(packet);
      if(packet.provider!=='official-claude-code'||packet.resourceId!==binding.resourceDigest||
        packet.grantId!==binding.grantId||packet.taskId!==binding.taskId||packet.reviewTarget!==null||packet.reviewContent!==null||
        typeof revalidateCore!=='function')throw Error('official packet denied');
      const input=canonical({request:packet.request,inputContents:packet.inputContents});
      if(digest(input)!==binding.inputDigest)throw Error('official input denied');
      used=true;const controller=new AbortController();calls++;active=true;
      const result=run(packet,input,controller.signal,revalidateCore).then((out:any)=>{
        if(out.status!=='completed'){unresolved=true;return null;}
        return {status:'completed',text:out.candidate,usage:{source:'unknown',unit:'tokens',observedAt:new Date().toISOString(),
          coverage:'unknown',inputTokens:null,outputTokens:null,reasoningTokens:null,estimatedCost:null,actualBilling:null},
          effects:'unknown',quiescence:'unknown',remaining:[],retryable:false};
      }).catch(()=>{unresolved=true;return null;}).finally(()=>{active=false;});
      return {sent:true,result,dispose(){controller.abort();return false;}};
    },
    isQuiescent(){return !active&&!unresolved;},
    getTransfer(){throw Error('official transfer inspection denied');},
    resolve(){throw Error('official mock resolution denied');}
  });
  issued.set(backend,{binding,revalidate});return backend;
}

// Trusted host calls this only after the code-level activation interlock is
// separately reviewed and enabled; no model argument selects host evidence.
export function createOfficialManualBackend(){
  const capability=issueOfficialManualCapability(),binding=officialManualBinding(capability);
  return createOfficialBackend(binding,
    (packet,input,signal,revalidate)=>runOfficialManualProcess(capability,input,signal,packet.attemptId,revalidate),
    ()=>revalidateOfficialManual(capability));
}
