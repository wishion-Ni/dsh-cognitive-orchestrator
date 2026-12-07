import {createHash} from 'node:crypto';
import {isOfficialManualBackend,officialBackendBinding,revalidateOfficialBackend} from '../providers/manual-backend.ts';

// Trusted host-side publication building block; real use additionally requires
// a branded, revalidated official capability. This is not an OS sandbox, host
// plugin restriction or network delivery guarantee.
const sha256=text=>createHash('sha256').update(text,'utf8').digest('hex');

export class SyntheticReleaseAuthority {
  #agent; #session; #task; #route; #cwd; #config; #readCwd; #readConfig; #now;
  #releaseExpires; #executionExpires; #releaseRevoked=false; #executionRevoked=false;
  #manualCheck=null; #generation=0; #pending=null; #receipts=[]; #disposed=false; #busy=false; #timer=null; #pendingTtlMs; #expectedBinding; #executionDirectoryVersion; #allowedTargets; #scopeDigest; #usedTokens=new Set();
  constructor({agent,session,task,route,cwd,config,readCwd,readConfig,now,releaseExpires,executionExpires,classification,expectedBinding,allowedTargets,pendingTtlMs=30000,trustedBackend=null}) {
    const manual=isOfficialManualBackend(trustedBackend),approved=manual?officialBackendBinding(trustedBackend):null;
    if(!agent||!session||agent.session!==session||typeof session.id!=='string'||!session.id||
      typeof task!=='string'||!task||typeof cwd!=='string'||!cwd||typeof config!=='string'||!config||
      !route||(!manual&&(route.provider!=='dco-scripted'||route.model!=='synthetic'))||
      typeof readCwd!=='function'||typeof readConfig!=='function'||typeof now!=='function'||
      !Number.isFinite(releaseExpires)||!Number.isFinite(executionExpires)||(!manual&&classification!=='synthetic')||
      !Number.isSafeInteger(pendingTtlMs)||pendingTtlMs<1||pendingTtlMs>(manual?300000:30000)||!expectedBinding||
      expectedBinding.taskId!==task||expectedBinding.classification!==classification||!Array.isArray(allowedTargets)||
      !allowedTargets.includes('session-history')||!allowedTargets.includes('result-observer')||
      allowedTargets.some(t=>!['session-history','result-observer','coordinator','compaction','test-observer'].includes(t))||
      new Set(allowedTargets).size!==allowedTargets.length)throw Error('invalid synthetic host authority');
    if(manual&&(classification!=='public-safe'||expectedBinding.provider!=='official-claude-code'||expectedBinding.taskId!==approved.taskId||
      expectedBinding.resourceId!==approved.resourceDigest||expectedBinding.grantId!==approved.grantId||sha256(session.id)!==approved.sessionDigest||
      sha256(config)!==approved.dshConfigDigest||route.provider!==approved.coordinatorProvider||route.model!==approved.coordinatorModel||
      releaseExpires>approved.expiresAt||executionExpires>approved.expiresAt||allowedTargets.includes('test-observer')))throw Error('invalid manual host authority');
    if(manual)this.#manualCheck=()=>revalidateOfficialBackend(trustedBackend);
    this.#agent=agent;this.#session=session;this.#task=task;this.#route=Object.freeze({...route});
    this.#cwd=cwd;this.#config=config;this.#readCwd=readCwd;this.#readConfig=readConfig;this.#now=now;
    this.#releaseExpires=releaseExpires;this.#executionExpires=executionExpires;this.#pendingTtlMs=pendingTtlMs;
    const {generation:initialGeneration,...staticBinding}=expectedBinding;
    if(!Number.isSafeInteger(initialGeneration)||initialGeneration<0)throw Error('invalid core generation');
    this.#expectedBinding=JSON.stringify(staticBinding);
    this.#allowedTargets=Object.freeze([...allowedTargets].sort());
    this.#scopeDigest=sha256(JSON.stringify({task,route:this.#route,cwd,config,allowedTargets:this.#allowedTargets,binding:this.#expectedBinding}));
    this.#executionDirectoryVersion=this.#directoryVersion();
  }
  #directoryVersion() {
    if(typeof this.#session.snapshotEvents!=='function')throw Error('session history unavailable');
    return this.#session.snapshotEvents().filter(e=>e.type==='working-directory/change').map(e=>e.seq).join(',');
  }
  #context(agent,session) {
    if(this.#disposed||agent!==this.#agent||session!==this.#session||agent.session!==session)throw Error('host identity denied');
    if(this.#manualCheck)this.#manualCheck();
    const cwd=this.#readCwd(session),config=this.#readConfig(),now=this.#now();
    if(cwd!==this.#cwd||config!==this.#config||!Number.isFinite(now))throw Error('host context changed');
    return now;
  }
  // Only the trusted launcher owns this object and the invocation token.
  admit({agent,session,token,task,signal}) {
    if(typeof token!=='symbol'||task!==this.#task||!signal||signal.aborted)throw Error('invalid release intent');
    if(this.#busy||this.#pending||this.#receipts.length>=32||this.#usedTokens.size>=32||this.#usedTokens.has(token))throw Error('release slot unavailable');
    this.#busy=true;
    try {
    const epoch=this.#generation,now=this.#context(agent,session);
    if(this.#releaseRevoked||now>=this.#releaseExpires||epoch!==this.#generation)throw Error('release grant unavailable');
    const version=this.#directoryVersion();
    if(this.#disposed||this.#releaseRevoked||signal.aborted||epoch!==this.#generation)throw Error('release grant unavailable');
    const entry={token,agent,session,signal,epoch,version};this.#usedTokens.add(token);this.#pending=entry;
    this.#timer=setTimeout(()=>{if(this.#pending===entry)this.cancelPending();},this.#pendingTtlMs);this.#timer.unref?.();
    return true;
    } finally {this.#busy=false;}
  }
  stage({token,logicalId,attemptId,json,binding,validate}) {
    if(this.#busy)throw Error('reentrant stage denied');
    const entry=this.#pending;
    if(!entry||entry.token!==token)throw Error('invalid candidate stage');
    this.#busy=true;
    try {
      if(entry.json!==undefined||!entry.dispatched||typeof logicalId!=='string'||!logicalId||
        typeof attemptId!=='string'||!attemptId||typeof json!=='string'||typeof validate!=='function')throw Error('invalid candidate stage');
      const now=this.#context(entry.agent,entry.session),version=this.#directoryVersion();
      if(entry.signal.aborted||this.#releaseRevoked||now>=this.#releaseExpires||
        version!==entry.version||entry.epoch!==this.#generation)throw Error('release invalidated');
      const bytes=Buffer.byteLength(json,'utf8');if(bytes>8192)throw Error('candidate too large');
      const parsed=JSON.parse(json);
      if(parsed.logicalId!==logicalId||parsed.attemptId!==attemptId||!['completed','partial'].includes(parsed.status))throw Error('candidate identity mismatch');
      if(!binding||!Number.isSafeInteger(binding.generation)||binding.generation<0)throw Error('candidate host binding mismatch');
      const {generation,...staticBinding}=binding;
      if(JSON.stringify(staticBinding)!==this.#expectedBinding)throw Error('candidate host binding mismatch');
      Object.assign(entry,{logicalId,attemptId,json,digest:sha256(json),bytes,validate,binding:JSON.stringify(binding)});
      return Object.freeze({ready:true});
    } catch(error) {this.cancelPending();throw error;} finally {this.#busy=false;}
  }
  publish({agent,session,token}) {
    if(this.#busy)throw Error('reentrant publication denied');
    const entry=this.#pending;
    if(!entry||entry.token!==token||entry.agent!==agent||entry.session!==session)throw Error('release token unavailable');
    this.#busy=true;
    try {
    // Consume before any callbacks: denial, reentrancy and errors cannot retry.
    this.cancelPending();
    if(entry.json===undefined)throw Error('release token unavailable');
    const now=this.#context(agent,session);
    if(entry.signal.aborted||this.#releaseRevoked||now>=this.#releaseExpires||
      this.#generation!==entry.epoch||this.#directoryVersion()!==entry.version)throw Error('release invalidated');
    if(sha256(entry.json)!==entry.digest||Buffer.byteLength(entry.json,'utf8')!==entry.bytes)throw Error('candidate digest mismatch');
    if(JSON.stringify(entry.validate())!==entry.binding)throw Error('candidate validation failed');
    const after=this.#context(agent,session),version=this.#directoryVersion();
    if(entry.signal.aborted||this.#releaseRevoked||after>=this.#releaseExpires||
      version!==entry.version||this.#generation!==entry.epoch)throw Error('release invalidated');
    // Trusted synchronous context readers ran after the first core check.
    // Revalidate the core last, before the primitive receipt/return operations.
    if(JSON.stringify(entry.validate())!==entry.binding)throw Error('candidate validation failed');
    if(entry.signal.aborted||this.#releaseRevoked||this.#generation!==entry.epoch)throw Error('release invalidated');
    const receipt=Object.freeze({task:this.#task,sessionId:session.id,logicalId:entry.logicalId,attemptId:entry.attemptId,
      sha256:entry.digest,bytes:entry.bytes,generation:entry.epoch,coreGeneration:JSON.parse(entry.binding).generation,grantId:JSON.parse(entry.binding).grantId,scopeDigest:this.#scopeDigest});
    this.#receipts.push(receipt);
    return Object.freeze({json:entry.json,receipt});
    } finally {this.#busy=false;}
  }
  cancelPending() {this.#pending=null;if(this.#timer)clearTimeout(this.#timer);this.#timer=null;}
  cancelToken(token) {if(this.#pending?.token===token)this.cancelPending();}
  claimDispatch({agent,session,token,signal}) {
    const entry=this.#pending;
    if(!entry||entry.token!==token||entry.agent!==agent||entry.session!==session||entry.signal!==signal)throw Error('managed admission unavailable');
    if(this.#busy||entry.dispatched||entry.json!==undefined)throw Error('managed admission unavailable');
    this.#busy=true;
    try {
      const now=this.#context(agent,session),version=this.#directoryVersion();
      if(signal.aborted||this.#releaseRevoked||now>=this.#releaseExpires||version!==entry.version||entry.epoch!==this.#generation)throw Error('managed admission unavailable');
      entry.dispatched=true;return true;
    } finally {this.#busy=false;}
  }
  revokeRelease() {this.#releaseRevoked=true;this.#generation++;this.cancelPending();}
  revokeExecution() {this.#executionRevoked=true;}
  checkExecution({agent,session,provider,model,purpose,signal}) {
    const epoch=this.#generation,now=this.#context(agent,session),version=this.#directoryVersion();
    if(!signal||signal.aborted||this.#executionRevoked||now>=this.#executionExpires||
       provider!==this.#route.provider||model!==this.#route.model||!this.#allowedTargets.includes(purpose)||
       !['coordinator','compaction'].includes(purpose)||version!==this.#executionDirectoryVersion||epoch!==this.#generation)throw Error('execution grant unavailable');
    return true;
  }
  taskId() {return this.#task;}
  receipts() {return this.#receipts.map(x=>({...x}));}
  pending() {return this.#pending!==null;}
  dispose() {this.cancelPending();this.#usedTokens.clear();this.#executionRevoked=true;this.#releaseRevoked=true;this.#generation++;this.#disposed=true;}
}
