import {canonical,digest,validatePacket} from '../contracts.ts';
import {createSyntheticAdapter} from './claude-code.ts';

// Host-owned capability: only this module can mint objects in this WeakSet.
// Model text is never a host and cannot call this factory or select its mode.
const issued=new WeakSet<object>();
export const isR7SyntheticBackend=(value:unknown):boolean=>typeof value==='object' && value!==null && issued.has(value);
export const r7Identity=Object.freeze({provider:'r7-synthetic-subprocess',adapterVersion:'r6-synthetic-v1',resourceId:'r7-synthetic-resource'});
export function r7Input(packet:any):string {
  validatePacket(packet);
  if(packet.reviewTarget!==null || packet.reviewContent!==null)throw Error('synthetic review unsupported');
  return canonical(packet.inputContents);
}
export function mapR7Usage(usage:any,observedAt:string) {
  const t=usage?.tokens;
  const complete=!!t && Number.isSafeInteger(t.fullInput) && t.fullInput>=0 && Number.isSafeInteger(t.output) && t.output>=0 &&
    (t.reasoning===null||(Number.isSafeInteger(t.reasoning)&&t.reasoning>=0&&t.reasoning<=t.output)) && usage.quality==='top_level_only';
  return complete
    ? {source:'reported',unit:'tokens',observedAt,coverage:'complete',inputTokens:t.fullInput,outputTokens:t.output,reasoningTokens:t.reasoning,estimatedCost:null,actualBilling:null}
    : {source:'unknown',unit:'tokens',observedAt,coverage:'unknown',inputTokens:null,outputTokens:null,reasoningTokens:null,estimatedCost:null,actualBilling:null};
}

// This is a synthetic test-host factory, not a real provider admission API.
export function createR7SyntheticBackend(mode='normal',beforeLaunch:((info:any)=>void)|null=null,onSpawn:(()=>void)|null=null) {
  if(beforeLaunch!==null&&typeof beforeLaunch!=='function')throw Error('invalid synthetic observer');
  if(onSpawn!==null&&typeof onSpawn!=='function')throw Error('invalid spawn observer');
  if(!['normal','hang','invalid-utf8','exit-nonzero'].includes(mode))throw Error('unsupported R7 fixture behavior');
  const adapter=createSyntheticAdapter(mode);let calls=0,active=0,unclosed=false,lastUsage:any=null,lastProcess:any=null;
  const backend=Object.freeze({
    binding:digest({identity:r7Identity,mode}),
    get invocations(){return calls;},
    getUsageEvidence(){return structuredClone(lastUsage);},
    getProcessEvidence(){return structuredClone(lastProcess);},
    start(packet:any,revalidate:()=>void){
      validatePacket(packet);
      for(const [key,value] of Object.entries(r7Identity))if(packet[key]!==value)throw Error('synthetic identity mismatch');
      const text=r7Input(packet),inputDigest=digest(text),controller=new AbortController();
      lastUsage=null;lastProcess=null;
      // Called immediately before entering the R6 runner, for host-side ordering evidence only.
      if(beforeLaunch)beforeLaunch(Object.freeze({taskId:packet.taskId,logicalId:packet.logicalId,attemptId:packet.attemptId,inputDigest}));
      // A trusted observer can reenter host code; check authorization again after it.
      try{if(typeof revalidate!=='function')throw Error('missing core revalidation');revalidate();}
      catch{return {sent:false,result:Promise.resolve(null),dispose:()=>false};}
      calls++;active++;
      const result=adapter({text},{timeoutMs:5000,signal:controller.signal,...(onSpawn?{onSpawn}:{})}).then(({process,response})=>{
        const {dispatch,complete,exitCode,signal,reason,remote,creationAttempted,spawnObserved,exitObserved,elapsedMs}=process;
        lastProcess={logicalId:packet.logicalId,attemptId:packet.attemptId,dispatch,complete,exitCode,signal,reason,remote,creationAttempted,spawnObserved,exitObserved,elapsedMs};
        const provenNoStart=dispatch==='not_sent'&&!spawnObserved&&(!creationAttempted||reason==='spawn_error');
        if(!complete&&!provenNoStart)unclosed=true;
        if(!response)return null;
        lastUsage={logicalId:packet.logicalId,attemptId:packet.attemptId,usage:structuredClone(response.usage)};
        const usage=mapR7Usage(response.usage,new Date().toISOString());
        // Confirmed refers only to the fixed synthetic fixture's local, no-network test
        // semantics; the R6 process evidence continues to say remote state is unknown.
        if(process.remote!=='unknown_in_flight')return null;
        return {status:'completed',text:response.candidate,usage,effects:'none',quiescence:'confirmed',remaining:[],retryable:false};
      }).catch(()=>{unclosed=true;return null;}).finally(()=>{active--;});
      return {sent:true,result,dispose:()=>{controller.abort();return false;}};
    },
    isQuiescent(){return active===0&&!unclosed;}
  });
  issued.add(backend);return backend;
}
