import {createHash,randomUUID} from 'node:crypto';
import {validatePacket,canonical,type TaskPacket} from '../contracts.ts';
import {fixtureBindingData,executeFixtureAttempt,persistQuarantinedObservation} from './claude-cli.ts';
import {ConsultLedger} from './ledger.ts';
import {parseConsultResponse} from './response.ts';
import {SyntheticReleaseAuthority} from '../dsh/release.ts';
import {resolve} from 'node:path';
import {syntheticBootstrapManifest,validateSyntheticBootstrap} from './bootstrap-readiness.ts';

// This is a closed synthetic host, not a real authority issuer or a model tool.
// Only the pinned fixture can execute and all identifiers below are synthetic.
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const snapshot=<T>(value:T):T=>structuredClone(value);
const digest=(value:unknown)=>hash(canonical(value));
const ordinaryPlans=new WeakMap<object,any>();
export function syntheticOrdinaryPolicy(capability:object,root:string){
  const plan=ordinaryPlans.get(capability);
  if(!plan||resolve(root)!==plan.root)throw Error('ordinary capability denied');
  return plan;
}
type Observation={kind:string;source:string;provenance:string;resource:string;purpose:string;observedAt:number;expiresAt:number;
  status:'current'|'cached'|'failed'|'contradictory';complete:boolean;invalidated:boolean};
export type SyntheticSessionGrant={id:string;resource:'inert-resource';authority:'synthetic-authority';purpose:'offline-test';
  classification:'public-synthetic';scope:'P0-no-tools';recipient:'synthetic-coordinator';agent:string;session:string;envelope:'synthetic-echo-only';
  generation:number;expiresAt:number;revoked:boolean;capacity:number;maxTasks:number;overlap:boolean;bootstrapManifestDigest:string|null;
  retained:{attempt:string;allocation:number}[];allowedTargets:string[]};
type Entry={packetDigest:string;input:string;distinctness:string;mode?:'normal'|'hang'|'invalid-utf8'|'exit-nonzero';deadlineMs?:number};
type Pending={body:Buffer;binding:any;packetDigest:string};
const evidenceIdentity=(evidence:Observation[])=>evidence.map(e=>({kind:e.kind,digest:digest(e),observedAt:e.observedAt})).sort((a,b)=>a.kind.localeCompare(b.kind));
export function syntheticAuthorityDecision(grant:SyntheticSessionGrant,evidence:Observation[],priorGeneration:number){
  return {kind:'synthetic-new-grant',priorGeneration,grantDigest:digest(grant),evidenceDigest:hash(JSON.stringify(evidenceIdentity(evidence)))};
}
// Only the trusted synthetic host may make this explicit decision after an
// uncertain prior session; it does not attest any real external authority.
export function syntheticRecoveryDecision(grant:SyntheticSessionGrant,evidence:Observation[],priorGeneration:number,fenceId:string,resolvedEvents:string[]=[]){
  return {kind:'synthetic-recovery',priorGeneration,grantDigest:digest(grant),evidenceDigest:hash(JSON.stringify(evidenceIdentity(evidence))),
    fenceId,resolution:'trusted-reauthorization',resolvedEvents:[...resolvedEvents]};
}

export class SyntheticConsultSession {
  #grant:SyntheticSessionGrant;#evidence:Observation[];#entries:Record<string,Entry>;#ledger:ConsultLedger;
  #pending=new Map<string,Pending>();#bootstrapPending=new Map<string,{bytes:Buffer;packetDigest:string}>();#active=new Map<string,{packetDigest:string;binding:any;deadline:number;distinctness:string}>();#revoked=false;#busy=false;#closed=false;#uncertainInvalidation=false;#fenceId!:string;#abort?:AbortController;
  constructor(root:string,mode:'create'|'resume',grant:SyntheticSessionGrant,evidence:Observation[],entries:Record<string,Entry>,decision?:unknown){
    this.#grant=snapshot(grant);this.#evidence=snapshot(evidence);this.#entries=snapshot(entries);
    const g=this.#grant;
    if(!g||Object.keys(g).sort().join(',')!=='agent,allowedTargets,authority,bootstrapManifestDigest,capacity,classification,envelope,expiresAt,generation,id,maxTasks,overlap,purpose,recipient,resource,retained,revoked,scope,session'||
      g.resource!=='inert-resource'||g.authority!=='synthetic-authority'||g.purpose!=='offline-test'||g.classification!=='public-synthetic'||
      g.scope!=='P0-no-tools'||g.recipient!=='synthetic-coordinator'||typeof g.agent!=='string'||!g.agent||g.envelope!=='synthetic-echo-only'||
      !g.id||!g.session||!Number.isSafeInteger(g.generation)||g.generation<1||!Number.isSafeInteger(g.capacity)||g.capacity<1||
      !Number.isSafeInteger(g.maxTasks)||g.maxTasks<1||!Number.isSafeInteger(g.expiresAt)||typeof g.revoked!=='boolean'||typeof g.overlap!=='boolean'||
      (g.bootstrapManifestDigest!==null&&!/^[a-f0-9]{64}$/.test(g.bootstrapManifestDigest))||!Array.isArray(g.allowedTargets)||
      !g.allowedTargets.includes('session-history')||!g.allowedTargets.includes('result-observer')||
      g.allowedTargets.some(x=>!['session-history','result-observer','coordinator','compaction','test-observer'].includes(x))||
      new Set(g.allowedTargets).size!==g.allowedTargets.length||!Array.isArray(g.retained)||
      g.retained.some(x=>!x||Object.keys(x).sort().join(',')!=='allocation,attempt'||typeof x.attempt!=='string'||!x.attempt||
        !Number.isSafeInteger(x.allocation)||x.allocation<1)||new Set(g.retained.map(x=>x.attempt)).size!==g.retained.length)throw Error('synthetic grant denied');
    this.#check();
    const capability=Object.freeze({});
    ordinaryPlans.set(capability,{root:resolve(root),rootBinding:hash('synthetic-session-root'),capacity:g.capacity,lifecycle:mode,distinctness:(binding:any)=>this.#active.get(binding.taskId)?.distinctness,authorize:(binding:any,action:string,detail:any)=>{
      try{
        this.#check();
        const active=this.#active.get(binding.taskId);
        if(!active||Date.now()>=active.deadline||canonical(active.binding)!==canonical(binding))return false;
        if(action==='overlap')return g.overlap;
        if(action==='supersede')return false;
        if(action==='intent')return detail?.allocation===1;
        return ['launch','observe','release'].includes(action);
      }catch{return false;}
    }});
    this.#ledger=new ConsultLedger(root,mode,{rootBinding:hash('synthetic-session-root'),capacity:g.capacity,ordinaryCapability:capability});
    try{
      const state=this.#ledger.snapshot();
      if(state.ordinary.authority&&g.generation<state.ordinary.authority.generation)throw Error('stale synthetic authority');
      for(const retained of g.retained)if(!state.attempts.some((a:any)=>a.id===retained.attempt&&a.allocation===retained.allocation))throw Error('synthetic retained binding denied');
      for(const a of state.attempts){
        const entry=this.#entries[a.binding.taskId];
        if(!entry||hash(entry.distinctness)!==state.ordinary.distinctness[a.id])throw Error('synthetic historical distinctness mismatch');
        const current=entry&&a.binding.disclosureDigest===digest({grant:g,evidence:this.#evidence,packetDigest:entry.packetDigest});
        if(!current&&!g.retained.some(r=>r.attempt===a.id&&r.allocation===a.allocation))throw Error('synthetic retained binding denied');
      }
      this.#fenceId=this.#ledger.bindSyntheticAuthority({grantId:g.id,generation:g.generation,grantDigest:digest(g),evidence:evidenceIdentity(this.#evidence)},decision);
    }catch(error){this.#ledger.close();throw error;}
  }
  #check(){
    const now=Date.now(),g=this.#grant;
    if(this.#revoked||g.revoked||now>=g.expiresAt||!Array.isArray(this.#evidence))throw Error('synthetic authority expired or revoked');
    const required=['authority','configuration','economic','route','disclosure'];
    if(this.#evidence.length!==required.length||new Set(this.#evidence.map(x=>x.kind)).size!==required.length)throw Error('synthetic evidence incomplete');
    for(const k of required){
      const e=this.#evidence.find(x=>x.kind===k);
      if(!e||Object.keys(e).sort().join(',')!=='complete,expiresAt,invalidated,kind,observedAt,provenance,purpose,resource,source,status'||
        e.status!=='current'||e.complete!==true||e.invalidated!==false||e.resource!==g.resource||e.purpose!==g.purpose||
        typeof e.source!=='string'||!e.source||typeof e.provenance!=='string'||!e.provenance||
        !Number.isSafeInteger(e.observedAt)||!Number.isSafeInteger(e.expiresAt)||e.observedAt>now||now>=e.expiresAt||
        e.expiresAt-e.observedAt>3600000)throw Error('synthetic evidence denied');
    }
  }
  revoke(){const event={id:randomUUID(),at:Date.now()},priorUncertainty=this.#uncertainInvalidation;this.#uncertainInvalidation=true;this.#revoked=true;this.#abort?.abort();for(const pending of this.#pending.values())pending.body.fill(0);this.#pending.clear();for(const pending of this.#bootstrapPending.values())pending.bytes.fill(0);this.#bootstrapPending.clear();this.#ledger.prepareSyntheticInvalidation(this.#fenceId,digest(this.#grant),event,'revocation',null,null);this.#ledger.revokeSyntheticAuthority(digest(this.#grant),event);this.#uncertainInvalidation=priorUncertainty;}
  invalidateEvidence(kind:string){
    const item=this.#evidence.find(e=>e.kind===kind);if(!item)throw Error('synthetic evidence unavailable');
    const event={id:randomUUID(),at:Date.now()},priorUncertainty=this.#uncertainInvalidation;this.#uncertainInvalidation=true;item.invalidated=true;this.#abort?.abort();
    for(const pending of this.#pending.values())pending.body.fill(0);this.#pending.clear();
    for(const pending of this.#bootstrapPending.values())pending.bytes.fill(0);this.#bootstrapPending.clear();
    const original={...item,invalidated:false},evidenceDigest=digest(original);
    this.#ledger.prepareSyntheticInvalidation(this.#fenceId,digest(this.#grant),event,'evidence',kind,evidenceDigest);
    this.#ledger.invalidateSyntheticEvidence(digest(this.#grant),kind,evidenceDigest,item.observedAt,event);this.#uncertainInvalidation=priorUncertainty;
  }
  async consult(packet:TaskPacket){return this.#execute(packet,false);}
  async bootstrap(packet:TaskPacket){return this.#execute(packet,true);}
  // R16 readiness exercises the existing fixture path, never an official CLI.
  async bootstrapReadiness(packet:TaskPacket,contract:unknown){if(contract==null)throw Error('bootstrap contract required');return this.#execute(packet,true,structuredClone(contract));}
  async #execute(packet:TaskPacket,bootstrap:boolean,contract?:unknown){
    this.#check();validatePacket(packet);
    const p=snapshot(packet),entry=this.#entries[p.taskId],text=entry?.input;
    if(p.taskId.startsWith('bootstrap-')!==bootstrap||(bootstrap&&this.#grant.bootstrapManifestDigest!==digest(p))||
      !entry||Object.keys(entry).some(k=>!['distinctness','input','packetDigest','mode','deadlineMs'].includes(k))||!entry.distinctness||
      entry.packetDigest!==digest(p)||typeof text!=='string'||!text.isWellFormed()||Buffer.byteLength(text)>8192||
      p.grantId!==this.#grant.id||p.resourceId!==this.#grant.resource||p.provider!=='synthetic-process'||p.adapterVersion!=='synthetic-v1'||
      p.effectiveScope.length!==0||p.request.requestedScope.length!==0||Date.parse(p.deadline)<=Date.now()||
      p.reviewTarget!==null||p.request.inputRefs.length!==1||p.inputContents[p.request.inputRefs[0]]!==text)throw Error('synthetic packet denied');
    if(this.#busy)throw Error('synthetic process already active');
    const state=this.#ledger.snapshot();
    if(state.attempts.some((a:any)=>a.binding.taskId.startsWith('bootstrap-')))throw Error('synthetic bootstrap fences follow-up');
    if(state.attempts.length>=this.#grant.maxTasks||state.attempts.some((a:any)=>a.binding.taskId===p.taskId))throw Error('synthetic task unavailable');
    if(Object.values(state.ordinary.distinctness).includes(hash(entry.distinctness)))throw Error('synthetic task not distinct');
    const mode=entry.mode??'normal',deadlineMs=entry.deadlineMs??5000;
    if(!['normal','hang','invalid-utf8','exit-nonzero'].includes(mode)||!Number.isSafeInteger(deadlineMs)||deadlineMs<1||deadlineMs>5000)throw Error('synthetic fixture denied');
    const binding={taskId:p.taskId,inputDigest:hash(text),artifactDigest:null,resource:'inert-resource',authorityGeneration:this.#grant.generation,
      ...fixtureBindingData(mode,deadlineMs),model:'inert-model',disclosureDigest:digest({grant:this.#grant,evidence:this.#evidence,packetDigest:digest(p)}),recipient:this.#grant.recipient,
      baseline:p.baseline,worktree:'inert-worktree',reviewOf:null};
    if(contract!==undefined)validateSyntheticBootstrap(contract,syntheticBootstrapManifest(p,binding,state,this.#grant),Date.parse(p.deadline));
    this.#active.set(p.taskId,{packetDigest:digest(p),binding:snapshot(binding),deadline:Date.parse(p.deadline),distinctness:hash(entry.distinctness)});this.#busy=true;
    const abort=new AbortController();this.#abort=abort;
    const expiry=Math.min(this.#grant.expiresAt,Date.parse(p.deadline),...this.#evidence.map(e=>e.expiresAt));
    const timer=setTimeout(()=>abort.abort(),Math.max(1,expiry-Date.now()));
    try{
      const execution=await executeFixtureAttempt(this.#ledger,binding,text,{mode,deadlineMs,signal:abort.signal,notAfter:expiry},undefined,p.attemptId),id=execution.attempt,captured=execution.capture;
      if(!captured)return Object.freeze({attempt:id,status:'unknown'});
      let body:Buffer|undefined;
      try{
        this.#check();const observation=captured.evidence;
        if(bootstrap){
          if(!persistQuarantinedObservation(this.#ledger,id,captured))throw Error('synthetic bootstrap persistence unavailable');
          this.#check();const raw=captured.inspect();raw.stderr.fill(0);
          this.#bootstrapPending.set(id,{bytes:raw.stdout,packetDigest:digest(p)});
          return Object.freeze({attempt:id,status:'quarantined_synthetic_bootstrap'});
        }
        if(observation.executionExit!=='successful'){persistQuarantinedObservation(this.#ledger,id,captured);return Object.freeze({attempt:id,status:'unknown'});}
        const raw=captured.inspect();let response;
        try{response=parseConsultResponse(raw.stdout,65536);}finally{raw.stdout.fill(0);raw.stderr.fill(0);}
        // The fixed fixture echoes its input; exact equality is the only
        // synthetic provenance eligible for the restricted echo envelope.
        if(response.result!==text)throw Error('synthetic output provenance denied');
        body=Buffer.from(response.result,'utf8');const resultDigest=hash(body);
        this.#check();
        this.#ledger.observe(id,{localClosure:'observed',outcome:'valid',resultDigest,spawnObserved:observation.spawnObserved,
          exitObserved:observation.exitObserved,closeObserved:observation.closeObserved,exitCode:observation.exitCode,signal:observation.signal,
          reason:observation.reason,parserValid:true,cancelled:false,conflicting:false});
        this.#pending.set(id,{body,binding,packetDigest:digest(p)});body=undefined;
        return Object.freeze({attempt:id,status:'usable_synthetic',resultDigest,remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
      }catch{
        try{persistQuarantinedObservation(this.#ledger,id,captured);}catch{}
        return Object.freeze({attempt:id,status:'unknown'});
      }finally{body?.fill(0);captured.discard();}
    }finally{clearTimeout(timer);this.#abort=undefined;this.#busy=false;}
  }
  // Trusted synthetic host only. This one-shot observation is never an
  // ordinary candidate, release receipt, review, or follow-up authority.
  inspectSyntheticBootstrap(id:string,packet:TaskPacket){
    this.#check();validatePacket(packet);const pending=this.#bootstrapPending.get(id);
    if(!pending||pending.packetDigest!==digest(packet)||this.#grant.bootstrapManifestDigest!==digest(packet)||
      Date.parse(packet.deadline)<=Date.now())throw Error('synthetic bootstrap observation denied');
    this.#check();if(Date.now()>=Date.parse(packet.deadline))throw Error('synthetic bootstrap observation denied');
    const bytes=Buffer.from(pending.bytes);pending.bytes.fill(0);this.#bootstrapPending.delete(id);return bytes;
  }
  // The real DSH boundary remains disconnected. This method only accepts the
  // existing synthetic authority and the exact host-owned synthetic session.
  stageToScriptedHost(id:string,packet:TaskPacket,host:{authority:SyntheticReleaseAuthority;agent:any;session:any;token:symbol}){
    this.#check();validatePacket(packet);
    const pending=this.#pending.get(id),active=this.#active.get(packet.taskId);
    if(!pending||pending.packetDigest!==digest(packet)||active?.packetDigest!==pending.packetDigest||
      Date.parse(packet.deadline)<=Date.now()||!(host?.authority instanceof SyntheticReleaseAuthority)||
      host.session?.id!==this.#grant.session||host.agent?.id!==this.#grant.agent||host.agent?.session!==host.session||typeof host.token!=='symbol')throw Error('synthetic host release denied');
    const binding={taskId:packet.taskId,classification:'synthetic',grantId:this.#grant.id,generation:this.#grant.generation};
    const json=JSON.stringify({logicalId:packet.logicalId,attemptId:id,status:'completed',text:pending.body.toString('utf8')});
    const publicationId=randomUUID(),publicationDigest=hash(json),publicationBytes=Buffer.byteLength(json,'utf8');
    let recorded=false,validations=0;
    const validate=(publication:any)=>{
      this.#check();
      if(Date.now()>=Date.parse(packet.deadline)||this.#active.get(packet.taskId)?.packetDigest!==digest(packet)||
        this.#pending.get(id)!==pending||publication?.publicationId!==publicationId||publication.sha256!==publicationDigest||
        publication.bytes!==publicationBytes||publication.sessionId!==this.#grant.session||canonical(publication.allowedTargets)!==canonical([...this.#grant.allowedTargets].sort())||host.agent?.id!==this.#grant.agent||
        host.agent?.session!==host.session||host.session?.id!==this.#grant.session)throw Error('synthetic release invalidated');
      if(!recorded){this.#ledger.releaseSyntheticPublication(id,pending.binding,pending.body,json,{agent:this.#grant.agent,bytes:publicationBytes,
        allowedTargets:[...this.#grant.allowedTargets].sort(),envelope:this.#grant.envelope,generation:this.#grant.generation,grantId:this.#grant.id,grantDigest:digest(this.#grant),logicalId:packet.logicalId,
        publicationId,scopeDigest:publication.scopeDigest,session:this.#grant.session,sha256:publicationDigest});recorded=true;}
      if(++validations===2)this.discardSynthetic(id);
      return binding;
    };
    try{
      host.authority.stage({token:host.token,logicalId:packet.logicalId,attemptId:id,json,binding,validate,publicationId});
    }catch(error){this.discardSynthetic(id);throw error;}
  }
  releaseToScriptedHost(id:string,packet:TaskPacket,host:{authority:SyntheticReleaseAuthority;agent:any;session:any;token:symbol}){
    try{this.stageToScriptedHost(id,packet,host);return host.authority.publish({agent:host.agent,session:host.session,token:host.token});}
    finally{this.discardSynthetic(id);host.authority.cancelToken(host.token);}
  }
  discardSynthetic(id:string){
    const pending=this.#pending.get(id);if(pending){pending.body.fill(0);this.#pending.delete(id);}
  }
  state(){return this.#ledger.snapshot();}
  close(){
    if(this.#closed)return;this.#closed=true;this.#abort?.abort();
    for(const p of this.#pending.values())p.body.fill(0);this.#pending.clear();
    for(const p of this.#bootstrapPending.values())p.bytes.fill(0);this.#bootstrapPending.clear();
    // A failed or uncertain write, or an in-flight close, must leave the
    // pre-existing fence intact; closing never treats the failure as durable.
    if(!this.#busy&&!this.#uncertainInvalidation)try{this.#ledger.endSyntheticSession(this.#fenceId);}catch{}
    this.#ledger.close();
  }
}
export const syntheticPacketDigest=digest;
