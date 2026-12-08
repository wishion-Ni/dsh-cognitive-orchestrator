// Offline-only selection policy. This never issues a real resource grant,
// starts a process, registers a provider, or grants result-release authority.
export type MvpMode='off'|'manual'|'auto';
export type MvpStatus='available'|'quota_exhausted'|'temporarily_unavailable'|'authentication_required'|'billing_risk'|'known_failure'|'unknown_in_flight'|'disabled';
const modes=new Set(['off','manual','auto']);
const statuses=new Set(['available','quota_exhausted','temporarily_unavailable','authentication_required','billing_risk','known_failure','unknown_in_flight']);

// Explicit synthetic fixture codes only; these are not a real CLI error mapping.
export function classifySyntheticResult(process:any,response:any,fixtureCode:string|null=null):MvpStatus {
  if(!process||!['not_sent','possibly_sent'].includes(process.dispatch))return 'unknown_in_flight';
  if(process.dispatch==='not_sent'){
    if(process.spawnObserved||process.exitObserved||process.complete)return 'unknown_in_flight';
    return 'known_failure';
  }
  if(!process.creationAttempted||!process.spawnObserved||!process.exitObserved||!process.complete||
     process.reason!=='closed'||process.signal!==null||!Number.isSafeInteger(process.exitCode))return 'unknown_in_flight';
  if(process.exitCode===0){
    if(fixtureCode!==null)return 'unknown_in_flight';
    return response&&typeof response.candidate==='string'?'available':'known_failure';
  }
  if(response)return 'unknown_in_flight';
  const codes:Record<string,MvpStatus>={'fixture:quota':'quota_exhausted','fixture:authentication':'authentication_required',
    'fixture:temporary':'temporarily_unavailable','fixture:billing-risk':'billing_risk','fixture:known-failure':'known_failure'};
  return fixtureCode&&Object.hasOwn(codes,fixtureCode)?codes[fixtureCode]:'known_failure';
}

// A trusted synthetic test host owns this closure. Model request fields are not
// authority. The separate real admission and publication gates remain closed.
export function createSyntheticMvpGate(){
  let mode:MvpMode='off',state:MvpStatus='available',suspended=false;
  function configure(next:MvpMode){if(!modes.has(next))throw Error('invalid mode');mode=next;}
  function decide(trigger:'user'|'auto',hostScope:{current:boolean;allowAuto:boolean}){
    if(mode==='off')return Object.freeze({dispatch:false,status:'disabled',fallback:'direct'});
    if(!hostScope||hostScope.current!==true)return Object.freeze({dispatch:false,status:'disabled',fallback:'human'});
    if(state==='unknown_in_flight'||suspended||state!=='available')return Object.freeze({dispatch:false,status:state,fallback:'direct'});
    if(trigger==='user')return Object.freeze({dispatch:true,status:'available',fallback:'none'});
    if(trigger==='auto'&&mode==='auto'&&hostScope.allowAuto===true)return Object.freeze({dispatch:true,status:'available',fallback:'none'});
    return Object.freeze({dispatch:false,status:'disabled',fallback:'direct'});
  }
  function observe(next:MvpStatus){
    if(!statuses.has(next))throw Error('invalid synthetic status');
    if(state==='unknown_in_flight')throw Error('unresolved attempt');
    if(suspended&&next!=='unknown_in_flight')throw Error('quota recovery required');
    state=next;if(next==='quota_exhausted')suspended=true;
  }
  function resumeQuota(action:'user'|'reset_evidence',currentAuthorization:boolean){
    if(!suspended||state!=='quota_exhausted'||!['user','reset_evidence'].includes(action)||currentAuthorization!==true)
      throw Error('quota resume denied');
    state='available';suspended=false;
  }
  return Object.freeze({configure,decide,observe,resumeQuota,status:()=>mode==='off'?'disabled':state});
}
