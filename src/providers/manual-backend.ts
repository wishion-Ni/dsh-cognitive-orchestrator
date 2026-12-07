import {canonical,digest,validatePacket} from '../contracts.ts';
import {issueOfficialManualCapability,officialManualBinding,revalidateOfficialManual,runOfficialManualProcess} from './manual-process.ts';

const issued=new WeakMap<object,any>();
export const isOfficialManualBackend=(value:unknown)=>typeof value==='object'&&value!==null&&issued.has(value);
export function officialBackendBinding(value:object){const v=issued.get(value);if(!v)throw Error('official backend denied');return v.binding;}
export function revalidateOfficialBackend(value:object){const v=issued.get(value);if(!v)throw Error('official backend denied');revalidateOfficialManual(v.capability);}

// Trusted host calls this only after the code-level activation interlock is
// separately reviewed and enabled; no model argument selects host evidence.
export function createOfficialManualBackend(){
 const capability=issueOfficialManualCapability(),binding=officialManualBinding(capability);
 let calls=0,active=false,unresolved=false;
 const backend=Object.freeze({
  get invocations(){return calls;},
  start(packet:any,revalidate:()=>void){
   validatePacket(packet);
   if(packet.provider!=='official-claude-code'||packet.resourceId!==binding.resourceDigest||
      packet.grantId!==binding.grantId||packet.taskId!==binding.taskId||packet.reviewTarget!==null||packet.reviewContent!==null||
      typeof revalidate!=='function')throw Error('official packet denied');
   const input=canonical({request:packet.request,inputContents:packet.inputContents});
   if(digest(input)!==binding.inputDigest)throw Error('official input denied');
   const controller=new AbortController();calls++;active=true;
   const result=runOfficialManualProcess(capability,input,controller.signal,packet.attemptId,revalidate).then((out:any)=>{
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
 issued.set(backend,{capability,binding});return backend;
}
