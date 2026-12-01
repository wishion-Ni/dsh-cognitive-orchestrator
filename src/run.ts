
import {canonical,digest,strict,str,strings,natural,instant,validateRequest,validateBudget,validateGrant,validateCapability,validateResult,validatePacket,usageTotal,validateReview} from './contracts.ts';
import {MockProvider} from './providers/mock.ts';
import {manifest,review,handoff} from './evidence.ts';

export class OfflineController {
  #grant; #capability; #budget; #host; #inputs; #clock; #backend; #current=null; #generation=0;
  #logical=new Map(); #seq=0; #attemptSeq=0; #reservations=0; #unknownUsage=0; #attempts=0; #delegations=0;
  #events=[]; #quarantine=[]; #records=[]; #accepted=[]; #initialized=true; #reviewAttempts=0; #reviewDelegations=0;
  constructor({grant,capability,budget,host,inputs,clock=()=>Date.now(),scenario='success',resume=false}) {
    if(resume)throw Error('restart/resume refused: process-bound offline state');
    validateGrant(grant);validateCapability(capability);validateBudget(budget);
    strict(host,['taskId','baseline','resourceId','provider','adapterVersion','purpose','audience','classification','depth','implementer'],'host');
    for(const k of ['taskId','baseline','resourceId','provider','adapterVersion','purpose','audience','classification','implementer'])str(host[k],k);
    natural(host.depth,'depth');
    if(host.provider!=='mock'||host.adapterVersion!=='mock-v1'||host.classification!=='synthetic'||host.audience!=='synthetic'||capability.mockOnly!==true)throw Error('offline synthetic mock only');
    if(!inputs||typeof inputs!=='object'||Array.isArray(inputs))throw Error('invalid inputs');
    this.#grant=structuredClone(grant);this.#capability=structuredClone(capability);this.#budget=structuredClone(budget);this.#host=structuredClone(host);this.#inputs=structuredClone(inputs);this.#clock=clock;this.#backend=new MockProvider(scenario);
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
    for(const s of req.requestedScope)if(!g.scopes.includes(s)||!c.scopes.includes(s))throw Error('scope denied');
    const selected={};
    if(req.inputRefs.length&&!req.requestedScope.includes('read'))throw Error('input requires read scope');
    for(const ref of req.inputRefs) {
      if(!Object.hasOwn(this.#inputs,ref)||!Object.hasOwn(g.inputHashes,ref)||typeof this.#inputs[ref]!=='string')throw Error('missing input');
      const hash=digest(this.#inputs[ref]);if(hash!==g.inputHashes[ref])throw Error('input changed');
      selected[ref]=hash;
    }
    const size=Buffer.byteLength(canonical(req),'utf8')+req.inputRefs.reduce((n,k)=>n+Buffer.byteLength(this.#inputs[k],'utf8'),0);
    if(size>b.maxContextBytes)throw Error('context exceeded');
    return {hashes:selected,size};
  }
  #identity(req,hashes) { return digest({taskId:this.#host.taskId,baseline:this.#host.baseline,request:req,resourceId:this.#host.resourceId,provider:this.#host.provider,version:this.#host.adapterVersion,grantId:this.#grant.id,inputHashes:hashes}); }
  submit(request, control={}) {
    try {
      strict(control,['override','reason','retryLogicalId'],'host control');
    } catch { if(Object.keys(control).length!==0)throw Error('invalid host control'); control={override:false,reason:'',retryLogicalId:null}; }
    if(typeof control.override!=='boolean'||typeof control.reason!=='string'||(control.retryLogicalId!==null&&typeof control.retryLogicalId!=='string'))throw Error('invalid host control');
    const req=structuredClone(request), {hashes,size}=this.#authorize(req),identity=this.#identity(req,hashes);
    if(this.#current)throw Error('in-flight slot unavailable');
    let previous=this.#logical.get(identity),isRetry=control.retryLogicalId!==null;
    if(control.override&&!control.reason.trim())throw Error('override requires reason');
    if(isRetry&&(!previous||previous.id!==control.retryLogicalId||!previous.retryable||control.override))throw Error('unsafe retry');
    if(previous&&!isRetry&&!control.override)throw Error('duplicate request');
    const isReview=req.mode==='review',reserve=this.#budget.reviewReserve;
    const limitAttempts=this.#budget.maxAttempts-(isReview?0:Math.max(0,reserve-this.#reviewAttempts)),limitLogical=this.#budget.maxDelegations-(isReview?0:Math.max(0,reserve-this.#reviewDelegations));
    const needsAllocation=!isRetry||previous.allocated===false;
    if(this.#attempts>=limitAttempts||(needsAllocation&&this.#delegations>=limitLogical))throw Error('budget or review reserve exhausted');
    const logicalId=isRetry?previous.id:'logical-'+(++this.#seq),attemptId='attempt-'+(++this.#attemptSeq);
    if(needsAllocation){this.#delegations++;if(isReview)this.#reviewDelegations++;}this.#attempts++;if(isReview)this.#reviewAttempts++;this.#reservations++;
    this.#logical.set(identity,{id:logicalId,retryable:false,allocated:true});const gen=this.#generation;
    const packet=Object.freeze({taskId:this.#host.taskId,baseline:this.#host.baseline,logicalId,attemptId,resourceId:this.#host.resourceId,provider:'mock',adapterVersion:'mock-v1',grantId:this.#grant.id,inputHashes:Object.freeze({...hashes}),effectiveScope:Object.freeze([...req.requestedScope]),deadline:this.#budget.deadline,request:req});
    validatePacket(packet);
    const job={logicalId,attemptId,identity,gen,packet,req,size,stopped:false,handle:null,settled:false,resolve:null,timer:null};
    this.#current=job;this.#events.push({type:'reserved',logicalId,attemptId,contextBytes:size});
    let handle;
    try { handle=this.#backend.start(packet); } catch(e) {
      this.#current=null;this.#attempts--;if(isReview)this.#reviewAttempts--;this.#reservations--;if(needsAllocation){this.#delegations--;if(isReview)this.#reviewDelegations--;}this.#logical.set(identity,{id:logicalId,retryable:true,allocated:!needsAllocation});this.#events.push({type:'pre_dispatch_failure',logicalId,attemptId});return Promise.resolve({status:'pre_dispatch_failure',logicalId,attemptId});
    }
    job.handle=handle;
    if(!handle.sent) {
      this.#current=null;this.#attempts--;if(isReview)this.#reviewAttempts--;this.#reservations--;if(needsAllocation){this.#delegations--;if(isReview)this.#reviewDelegations--;}this.#logical.set(identity,{id:logicalId,retryable:true,allocated:!needsAllocation});
      this.#events.push({type:'pre_dispatch_failure',logicalId,attemptId});return Promise.resolve({status:'pre_dispatch_failure',logicalId,attemptId});
    }
    this.#events.push({type:'dispatching',logicalId,attemptId});
    const answer=new Promise(resolve=>{job.resolve=resolve;});
    const due=Math.min(Date.parse(this.#budget.deadline),Date.parse(this.#grant.expiresAt),Date.parse(this.#grant.verification.validUntil),Date.parse(this.#capability.validUntil));
    const ms=Math.max(0,Math.min(2147483647,due-this.#clock()));
    job.timer=setTimeout(()=>this.timeout(),ms);job.timer.unref();
    Promise.resolve(handle.result).then(result=>this.#finish(job,result),()=>this.#finish(job,null));
    return answer;
  }
  #finish(job,result) {
    if(job.timer)clearTimeout(job.timer);
    if(this.#current!==job){this.#quarantine.push({logicalId:job.logicalId,attemptId:job.attemptId,reason:'late_after_reconciliation'});return;}
    try { validateResult(result); result=structuredClone(result); } catch { result=null; }
    if(!result||result.status==='unknown'||result.quiescence==='unknown'||result.effects==='unknown') {
      job.stopped=true;this.#generation++;this.#events.push({type:'unknown_in_flight',logicalId:job.logicalId,attemptId:job.attemptId});
      this.#quarantine.push({logicalId:job.logicalId,attemptId:job.attemptId,reason:'unknown_outcome'});
      if(!job.settled){job.settled=true;job.resolve({status:'unknown_in_flight',logicalId:job.logicalId,attemptId:job.attemptId});}return;
    }
    const usageUncertain=result.usage.source==='unknown'||result.usage.coverage!=='complete';
    if(usageUncertain)this.#unknownUsage++;else this.#reservations--;
    this.#current=null;
    let valid=true;try {this.#authorize(job.req);} catch {valid=false;}
    const fenced=job.stopped||job.gen!==this.#generation||!valid||job.packet.baseline!==this.#host.baseline;
    if(fenced) {
      this.#quarantine.push({logicalId:job.logicalId,attemptId:job.attemptId,reason:'publication_fenced'});
      this.#events.push({type:'quarantined',logicalId:job.logicalId,attemptId:job.attemptId});
      if(!job.settled){job.settled=true;job.resolve({status:'quarantined',logicalId:job.logicalId,attemptId:job.attemptId});}return;
    }
    const m=manifest(result.text,job.packet.baseline,this.#host.classification);
    const record={logicalId:job.logicalId,attemptId:job.attemptId,status:result.status,result,manifest:m,criteria:[...job.req.acceptanceCriteria],req:structuredClone(job.req),generation:job.gen,integrated:false};
    this.#records.push(record);this.#logical.set(job.identity,{id:job.logicalId,retryable:result.status==='failed'&&result.retryable,allocated:true});
    this.#events.push({type:result.status,logicalId:job.logicalId,attemptId:job.attemptId,usageTotal:usageTotal(result.usage)});
    if(!job.settled){job.settled=true;job.resolve({status:result.status,logicalId:job.logicalId,attemptId:job.attemptId,manifest:m,usage:structuredClone(result.usage),remaining:[...result.remaining]});}
  }
  stop(reason='cancelled') {
    if(!['cancelled','timeout','revoked'].includes(reason))throw Error('invalid stop reason');
    const job=this.#current;if(!job){this.#generation++;this.#events.push({type:reason});return false;}
    this.#generation++;job.stopped=true;job.handle.dispose();if(job.timer)clearTimeout(job.timer);
    this.#events.push({type:reason,logicalId:job.logicalId,attemptId:job.attemptId});
    if(!job.settled){job.settled=true;job.resolve({status:reason,logicalId:job.logicalId,attemptId:job.attemptId});}return true;
  }
  cancel(){return this.stop('cancelled');}
  timeout(){return this.stop('timeout');}
  revoke(){this.#grant.revoked=true;return this.stop('revoked');}
  changeInput(ref,value){str(ref,'ref');if(typeof value!=='string')throw Error('invalid input');this.#inputs[ref]=value;}
  changeBaseline(v){str(v,'baseline');this.#host.baseline=v;}
  resolveMock(result){this.#backend.resolve(result);}
  reconcileSynthetic({quiescence,effects}) {
    strict({quiescence,effects},['quiescence','effects'],'reconciliation');
    if(!this.#current||quiescence!=='confirmed'||effects!=='none'||!this.#backend.isQuiescent())throw Error('reconciliation requires confirmed mock quiescence');
    const job=this.#current;this.#current=null;this.#unknownUsage++;
    this.#logical.set(job.identity,{id:job.logicalId,retryable:false});this.#events.push({type:'synthetic_reconciled_usage_unknown',logicalId:job.logicalId,attemptId:job.attemptId});
  }
  integrate(logicalId) {
    const r=this.#records.findLast(x=>x.logicalId===logicalId);
    if(!r||r.status!=='completed')throw Error('no completed candidate');
    this.#authorize(r.req);
    if(r.generation!==this.#generation||r.manifest.revision!==this.#host.baseline||digest(r.result.text)!==r.manifest.sha256)throw Error('publication fenced');
    r.integrated=true;return {integrated:true,accepted:false,manifest:r.manifest};
  }
  independentReview(logicalId,rr) {
    const r=this.#records.findLast(x=>x.logicalId===logicalId);if(!r||!r.integrated)throw Error('not integrated');
    this.#authorize(r.req);if(r.generation!==this.#generation||r.manifest.revision!==this.#host.baseline||digest(r.result.text)!==r.manifest.sha256)throw Error('review stale');
    validateReview(rr);if(canonical([...rr.criteria].sort())!==canonical([...r.criteria].sort()))throw Error('criteria mismatch');
    const out=review(r.manifest,rr,this.#host.implementer);r.review=out;return out;
  }
  acceptByHost(logicalId,revision) {
    const r=this.#records.findLast(x=>x.logicalId===logicalId);
    if(!r||!r.review||r.review.verdict!=='PASS'||revision!==r.manifest.revision||revision!==this.#host.baseline)throw Error('independent acceptance unavailable');
    this.#authorize(r.req);if(r.generation!==this.#generation||digest(r.result.text)!==r.manifest.sha256)throw Error('acceptance stale');
    this.#accepted.push({logicalId,revision,reviewer:r.review.reviewer});return {accepted:true,revision};
  }
  handoff(logicalId,missingCapability) {
    const r=this.#records.findLast(x=>x.logicalId===logicalId);if(!r||!r.result.remaining.length)throw Error('no remaining work');
    return handoff(logicalId,[r.manifest.sha256],[...r.result.remaining],missingCapability,this.#budget.maxAttempts-this.#attempts);
  }
  snapshot() {return structuredClone({initialized:this.#initialized,providerCalls:this.#backend.invocations,attempts:this.#attempts,delegations:this.#delegations,reservations:this.#reservations,unknownUsage:this.#unknownUsage,inFlight:!!this.#current,events:this.#events,quarantine:this.#quarantine,accepted:this.#accepted});}
}
