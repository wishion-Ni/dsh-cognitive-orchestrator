import {digest,strict} from '../contracts.ts';
import {createSyntheticAdapter} from './claude-code.ts';

// Offline-only preparation. These constants are synthetic identities, never an
// executable path, account identity, credential, or real admission capability.
const FIXTURE_RESOURCE='r84-fixture-resource';
const FIXTURE_PROMPT='R8.4 diagnostic synthetic input';
const KINDS=['identity','authentication','billing','organization','isolation'];
const CLAIMS={identity:'fixture-executable',authentication:'fixture-subscription',billing:'fixture-precharge-stop',organization:'fixture-purpose',isolation:'fixture-isolation'};

// There is deliberately no issuer/verifier for real account or billing
// evidence in this stage. No configuration or caller-supplied value can turn
// this decision into a real-resource capability.
export function assessRealSubscriptionAdmission() {
  return Object.freeze({eligible:false,state:'blocked',reason:'real-resource-boundary-unavailable'});
}

function validPin(pin:any) {
  strict(pin,['resource','executable','version','integrity','configuration','authorizationGeneration','billingGeneration','policyGeneration','isolationGeneration'],'fixture pin');
  if(pin.resource!==FIXTURE_RESOURCE||pin.executable!=='fixture-node'||pin.version!=='fixture-v1'||pin.integrity!=='f'.repeat(64)||
     typeof pin.configuration!=='string'||!/^fixture-config-[a-z0-9]+$/.test(pin.configuration)||
     !['authorizationGeneration','billingGeneration','policyGeneration','isolationGeneration'].every(k=>Number.isSafeInteger(pin[k])&&pin[k]>=0))throw Error('non-fixture identity denied');
}
function validBudget(b:any) {
  strict(b,['maxDelegations','maxInputBytes','maxOutputBytes','maxDurationMs','minIntervalMs'],'fixture budget');
  if(!Number.isSafeInteger(b.maxDelegations)||b.maxDelegations<1||b.maxDelegations>5||
    !Number.isSafeInteger(b.maxInputBytes)||b.maxInputBytes<1||b.maxInputBytes>8192||
    !Number.isSafeInteger(b.maxOutputBytes)||b.maxOutputBytes<1||b.maxOutputBytes>65536||
    !Number.isSafeInteger(b.maxDurationMs)||b.maxDurationMs<1||b.maxDurationMs>60000||
    !Number.isSafeInteger(b.minIntervalMs)||b.minIntervalMs<0)throw Error('invalid fixture budget');
}

// Only explicit, unique, resource- and generation-bound synthetic evidence can
// pass this simulation. No real evidence issuer or real enable path exists.
export function evaluateSyntheticEvidence(pin:any,evidence:any,now:number) {
  try {
    validPin(pin);if(!Number.isSafeInteger(now)||now<0||!Array.isArray(evidence)||evidence.length!==KINDS.length)return false;
    const seen=new Set();
    for(const e of evidence){
      strict(e,['kind','source','resource','binding','checkedAt','validUntil','claim','limitations'],'fixture evidence');
      if(!KINDS.includes(e.kind)||seen.has(e.kind)||e.source!=='synthetic-independent-fixture'||e.resource!==FIXTURE_RESOURCE||
        e.binding!==digest(pin)||!Number.isSafeInteger(e.checkedAt)||!Number.isSafeInteger(e.validUntil)||
        e.checkedAt>now||e.validUntil<=now||e.claim!==CLAIMS[e.kind]||e.limitations!=='synthetic-only')return false;
      seen.add(e.kind);
    }
    return seen.size===KINDS.length;
  } catch {return false;}
}

// The injected journal is owned by the synthetic test host. save must durably
// persist synchronously before returning for crash tests; this module cannot
// verify that property and is not a production ledger or trust attestation.
export class SyntheticSubscriptionGuard {
  #pin;#budget;#journal;#state;
  constructor(pin:any,budget:any,journal:any,mode:'create'|'resume') {
    validPin(pin);validBudget(budget);
    if(!journal||typeof journal.load!=='function'||typeof journal.save!=='function'||!['create','resume'].includes(mode))throw Error('fixture journal required');
    this.#pin=structuredClone(pin);this.#budget=structuredClone(budget);this.#journal=journal;
    const existing=journal.load();
    if(mode==='create'){
      if(existing!==null)throw Error('fixture state exists');
      this.#state={version:1,binding:digest({pin,budget,prompt:FIXTURE_PROMPT}),state:'disabled',attempt:null,delegations:0,lastLaunch:null,telemetry:'unknown',reservation:false};
      this.#save(this.#state);
    }else{
      if(!existing)throw Error('fixture state missing');
      this.#validate(existing);this.#state=structuredClone(existing);
      if(this.#state.state==='in_flight')this.#save({...this.#state,state:'unknown_in_flight'});
    }
  }
  #validate(s:any){
    strict(s,['version','binding','state','attempt','delegations','lastLaunch','telemetry','reservation'],'fixture state');
    if(s.version!==1||s.binding!==digest({pin:this.#pin,budget:this.#budget,prompt:FIXTURE_PROMPT})||
      !['disabled','eligible','in_flight','suspended_exhaustion','blocked','unknown_in_flight'].includes(s.state)||
      !Number.isSafeInteger(s.delegations)||s.delegations<0||s.delegations>this.#budget.maxDelegations||
      !(s.lastLaunch===null||(Number.isSafeInteger(s.lastLaunch)&&s.lastLaunch>=0))||
      !['unknown','available','exhausted'].includes(s.telemetry)||typeof s.reservation!=='boolean')throw Error('invalid fixture state');
    if(s.attempt!==null){strict(s.attempt,['id','launched'],'fixture attempt');if(!/^fixture-attempt-[1-9][0-9]*$/.test(s.attempt.id)||typeof s.attempt.launched!=='boolean')throw Error('invalid fixture attempt');}
    if((s.attempt===null)!==(!s.reservation)||(['in_flight','unknown_in_flight'].includes(s.state)&&s.attempt===null)||
       (s.attempt!==null&&(!['in_flight','unknown_in_flight','suspended_exhaustion'].includes(s.state)||s.attempt.id!=='fixture-attempt-'+s.delegations||
         (s.attempt.launched&&s.lastLaunch===null)))||
       (s.state==='eligible'&&s.telemetry==='exhausted')||(s.state==='suspended_exhaustion'&&s.telemetry!=='exhausted'))throw Error('contradictory fixture state');
  }
  #save(next:any){this.#validate(next);this.#journal.save(structuredClone(next));this.#state=structuredClone(next);}
  snapshot(){return structuredClone(this.#state);}
  enable(evidence:any,now:number,telemetry:'unknown'|'available'|'exhausted'='unknown'){
    if(!['disabled','blocked'].includes(this.#state.state)||this.#state.attempt)throw Error('fixture recovery required');
    if(!['unknown','available','exhausted'].includes(telemetry))throw Error('invalid telemetry');
    const valid=evaluateSyntheticEvidence(this.#pin,evidence,now);
    const state=!valid?'blocked':telemetry==='exhausted'?'suspended_exhaustion':'eligible';
    this.#save({...this.#state,state,telemetry});return state;
  }
  // Commit intent before any fixture runner is entered.
  begin(request:any,evidence:any,currentPin:any,now:number){
    strict(request,[],'fixture diagnostic request');
    if(this.#state.state!=='eligible'||!evaluateSyntheticEvidence(currentPin,evidence,now)||digest(currentPin)!==digest(this.#pin)){
      if(!this.#state.attempt)this.#save({...this.#state,state:'blocked'});throw Error('fixture admission denied');
    }
    if(Buffer.byteLength(FIXTURE_PROMPT,'utf8')>this.#budget.maxInputBytes||this.#state.delegations>=this.#budget.maxDelegations||
       (this.#state.lastLaunch!==null&&now-this.#state.lastLaunch<this.#budget.minIntervalMs))throw Error('fixture budget denied');
    const id='fixture-attempt-'+(this.#state.delegations+1);
    this.#save({...this.#state,state:'in_flight',attempt:{id,launched:false},delegations:this.#state.delegations+1,reservation:true});return id;
  }
  consumeLaunch(id:string,evidence:any,currentPin:any,now:number){
    if(this.#state.state!=='in_flight'||this.#state.attempt?.id!==id||this.#state.attempt.launched)throw Error('fixture launch denied');
    if(!evaluateSyntheticEvidence(currentPin,evidence,now)||digest(currentPin)!==digest(this.#pin)){
      this.#save({...this.#state,state:'unknown_in_flight'});throw Error('fixture prelaunch changed');
    }
    this.#save({...this.#state,attempt:{id,launched:true},lastLaunch:now});
  }
  invalidate(){
    const state=this.#state.attempt?'unknown_in_flight':'blocked';this.#save({...this.#state,state});
  }
  revalidate(evidence:any,currentPin:any,now:number){
    if(!evaluateSyntheticEvidence(currentPin,evidence,now)||digest(currentPin)!==digest(this.#pin)){
      this.invalidate();return false;
    }
    return true;
  }
  exhaustion(){this.#save({...this.#state,state:'suspended_exhaustion',telemetry:'exhausted'});}
  recover(evidence:any,availability:any,now:number){
    if(this.#state.state!=='suspended_exhaustion'||this.#state.attempt)throw Error('fixture unresolved');
    strict(availability,['source','resource','binding','checkedAt','validUntil','claim'],'fixture availability');
    if(!evaluateSyntheticEvidence(this.#pin,evidence,now)||availability.source!=='synthetic-independent-fixture'||
      availability.resource!==FIXTURE_RESOURCE||availability.binding!==digest(this.#pin)||availability.claim!=='fixture-available'||
      !Number.isSafeInteger(availability.checkedAt)||!Number.isSafeInteger(availability.validUntil)||
      availability.checkedAt>now||availability.validUntil<=now)throw Error('fixture availability unknown');
    this.#save({...this.#state,state:'eligible',telemetry:'available'});
  }
  unknown(id:string){if(this.#state.attempt?.id!==id)throw Error('fixture attempt mismatch');
    if(this.#state.state!=='suspended_exhaustion')this.#save({...this.#state,state:'unknown_in_flight'});}
  limits(){return {...this.#budget};}
}

// Provisional classification is deliberately limited to hand-authored signals.
// No real CLI response, stderr, schema or exhaustion mapping is asserted.
export function classifySyntheticSignal(signal:unknown){
  if(signal==='fixture-exhausted')return 'exhausted';
  if(signal==='fixture-terminal-success')return 'terminal_success';
  return 'unknown';
}

// Diagnostic-only composition: a fixed hand-authored prompt and the existing
// hash-checked synthetic Node fixture. The constructor accepts only fixture
// modes; there is no real executable, arbitrary argv, environment or DSH path.
export function createSyntheticDiagnostic(guard:SyntheticSubscriptionGuard,mode:'normal'|'hang'='normal'){
  if(!(guard instanceof SyntheticSubscriptionGuard)||!['normal','hang'].includes(mode))throw Error('synthetic diagnostic only');
  const runner=createSyntheticAdapter(mode);let calls=0,active:AbortController|null=null;
  return Object.freeze({
    get launches(){return calls;},
    cancel(){if(!active)return false;try{guard.invalidate();}finally{active.abort();}return true;},
    async run(request:any,evidence:any,pin:any,now:number,onSpawn?:()=>void){
      const id=guard.begin(request,evidence,pin,now);
      guard.consumeLaunch(id,evidence,pin,now);calls++;const controller=new AbortController();active=controller;
      try {
        const {process,response}=await runner({text:FIXTURE_PROMPT},{timeoutMs:guard.limits().maxDurationMs,signal:controller.signal,onSpawn});
        const outputWithinLimit=process.stdout.length<=guard.limits().maxOutputBytes;
        // Never return stdout, stderr, candidate, or a release/DSH handle.
        const localClosed=process.complete&&process.exitObserved&&process.exitCode===0&&process.signal===null&&process.reason==='closed';
        const logical=guard.snapshot().state==='in_flight'&&localClosed&&outputWithinLimit&&response?'synthetic_terminal_success':'unknown';
        guard.unknown(id);
        return Object.freeze({attempt:id,logical,localClosed,remoteQuiescence:'unknown',remoteEffects:'unknown',usage:'unknown',ordinaryRelease:false});
      } catch {guard.unknown(id);return Object.freeze({attempt:id,logical:'unknown',localClosed:false,remoteQuiescence:'unknown',remoteEffects:'unknown',usage:'unknown',ordinaryRelease:false});}
      finally {if(active===controller)active=null;}
    }
  });
}
