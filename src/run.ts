
import {canonical,digest,logicalRequestIdentity,strict,str,natural,validateRequest,validateBudget,validateGrant,validateCapability,validateResult,validatePacket,usageTotal,validateReview} from './contracts.ts';
import {MockProvider} from './providers/mock.ts';
import {createRequire} from 'node:module';
import {manifest,review,handoff} from './evidence.ts';
const loadTrusted=createRequire(import.meta.url);

// This class models a trusted synthetic host. Request fields are never authority.
export class OfflineController {
  #grant; #capability; #budget; #host; #inputs; #clock; #backend; #current=null; #generation=0;
  #logical=new Map(); #seq=0; #attemptSeq=0; #reservations=0; #unknownUsage=0; #attempts=0; #delegations=0;
  #events=[]; #quarantine=[]; #records=[]; #accepted=[]; #initialized=true; #reviewAttempts=0; #reviewDelegations=0;
  #reviewGrants=new Map(); #reviewSeq=0; #journal;
  constructor({grant,capability,budget,host,inputs,clock=()=>Date.now(),scenario='success',resume=false,journal=null,syntheticBackend=null}) {
    if(resume)throw Error('restart/resume refused: process-bound offline state');
    validateGrant(grant);validateCapability(capability);validateBudget(budget);
    strict(host,['taskId','baseline','resourceId','provider','adapterVersion','purpose','audience','classification','depth','implementer'],'host');
    for(const k of ['taskId','baseline','resourceId','provider','adapterVersion','purpose','audience','classification','implementer'])str(host[k],k);
    natural(host.depth,'depth');
    const isMock=host.provider==='mock'&&host.adapterVersion==='mock-v1'&&capability.mockOnly===true&&syntheticBackend===null;
    let isR7=false;
    if(host.provider==='r7-synthetic-subprocess'){
      const {isR7SyntheticBackend,r7Identity}=loadTrusted('./providers/r7-synthetic.ts');
      isR7=host.adapterVersion===r7Identity.adapterVersion&&host.resourceId===r7Identity.resourceId&&capability.syntheticProcessOnly===true&&
        grant.ownerDomain==='synthetic'&&isR7SyntheticBackend(syntheticBackend)&&loadTrusted('./durable.ts').isDurableJournal(journal);
    }
    if((!isMock&&!isR7)||host.classification!=='synthetic'||host.audience!=='synthetic')throw Error('offline synthetic mock only or trusted subprocess required');
    if(!inputs||typeof inputs!=='object'||Array.isArray(inputs))throw Error('invalid inputs');
    if(journal!==null&&(!journal||['begin','notSent','settle','cancel'].some(k=>typeof journal[k]!=='function')))throw Error('invalid synthetic journal');
    this.#journal=journal;this.#grant=structuredClone(grant);this.#capability=structuredClone(capability);this.#budget=structuredClone(budget);this.#host=structuredClone(host);this.#inputs=structuredClone(inputs);this.#clock=clock;this.#backend=isR7?syntheticBackend:new MockProvider(scenario);
  }
  #normalize(request) {
    const req=structuredClone(request);validateRequest(req);
    for(const key of ['inputRefs','requestedScope','acceptanceCriteria'])req[key].sort();
    return req;
  }
  #authorize(req) {
    validateRequest(req);let g=this.#grant,c=this.#capability,h=this.#host,b=this.#budget,t=this.#clock();
    validateGrant(g);validateCapability(c);validateBudget(b);
    if(!Number.isFinite(t))throw Error('invalid clock');
    if(g.revoked||t>=Date.parse(g.expiresAt)||t>=Date.parse(g.verification.validUntil)||t<Date.parse(g.verification.checkedAt)||t>=Date.parse(c.validUntil)||t<Date.parse(c.checkedAt)||t>=Date.parse(b.deadline))throw Error('expired/revoked/stale');
    for(const k of ['taskId','resourceId','provider','adapterVersion','purpose','audience','classification'])if(g[k]!==h[k])throw Error('grant binding mismatch: '+k);
    if(c.provider!==h.provider||c.adapterVersion!==h.adapterVersion)throw Error('capability binding mismatch');
    for(const k of ['entitlement','auth','billing'])if(g.verification[k]!=='verified')throw Error('unverified '+k);
    if(g.ownerDomain==='organization'&&g.verification.organizationAuthorized!=='verified')throw Error('organization unauthorized');
    if(h.depth>b.maxDepth)throw Error('depth exceeded');
    for(const scope of req.requestedScope)if(!g.scopes.includes(scope)||!c.scopes.includes(scope))throw Error('scope denied');
    const hashes=Object.create(null),contents=Object.create(null);
    if(req.inputRefs.length&&!req.requestedScope.includes('read'))throw Error('input requires read scope');
    for(const ref of req.inputRefs) {
      if(!Object.hasOwn(this.#inputs,ref)||!Object.hasOwn(g.inputHashes,ref)||typeof this.#inputs[ref]!=='string')throw Error('missing input');
      const content=this.#inputs[ref], hash=digest(content);
      if(hash!==g.inputHashes[ref])throw Error('input changed');
      hashes[ref]=hash;contents[ref]=content;
    }
    const size=Buffer.byteLength(canonical(req),'utf8')+req.inputRefs.reduce((n,k)=>n+Buffer.byteLength(contents[k],'utf8'),0);
    if(size>b.maxContextBytes)throw Error('context exceeded');
    return {hashes,contents,size};
  }
  #identity(req,hashes,reviewTarget=null) {
    return logicalRequestIdentity({taskId:this.#host.taskId,baseline:this.#host.baseline,request:req,resourceId:this.#host.resourceId,provider:this.#host.provider,adapterVersion:this.#host.adapterVersion,grantId:this.#grant.id,inputHashes:hashes,reviewTarget});
  }
  #candidate(logicalId,integrated=false) {
    const r=this.#records.findLast(x=>x.logicalId===logicalId);
    if(!r||(integrated&&!r.integrated))throw Error('candidate unavailable');
    this.#authorize(r.req);
    if(r.fenced||r.generation!==this.#generation||r.manifest.revision!==this.#host.baseline||digest(r.result.text)!==r.manifest.sha256)throw Error('candidate stale or fenced');
    if(r.reviewTarget){const target=this.#candidate(r.reviewTarget.logicalId,true);if(canonical(this.#target(target))!==canonical(r.reviewTarget))throw Error('review target stale');}
    return r;
  }
  #target(r) { return {logicalId:r.logicalId,attemptId:r.attemptId,artifactId:r.manifest.artifactId,sha256:r.manifest.sha256,revision:r.manifest.revision}; }
  // Trusted host explicitly binds a reserved review to one candidate and one exact request.
  authorizeRequiredReview(logicalId,reviewRequest) {
    if(this.#journal)throw Error('durable review unsupported');
    const r=this.#candidate(logicalId,true),req=this.#normalize(reviewRequest);
    if(r.status!=='completed'||req.mode!=='review'||canonical(req.acceptanceCriteria)!==canonical([...r.criteria].sort()))throw Error('review authorization mismatch');
    const {hashes,size}=this.#authorize(req);if(size+Buffer.byteLength(r.result.text,'utf8')>this.#budget.maxContextBytes)throw Error('review context exceeded');
    const id='review-auth-'+(++this.#reviewSeq),target=this.#target(r);
    this.#reviewGrants.set(id,{identity:this.#identity(req,hashes),target,used:false});
    return id;
  }
  submit(request, control={}) {
    if(!control||typeof control!=='object'||Array.isArray(control))throw Error('invalid host control');
    const keys=Object.keys(control);
    if(keys.length===0)control={override:false,reason:'',retryLogicalId:null,reviewAuthorizationId:null};
    else if(keys.length===3&&['override','reason','retryLogicalId'].every(k=>Object.hasOwn(control,k)))control={...control,reviewAuthorizationId:null};
    else strict(control,['override','reason','retryLogicalId','reviewAuthorizationId'],'host control');
    if(typeof control.override!=='boolean'||typeof control.reason!=='string'||(control.retryLogicalId!==null&&typeof control.retryLogicalId!=='string')||(control.reviewAuthorizationId!==null&&typeof control.reviewAuthorizationId!=='string'))throw Error('invalid host control');
    const req=this.#normalize(request), {hashes,contents,size}=this.#authorize(req);
    if(this.#current)throw Error('in-flight slot unavailable');
    let reviewGrant=null,reviewTarget=null,reviewContent=null;
    if(control.reviewAuthorizationId!==null) {
      reviewGrant=this.#reviewGrants.get(control.reviewAuthorizationId);
      if(!reviewGrant||reviewGrant.used||req.mode!=='review'||reviewGrant.identity!==this.#identity(req,hashes))throw Error('invalid review authorization');
      const r=this.#candidate(reviewGrant.target.logicalId,true);
      if(canonical(this.#target(r))!==canonical(reviewGrant.target))throw Error('review target stale');
      reviewTarget=structuredClone(reviewGrant.target);reviewContent=r.result.text;
      if(size+Buffer.byteLength(reviewContent,'utf8')>this.#budget.maxContextBytes)throw Error('review context exceeded');
    }
    const identity=this.#identity(req,hashes,reviewTarget);
    let previous=this.#logical.get(identity),isRetry=control.retryLogicalId!==null;
    if(control.override&&!control.reason.trim())throw Error('override requires reason');
    if(isRetry&&(!previous||previous.id!==control.retryLogicalId||!previous.retryable||control.override))throw Error('unsafe retry');
    if(previous&&!isRetry&&!control.override)throw Error('duplicate request');
    const reserved=reviewGrant!==null,reserve=this.#budget.reviewReserve;
    const limitAttempts=this.#budget.maxAttempts-(reserved?0:Math.max(0,reserve-this.#reviewAttempts)),limitLogical=this.#budget.maxDelegations-(reserved?0:Math.max(0,reserve-this.#reviewDelegations));
    const needsAllocation=!isRetry||previous.allocated===false;
    if(this.#attempts>=limitAttempts||(needsAllocation&&this.#delegations>=limitLogical))throw Error('budget or review reserve exhausted');
    const logicalId=isRetry?previous.id:'logical-'+(++this.#seq),attemptId='attempt-'+(++this.#attemptSeq);
    const gen=this.#generation;
    const packet=Object.freeze({taskId:this.#host.taskId,baseline:this.#host.baseline,logicalId,attemptId,resourceId:this.#host.resourceId,provider:this.#host.provider,adapterVersion:this.#host.adapterVersion,grantId:this.#grant.id,inputHashes:Object.freeze({...hashes}),inputContents:Object.freeze({...contents}),reviewTarget:reviewTarget&&Object.freeze(reviewTarget),reviewContent,effectiveScope:Object.freeze([...req.requestedScope]),deadline:this.#budget.deadline,request:req});
    validatePacket(packet);
    // A trusted synthetic journal receives the exact allocated packet and
    // commits its reservation before the synthetic boundary. No predicted IDs.
    if(this.#journal)this.#journal.begin(packet,{identity,reserved,isRetry,generation:gen});
    if(needsAllocation){this.#delegations++;if(reserved)this.#reviewDelegations++;}this.#attempts++;if(reserved)this.#reviewAttempts++;this.#reservations++;
    this.#logical.set(identity,{id:logicalId,retryable:false,allocated:true});
    const job={logicalId,attemptId,identity,gen,packet,req,size,stopped:false,phase:'running',handle:null,settled:false,resolve:null,timer:null};
    this.#current=job;this.#events.push({type:'reserved',logicalId,attemptId,contextBytes:size+(reviewContent===null?0:Buffer.byteLength(reviewContent,'utf8'))});
    const answer=new Promise(resolve=>{job.resolve=resolve;});
    // Intent is recorded before start crosses the synthetic boundary.
    this.#events.push({type:'dispatch_intent',logicalId,attemptId});
    if(this.#journal){
      try{
        const current=this.#authorize(req);
        if(gen!==this.#generation||packet.baseline!==this.#host.baseline||canonical(current.hashes)!==canonical(packet.inputHashes)||canonical(current.contents)!==canonical(packet.inputContents))throw Error('authorization changed after durable intent');
      }catch{
        try{this.#journal.notSent(packet,gen);}catch{this.#markUnknown(job,'durable_not_sent_settlement_failed');return answer;}
        this.#current=null;this.#attempts--;if(reserved)this.#reviewAttempts--;this.#reservations--;
        if(needsAllocation){this.#delegations--;if(reserved)this.#reviewDelegations--;}
        this.#logical.set(identity,{id:logicalId,retryable:true,allocated:!needsAllocation});
        this.#events.push({type:'pre_dispatch_failure',logicalId,attemptId});
        this.#settle(job,{status:'pre_dispatch_failure',logicalId,attemptId});return answer;
      }
    }
    let handle;
    try { handle=this.#backend.start(packet,()=>{
      const current=this.#authorize(req);
      if(this.#current!==job||job.phase!=='running'||gen!==this.#generation||packet.baseline!==this.#host.baseline||
        canonical(current.hashes)!==canonical(packet.inputHashes)||canonical(current.contents)!==canonical(packet.inputContents))throw Error('authorization changed before synthetic launch');
      if(this.#host.provider==='r7-synthetic-subprocess')this.#journal.assertIntent(packet,gen);
    }); } catch {
      if(reviewGrant)reviewGrant.used=true;
      this.#markUnknown(job,'ambiguous_start_exception');return answer;
    }
    job.handle=handle;
    if(handle&&handle.sent===false) {
      if(this.#journal)try{this.#journal.notSent(packet,gen);}catch{this.#markUnknown(job,'durable_not_sent_settlement_failed');return answer;}
      this.#current=null;this.#attempts--;if(reserved)this.#reviewAttempts--;this.#reservations--;
      if(needsAllocation){this.#delegations--;if(reserved)this.#reviewDelegations--;}
      this.#logical.set(identity,{id:logicalId,retryable:true,allocated:!needsAllocation});
      this.#events.push({type:'pre_dispatch_failure',logicalId,attemptId});
      this.#settle(job,{status:'pre_dispatch_failure',logicalId,attemptId});return answer;
    }
    if(reviewGrant)reviewGrant.used=true;
    if(!handle||handle.sent!==true||!handle.result||typeof handle.dispose!=='function') {
      this.#markUnknown(job,'invalid_dispatch_handle');return answer;
    }
    this.#events.push({type:'dispatching',logicalId,attemptId});
    const due=Math.min(Date.parse(this.#budget.deadline),Date.parse(this.#grant.expiresAt),Date.parse(this.#grant.verification.validUntil),Date.parse(this.#capability.validUntil));
    this.#schedule(job,due);
    Promise.resolve(handle.result).then(result=>this.#finish(job,result),()=>this.#finish(job,null));
    return answer;
  }
  #schedule(job,due) {
    if(this.#current!==job||job.phase!=='running')return;
    const remaining=due-this.#clock();
    if(remaining<=0){this.timeout();return;}
    job.timer=setTimeout(()=>this.#schedule(job,due),Math.min(2147483647,remaining));
  }
  #settle(job,value) {
    if(job.settled)return;
    job.settled=true;job.resolve(value);
  }
  #markUnknown(job,reason) {
    if(job.timer)clearTimeout(job.timer);
    job.phase='unknown_in_flight';job.stopped=true;this.#generation++;
    this.#events.push({type:'unknown_in_flight',reason,logicalId:job.logicalId,attemptId:job.attemptId});
    this.#quarantine.push({logicalId:job.logicalId,attemptId:job.attemptId,reason:'unknown_outcome'});
    this.#settle(job,{status:'unknown_in_flight',logicalId:job.logicalId,attemptId:job.attemptId});
  }
  #finish(job,result) {
    if(job.timer)clearTimeout(job.timer);
    if(this.#current!==job){
      // The old attempt was already fenced; do not invalidate a newer run.
      this.#quarantine.push({logicalId:job.logicalId,attemptId:job.attemptId,reason:'late_after_reconciliation'});
      this.#settle(job,{status:'quarantined',logicalId:job.logicalId,attemptId:job.attemptId});return;
    }
    try { validateResult(result); result=structuredClone(result); } catch { result=null; }
    if(!result||result.status==='unknown'||result.quiescence==='unknown'||result.effects==='unknown') {this.#markUnknown(job,'unknown_outcome');return;}
    // Estimates and incomplete measurements are not proven settlement, even when numeric.
    const usageUncertain=!['reported','actual'].includes(result.usage.source)||result.usage.coverage!=='complete'||usageTotal(result.usage)===null;
    let valid=true;try {this.#authorize(job.req);if(job.packet.reviewTarget){const target=this.#candidate(job.packet.reviewTarget.logicalId,true);if(canonical(this.#target(target))!==canonical(job.packet.reviewTarget))throw Error('review target stale');}} catch {valid=false;}
    const fenced=job.stopped||job.gen!==this.#generation||!valid||job.packet.baseline!==this.#host.baseline;
    if(this.#journal)try{this.#journal.settle(job.packet,{status:result.status,usage:result.usage,fenced,generation:job.gen});}catch{this.#markUnknown(job,'durable_settlement_failed');return;}
    if(usageUncertain)this.#unknownUsage++;else this.#reservations--;
    this.#current=null;
    if(fenced) {
      this.#quarantine.push({logicalId:job.logicalId,attemptId:job.attemptId,reason:'publication_fenced'});
      this.#events.push({type:'quarantined',logicalId:job.logicalId,attemptId:job.attemptId});
      this.#settle(job,{status:'quarantined',logicalId:job.logicalId,attemptId:job.attemptId});return;
    }
    const m=manifest(result.text,job.packet.baseline,this.#host.classification,this.#host.provider);
    const record={logicalId:job.logicalId,attemptId:job.attemptId,status:result.status,result,manifest:m,criteria:[...job.req.acceptanceCriteria],req:structuredClone(job.req),generation:job.gen,reviewTarget:job.packet.reviewTarget,integrated:false};
    this.#records.push(record);this.#logical.set(job.identity,{id:job.logicalId,retryable:result.status==='failed'&&result.retryable,allocated:true});
    this.#events.push({type:result.status,logicalId:job.logicalId,attemptId:job.attemptId,usageTotal:usageTotal(result.usage)});
    this.#settle(job,{status:result.status,logicalId:job.logicalId,attemptId:job.attemptId,manifest:m,usage:structuredClone(result.usage),remaining:[...result.remaining]});
  }
  stop(reason='cancelled') {
    if(!['cancelled','timeout','revoked'].includes(reason))throw Error('invalid stop reason');
    const job=this.#current;if(!job){this.#generation++;this.#events.push({type:reason});return false;}
    if(job.phase!=='running')return false;
    if(this.#journal)try{this.#journal.cancel(job.packet,job.gen);}catch{this.#events.push({type:'durable_cancel_failed',logicalId:job.logicalId,attemptId:job.attemptId});}
    this.#generation++;job.stopped=true;job.phase='stopped';if(job.handle)job.handle.dispose();if(job.timer)clearTimeout(job.timer);
    this.#events.push({type:reason,logicalId:job.logicalId,attemptId:job.attemptId});
    this.#settle(job,{status:reason,logicalId:job.logicalId,attemptId:job.attemptId});return true;
  }
  cancel(){return this.stop('cancelled');}
  timeout(){return this.stop('timeout');}
  revoke(){this.#grant.revoked=true;return this.stop('revoked');}
  changeInput(ref,value){str(ref,'ref');if(typeof value!=='string')throw Error('invalid input');this.#inputs[ref]=value;}
  changeBaseline(v){str(v,'baseline');this.#host.baseline=v;}
  resolveMock(result){this.#backend.resolve(result);}
  inspectSyntheticTransfer(){return this.#backend.getTransfer();}
  reconcileSynthetic(evidence) {
    strict(evidence,['quiescence','effects'],'reconciliation');const {quiescence,effects}=evidence;
    const job=this.#current;
    if(!job||!['stopped','unknown_in_flight'].includes(job.phase)||!job.settled||quiescence!=='confirmed'||effects!=='none'||!this.#backend.isQuiescent())throw Error('reconciliation requires uncertain or stopped settled run and confirmed mock quiescence');
    if(this.#journal&&this.#host.provider==='r7-synthetic-subprocess')this.#journal.assertBinding(job.packet,job.gen);
    if(job.timer)clearTimeout(job.timer);this.#generation++;this.#current=null;this.#unknownUsage++;
    this.#logical.set(job.identity,{id:job.logicalId,retryable:false,allocated:true});this.#events.push({type:'synthetic_reconciled_usage_unknown',logicalId:job.logicalId,attemptId:job.attemptId});
  }
  // Return only readiness; candidate content stays in the controller.
  syntheticProviderKind() {return this.#host.provider;}
  checkCandidate(logicalId,attemptId) {
    const r=this.#candidate(logicalId);
    if(r.attemptId!==attemptId||!['completed','partial'].includes(r.status))throw Error('candidate attempt or status mismatch');
    return true;
  }
  // Non-content host binding used by the synthetic release boundary.
  describeCandidate(logicalId,attemptId) {
    this.checkCandidate(logicalId,attemptId);
    const r=this.#candidate(logicalId);
    return Object.freeze({taskId:this.#host.taskId,resourceId:this.#host.resourceId,provider:this.#host.provider,
      adapterVersion:this.#host.adapterVersion,purpose:this.#host.purpose,audience:this.#host.audience,
      classification:this.#host.classification,grantId:this.#grant.id,baseline:this.#host.baseline,
      inputHashes:structuredClone(this.#grant.inputHashes),generation:r.generation});
  }
  // Host-side disclosure checks the same immutable inputs, grant, revision and generation as integration.
  projectCandidate(logicalId,attemptId) {
    const r=this.#candidate(logicalId);
    if(r.attemptId!==attemptId||!['completed','partial'].includes(r.status))throw Error('candidate attempt or status mismatch');
    const candidate={status:r.status,logicalId:r.logicalId,attemptId:r.attemptId,text:r.result.text,remaining:[...r.result.remaining],manifest:structuredClone(r.manifest),accepted:false};
    if(Buffer.byteLength(JSON.stringify(candidate),'utf8')>8192)throw Error('candidate projection too large');
    return candidate;
  }
  // Byte-exact serialization evidence for a trusted host; this is not a release
  // receipt or authorization, and does not make downstream sinks safe.
  projectCandidateEncoded(logicalId,attemptId) {
    const json=JSON.stringify(this.projectCandidate(logicalId,attemptId));
    return Object.freeze({json,sha256:digest(json),bytes:Buffer.byteLength(json,'utf8')});
  }
  // Fence this exact candidate without advancing the generation of any newer active run.
  fenceCandidate(logicalId,attemptId) {
    const r=this.#records.findLast(x=>x.logicalId===logicalId&&x.attemptId===attemptId);
    if(!r)return false; r.fenced=true; return true;
  }
  integrate(logicalId) {
    const r=this.#candidate(logicalId);if(r.status!=='completed')throw Error('no completed candidate');
    r.integrated=true;return {integrated:true,accepted:false,manifest:r.manifest};
  }
  independentReview(logicalId,rr) {
    if(this.#journal)throw Error('durable independent review unsupported');
    const r=this.#candidate(logicalId,true);
    validateReview(rr);if(canonical([...rr.criteria].sort())!==canonical([...r.criteria].sort()))throw Error('criteria mismatch');
    const out=review(r.manifest,rr,this.#host.implementer,this.#target(r));r.review=out;return out;
  }
  acceptByHost(logicalId,revision) {
    if(this.#journal)throw Error('durable acceptance unsupported');
    const r=this.#candidate(logicalId,true);
    if(!r.review||r.review.verdict!=='PASS'||revision!==r.manifest.revision)throw Error('independent acceptance unavailable');
    review(r.manifest,r.review,this.#host.implementer,this.#target(r));
    if(this.#accepted.some(x=>x.logicalId===r.logicalId&&x.attemptId===r.attemptId))throw Error('candidate already accepted');
    this.#accepted.push({...this.#target(r),reviewer:r.review.reviewer});return {accepted:true,revision};
  }
  handoff(logicalId,missingCapability) {
    if(this.#journal)throw Error('durable handoff unsupported');
    const r=this.#candidate(logicalId);
    if(!r.result.remaining.length)throw Error('no remaining work');
    return handoff(logicalId,[r.manifest.sha256],[...r.result.remaining],missingCapability,this.#budget.maxAttempts-this.#attempts);
  }
  snapshot() {return structuredClone({initialized:this.#initialized,providerCalls:this.#backend.invocations,attempts:this.#attempts,delegations:this.#delegations,reservations:this.#reservations,unknownUsage:this.#unknownUsage,inFlight:!!this.#current,currentPhase:this.#current?.phase??null,events:this.#events,quarantine:this.#quarantine,accepted:this.#accepted});}
}
