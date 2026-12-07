import {realpathSync} from 'node:fs';
import {canonical,digest,validatePacket} from '../contracts.ts';
import {ManualAttemptRecord} from '../consult/manual-record.ts';
import {runInertManualProcess} from './manual-process.ts';
import {parseOfficialManualResponse} from './manual-response.ts';

const issued=new WeakSet<object>();
export const isInertManualBackend=(v:unknown)=>typeof v==='object'&&v!==null&&issued.has(v);

// Only the existing guarded DSH fixture can construct this fixed inert backend.
export function createInertManualBackend(mode:'normal'|'hang'|'exit-nonzero'|'cancel'|'invalid-utf8',onCandidate?:()=>void,onStart?:()=>void){
 const guard=(globalThis as any).__DCO_OFFLINE_GUARD__,root=process.env.DSH_HOME;
 if(!guard?.r7SyntheticChild||!root||!process.versions.electron||!['normal','hang','exit-nonzero','cancel','invalid-utf8'].includes(mode))
  throw Error('inert managed backend denied');
 const actual=realpathSync(root);if(actual.toLowerCase()!==root.toLowerCase())throw Error('inert root denied');
 const record=new ManualAttemptRecord(actual,'create');
 let calls=0,active=false,unresolved=false,lastPacket:any=null,pending:Promise<any>|null=null;
 const backend=Object.freeze({
  get invocations(){return calls;},
  start(packet:any,revalidate:()=>void){
   validatePacket(packet);
   if(packet.provider!=='manual-inert'||packet.resourceId!=='manual-inert-resource'||
     packet.adapterVersion!=='manual-inert-v1'||typeof revalidate!=='function')throw Error('inert packet denied');
   const input=canonical({request:packet.request,inputContents:packet.inputContents});
   const binding={taskDigest:digest(input),resourceDigest:digest(packet.resourceId),grantDigest:digest(packet.grantId),authorizationDigest:digest(packet.grantId),allocationDigest:digest('allocation:'+packet.grantId),purpose:'inert',executableDigest:digest('fixed-inert-fixture'),attemptId:packet.attemptId};
   const controller=new AbortController();lastPacket=structuredClone(packet);
   try{revalidate();record.begin(binding);revalidate();}catch{unresolved=true;return {sent:true,result:Promise.resolve(null),dispose:()=>false};}
   calls++;active=true;onStart?.();
   const result=runInertManualProcess(input,mode==='cancel'?'hang':mode,controller.signal,mode==='hang'?200:5000).then(captured=>{
    let attempted=false;try{
     if(captured.evidence.executionExit!=='successful'){attempted=true;record.observe(binding,null,captured.evidence.localClosure);unresolved=true;return null;}
     const bytes=captured.inspect();try{
      const parsed=parseOfficialManualResponse(bytes.stdout,65536);
      attempted=true;record.observe(binding,digest(parsed.candidate),captured.evidence.localClosure);onCandidate?.();revalidate();
      return {status:'completed',text:parsed.candidate,usage:{source:'unknown',unit:'tokens',
       observedAt:new Date().toISOString(),coverage:'unknown',inputTokens:null,outputTokens:null,reasoningTokens:null,estimatedCost:null,actualBilling:null},
       effects:'none',quiescence:'confirmed',remaining:[],retryable:false};
     }finally{bytes.stdout.fill(0);bytes.stderr.fill(0);}
    }catch{if(!attempted){attempted=true;try{record.observe(binding,null,captured.evidence.localClosure);}catch{}}unresolved=true;return null;}finally{captured.discard();}
   }).catch(()=>{unresolved=true;return null;}).finally(()=>{active=false;});
   pending=result;return {sent:true,result,dispose(){controller.abort();return false;}};
  },
  isQuiescent(){return !active&&!unresolved;},
  getTransfer(){return structuredClone(lastPacket);},
  resolve(){throw Error('inert subprocess cannot be resolved by caller');},
  async close(){
   if(active&&pending){let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(resolve,1500);})]);}finally{if(timer)clearTimeout(timer);}}
   if(active)throw Error('inert process active');record.close();
  }
 });
 issued.add(backend);return backend;
}
