import {createHash} from 'node:crypto';
import {syntheticRunner} from '../providers/windows-process.ts';
import {ConsultLedger} from './ledger.ts';
import {parseConsultResponse} from './response.ts';

const h=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
// This host-owned fixture entry point never accepts an executable, argv,
// resource, organization claim or authentication configuration from a task.
// Its synthetic backend is not a real-provider authorization.
export class InertConsultRuntime {
  #ledger;#pending=new Map<string,{body:Buffer;binding:any}>();
  constructor(root:string,mode:'create'|'resume',capacity=3){
    this.#ledger=new ConsultLedger(root,mode,{rootBinding:h('inert-consult-root'),capacity,authorize:()=>true});
  }
  async consult(request:{taskId:string;text:string;reviewOf?:string;artifactDigest?:string}){
    if(!request||typeof request!=='object'||Array.isArray(request)||Object.keys(request).some(k=>!['taskId','text','reviewOf','artifactDigest'].includes(k))||
      typeof request.taskId!=='string'||!request.taskId||typeof request.text!=='string'||!request.text.isWellFormed()||Buffer.byteLength(request.text)>8192||
      ((request.reviewOf===undefined)!==(request.artifactDigest===undefined)))throw Error('invalid task');
    const binding={taskId:request.taskId,inputDigest:h(request.text),artifactDigest:request.artifactDigest??null,resource:'inert-resource',authorityGeneration:1,
      executableDigest:h('r6-hash-checked-fixture'),model:'inert-model',argvDigest:h('normal'),configurationDigest:h('inert'),limitsDigest:h('8192/65536/16384/5000'),
      disclosureDigest:h('inert-host-only'),recipient:'inert-host',baseline:'inert-baseline',worktree:'inert-worktree',reviewOf:request.reviewOf??null};
    const id=this.#ledger.begin(binding,1);
    const permit=this.#ledger.authorizeLaunch(id,binding);this.#ledger.consumeLaunch(permit);
    try{
      const process=await syntheticRunner('normal')(request.text,{timeoutMs:5000});
      let response:ReturnType<typeof parseConsultResponse>|null=null;
      if(process.creationAttempted&&process.spawnObserved&&process.exitObserved&&process.complete&&process.exitCode===0&&process.signal===null&&process.reason==='closed'){
        try{response=parseConsultResponse(process.stdout,65536);}catch{/* Unknown schema cannot become a candidate. */}
      }
      if(!response){this.#ledger.observe(id,{localClosure:process.complete?'observed':'unknown',outcome:'unknown',resultDigest:null,
        spawnObserved:process.spawnObserved,exitObserved:process.exitObserved,closeObserved:process.complete,exitCode:process.exitCode,signal:process.signal,reason:process.reason});return Object.freeze({attempt:id,status:'unknown'});}
      const body=Buffer.from(response.result,'utf8'),resultDigest=h(body);
      this.#ledger.observe(id,{localClosure:'observed',outcome:'valid',resultDigest,spawnObserved:process.spawnObserved,exitObserved:process.exitObserved,
        closeObserved:process.complete,exitCode:process.exitCode,signal:process.signal,reason:process.reason,parserValid:true,cancelled:false,conflicting:false});
      this.#pending.set(id,{body,binding});
      return Object.freeze({attempt:id,status:'usable_inert',resultDigest,remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
    }catch{
      // An exception cannot prove no dispatch. Leave the committed launch
      // authorization unresolved; restart must not automatically replay it.
      return Object.freeze({attempt:id,status:'unknown'});
    }
  }
  release(attempt:string){
    const pending=this.#pending.get(attempt);if(!pending)throw Error('private fixture unavailable');
    const receipt=this.#ledger.release(attempt,pending.binding,pending.body);this.#pending.delete(attempt);
    return Object.freeze({receipt,content:pending.body.toString('utf8')});
  }
  snapshot(){return this.#ledger.snapshot();}
  close(){this.#ledger.close();this.#pending.clear();}
}

// No real execution route is available in this stage. A future implementation
// must independently verify external authority and be reviewed before use.
export async function consultOfficial(){return Object.freeze({status:'blocked',reason:'real_admission_unavailable',launchCount:0});}
