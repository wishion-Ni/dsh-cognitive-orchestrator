import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,realpathSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {realLedgerPolicy} from './claude-cli.ts';
import {validateContinuationDecision} from './continuation.ts';
import {syntheticOrdinaryPolicy} from './synthetic-session.ts';
import {legacyBootstrapFixturePolicy,realBootstrapLedgerPolicy,validateBootstrapDecision,validateLegacyBootstrapSource} from './legacy-bootstrap.ts';

// The constructor and authority callback belong to the trusted host, never to
// a model-facing tool. This ledger records decisions; it cannot create external
// organization permission or prove filesystem isolation.
const hash=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex');
const digest=(v:unknown)=>hash(JSON.stringify(v));
const digestPattern=/^[a-f0-9]{64}$/;
const attemptPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const copy=<T>(v:T):T=>structuredClone(v);
const phases=new Set(['intent','authorized','unknown','closed']);
type Binding={taskId:string;inputDigest:string;artifactDigest:string|null;resource:string;authorityGeneration:number;
  executableDigest:string;model:string;argvDigest:string;configurationDigest:string;limitsDigest:string;
  disclosureDigest:string;recipient:string;baseline:string;worktree:string;reviewOf:string|null};
type Attempt={id:string;binding:Binding;bindingDigest:string;allocation:number;phase:string;launchConsumed:boolean;
  localClosure:string;remote:string;effects:string;usage:string;billing:string;outcome:string;resultDigest:string|null;processObservation:any;continuation?:any};
type State={version:number;rootBinding:string;capacity:number;attempts:Attempt[];events:any[];suspensions:any[];releases:any[];acceptances:any[];migration?:any;ordinary?:any;bootstrap?:any};
const keys=['taskId','inputDigest','artifactDigest','resource','authorityGeneration','executableDigest','model','argvDigest','configurationDigest','limitsDigest','disclosureDigest','recipient','baseline','worktree','reviewOf'];
const applies=(x:any,b:Binding)=>x.scope==='ledger'||x.scope==='resource'&&x.target===b.resource||x.scope==='worktree'&&x.target===b.worktree||x.scope==='request'&&x.target===b.taskId;
function validBinding(b:any):b is Binding {
  return !!b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).sort().join(',')===[...keys].sort().join(',')&&
    ['taskId','resource','model','recipient','baseline','worktree'].every(k=>typeof b[k]==='string'&&b[k].length>0&&b[k].length<=256)&&
    ['inputDigest','executableDigest','argvDigest','configurationDigest','limitsDigest','disclosureDigest'].every(k=>typeof b[k]==='string'&&digestPattern.test(b[k]))&&
    (b.artifactDigest===null||digestPattern.test(b.artifactDigest))&&(b.reviewOf===null||typeof b.reviewOf==='string'&&b.reviewOf.length>0&&b.reviewOf.length<=256)&&
    Number.isSafeInteger(b.authorityGeneration)&&b.authorityGeneration>=0;
}
function validContinuationState(s:State){
  if(s.capacity!==2||s.attempts.length!==2||s.events.length<5)return false;
  const [prior,next]=s.attempts,policy=s.events[3],link=next?.continuation;
  if(!prior||!next||!policy||policy.type!=='continuation_policy'||!link||
    Object.keys(link).sort().join(',')!=='decisionDigest,priorAttemptDigest,priorAttemptId'||
    !digestPattern.test(link.decisionDigest)||link.priorAttemptId!==prior.id||link.priorAttemptDigest!==digest(prior)||
    policy.priorAttemptId!==prior.id||policy.newAttemptId!==next.id||policy.priorAttemptDigest!==link.priorAttemptDigest||
    policy.decisionDigest!==link.decisionDigest||!digestPattern.test(policy.expectedStateDigest??'')||
    !['policyEvidenceDigest','overlapAuthorityEvidenceDigest','allocationAuthorityEvidenceDigest','localStopEvidenceDigest','integrityEvidenceDigest'].every(k=>digestPattern.test(policy[k]??''))||
    s.events[4]?.type!=='intent'||s.events[4]?.attempt!==next.id||prior.allocation!==1||next.allocation!==1||
    next.binding.taskId!=='p0-'+next.id||next.binding.authorityGeneration<=prior.binding.authorityGeneration||
    !['resource','worktree','inputDigest','executableDigest','model','argvDigest','limitsDigest','recipient','baseline'].every(k=>(prior.binding as any)[k]===(next.binding as any)[k])||
    prior.phase!=='closed'||prior.launchConsumed!==true||prior.localClosure!=='observed'||prior.outcome!=='unknown'||prior.resultDigest!==null||
    !['remote','effects','usage','billing'].every(k=>(prior as any)[k]==='unknown'))return false;
  const old={...s,capacity:1,attempts:[prior],events:s.events.slice(0,3),suspensions:[],releases:[],acceptances:[]};
  return digest(old)===policy.expectedStateDigest;
}
function validSyntheticHistory(s:State){
  // Migration supports only the one reviewed legacy shape. Empty state is
  // retained solely for the disposable transaction-interruption fixtures.
  if(Object.keys(s).sort().join(',')!=='acceptances,attempts,capacity,events,releases,rootBinding,suspensions,version'||
    s.suspensions.length||s.releases.length||s.acceptances.length)return false;
  if(s.attempts.length===0)return s.events.length===0;
  if(s.attempts.length!==1||s.events.length!==3)return false;
  const a=s.attempts[0],o=a.processObservation;
  if(Object.keys(a).sort().join(',')!=='allocation,billing,binding,bindingDigest,effects,id,launchConsumed,localClosure,outcome,phase,processObservation,remote,resultDigest,usage'||
    !attemptPattern.test(a.id)||a.allocation>s.capacity||a.phase!=='closed'||a.launchConsumed!==true||
    a.localClosure!=='observed'||a.outcome!=='unknown'||a.resultDigest!==null||a.continuation!==undefined||
    !['remote','effects','usage','billing'].every(k=>(a as any)[k]==='unknown')||
    !s.events.every((e,i)=>e&&Object.keys(e).sort().join(',')==='attempt,type'&&e.attempt===a.id&&
      e.type===['intent','launch_authorized','observation'][i])||
    !o||!['closeObserved,exitCode,exitObserved,reason,signal,spawnObserved','cancellation,closeObserved,exitCode,exitObserved,reason,signal,spawnObserved'].includes(Object.keys(o).sort().join(','))||
    o.spawnObserved!==true||o.exitObserved!==true||o.closeObserved!==true)return false;
  if(o.cancellation!==undefined){
    const c=o.cancellation;
    if(o.reason!=='cancelled'||!c||Object.keys(c).sort().join(',')!=='elapsedMs,event,item,origin,source'||
      !['approval_expired','host_signal','configuration_invalidated','watcher_error','ambiguous_fs_event','stdin_failure','unknown'].includes(c.source)||
      !Number.isSafeInteger(c.elapsedMs)||c.elapsedMs<0||c.elapsedMs>600000||!['approval','configuration','entry','unknown'].includes(c.item)||
      !['change','rename','missing','other','unknown'].includes(c.event)||!['host','process'].includes(c.origin))return false;
  }
  const exit=Number.isSafeInteger(o.exitCode)&&o.exitCode>=0&&o.signal===null;
  const signal=o.exitCode===null&&typeof o.signal==='string'&&/^SIG[A-Z0-9]+$/.test(o.signal);
  return (o.reason==='closed'&&exit)||(o.reason==='cancelled'&&signal);
}
function validSyntheticMigration(s:State){
  try{
    const m=s.migration,old=m?.source;
    return s.version===2&&!!m&&Object.keys(m).sort().join(',')==='distinctness,references,source,sourceDigest'&&
      !!old&&old.version===1&&old.rootBinding===s.rootBinding&&old.capacity===s.capacity&&m.sourceDigest===digest(old)&&
      Array.isArray(m.references)&&m.references.length>0&&new Set(m.references.map((x:any)=>x.id)).size===m.references.length&&
      m.references.every((x:any)=>x&&Object.keys(x).sort().join(',')==='digest,id,record'&&/^synthetic:[a-z0-9-]{1,80}$/.test(x.id)&&
        typeof x.record==='string'&&x.record.length>0&&x.record.length<=4096&&x.digest===hash(x.record))&&
      !!m.distinctness&&typeof m.distinctness==='object'&&!Array.isArray(m.distinctness)&&
      Object.keys(m.distinctness).length===old.attempts.length&&old.attempts.every((a:any)=>digestPattern.test(m.distinctness[a.id]??'')&&s.ordinary.distinctness[a.id]===m.distinctness[a.id])&&
      Array.isArray(old.attempts)&&Array.isArray(old.events)&&Array.isArray(old.suspensions)&&Array.isArray(old.releases)&&Array.isArray(old.acceptances)&&
      validSyntheticHistory(old)&&s.attempts.reduce((n,a)=>n+a.allocation,0)<=s.capacity&&
      digest(s.attempts.slice(0,old.attempts.length))===digest(old.attempts)&&digest(s.events.slice(0,old.events.length))===digest(old.events)&&
      digest(s.suspensions.slice(0,old.suspensions.length))===digest(old.suspensions)&&digest(s.releases.slice(0,old.releases.length))===digest(old.releases)&&
      digest(s.acceptances.slice(0,old.acceptances.length))===digest(old.acceptances)&&
      s.events[old.events.length]?.type==='synthetic_migration'&&s.events[old.events.length]?.sourceDigest===m.sourceDigest;
  }catch{return false;}
}
function validBootstrapObservation(n:Attempt){
  const o=n.processObservation;
  if(!o||!['closeObserved,exitCode,exitObserved,reason,signal,spawnObserved','cancellation,closeObserved,exitCode,exitObserved,reason,signal,spawnObserved'].includes(Object.keys(o).sort().join(','))||
    !['spawnObserved','exitObserved','closeObserved'].every(k=>o[k]===null||typeof o[k]==='boolean')||
    !(o.exitCode===null||o.exitCode==='unknown'||Number.isSafeInteger(o.exitCode))||
    !(o.signal===null||o.signal==='unknown'||typeof o.signal==='string'&&/^SIG[A-Z0-9]+$/.test(o.signal))||
    !['closed','timeout','cancelled','stdout_limit','stderr_limit','stream_error','unknown'].includes(o.reason)||
    (o.spawnObserved===false&&o.exitObserved===true)||
    (o.exitObserved===false&&(Number.isSafeInteger(o.exitCode)||typeof o.signal==='string'&&o.signal!=='unknown'))||
    (o.exitObserved===true&&o.exitCode===null&&o.signal===null)||
    (Number.isSafeInteger(o.exitCode)&&typeof o.signal==='string'&&o.signal!=='unknown')||
    (n.localClosure==='observed'?o.closeObserved!==true:o.closeObserved===true))return false;
  if(o.cancellation!==undefined){const c=o.cancellation;
    if(o.reason!=='cancelled'||!c||Object.keys(c).sort().join(',')!=='elapsedMs,event,item,origin,source'||
      !['approval_expired','host_signal','configuration_invalidated','watcher_error','ambiguous_fs_event','stdin_failure','unknown'].includes(c.source)||
      !Number.isSafeInteger(c.elapsedMs)||c.elapsedMs<0||c.elapsedMs>600000||!['approval','configuration','entry','unknown'].includes(c.item)||
      !['change','rename','missing','other','unknown'].includes(c.event)||!['host','process'].includes(c.origin))return false;
  }
  return true;
}
function validBootstrapFixtureState(s:State){
  try{
    const m=s.bootstrap,source=m?.source,d=m?.decision,n=s.attempts[1];
    if(s.version!==3||Object.keys(s).sort().join(',')!=='acceptances,attempts,bootstrap,capacity,events,releases,rootBinding,suspensions,version'||
      s.capacity!==2||!m||Object.keys(m).sort().join(',')!=='decision,manifest,references,source,sourceDigest'||
      !source||m.sourceDigest!==digest(source)||d.sourceDigest!==m.sourceDigest||s.rootBinding!==source.rootBinding||
      s.attempts.length!==2||digest(s.attempts[0])!==digest(source.attempts[0])||digest(s.events.slice(0,3))!==digest(source.events)||
      s.releases.length||s.acceptances.length||s.suspensions.length||!n||n.id!==d.newAttempt||n.allocation!==1||
      Object.keys(n).sort().join(',')!=='allocation,billing,binding,bindingDigest,effects,id,launchConsumed,localClosure,outcome,phase,processObservation,remote,resultDigest,usage'||
      n.bindingDigest!==digest(n.binding)||n.resultDigest!==null||n.outcome!=='unknown'||!['remote','effects','usage','billing'].every(k=>(n as any)[k]==='unknown')||
      !['intent','authorized','closed','unknown'].includes(n.phase)||n.launchConsumed!==(n.phase!=='intent'))return false;
    validateBootstrapDecision(d,source,n.binding,m.manifest,m.references,d.observedAt);
    const base=[{type:'bootstrap_migration',sourceDigest:m.sourceDigest,decisionDigest:digest(d)}, {attempt:n.id,type:'intent'}];
    if(n.phase!=='intent')base.push({attempt:n.id,type:'launch_authorized'} as any);
    if(n.phase==='closed'||n.phase==='unknown')base.push({attempt:n.id,type:'observation'} as any);
    if(digest(s.events.slice(3))!==digest(base))return false;
    return n.phase==='intent'||n.phase==='authorized'?n.localClosure==='unknown'&&n.processObservation===null:
      validBootstrapObservation(n)&&(n.phase==='closed'?n.localClosure==='observed':n.localClosure==='unknown');
  }catch{return false;}
}
// Pure, sanitized projection for a separately locked read-only inspector. It
// never creates a capability or requires a still-valid execution approval.
export function inspectBootstrapSnapshot(s:any,rootDigest:string){
  if(!digestPattern.test(rootDigest)||!s||!Array.isArray(s.attempts)||!Array.isArray(s.events))throw Error('inspection denied');
  if(s.version===3){
    if(!validBootstrapFixtureState(s)||s.bootstrap.decision.rootDigest!==rootDigest)throw Error('inspection denied');
    const next=s.attempts[1];return Object.freeze({version:3,capacity:s.capacity,attempts:2,retainedAllocation:2,
      phase:next.phase,unresolved:next.phase!=='closed'||next.outcome==='unknown',dispatchEligible:false});
  }
  if(s.version===1){
    const a=s.attempts[0];if(!a)throw Error('inspection denied');
    const root=a.binding?.worktree,resource=a.binding?.resource;if(root!==rootDigest)throw Error('inspection denied');
    // Validation uses the retained binding, not a new authority record.
    validateLegacyBootstrapSource(s,root,resource);
    return Object.freeze({version:1,capacity:1,attempts:1,retainedAllocation:1,phase:a.phase,unresolved:true,dispatchEligible:false});
  }
  throw Error('inspection denied');
}
export class ConsultLedger {
  #lock;#db;#rootBinding;#capacity;#check;#real;#ordinary=false;#bootstrap=false;#bootstrapFixture=false;#bootstrapReady=false;#bootstrapApprovalPrepared=false;#bootstrapPolicy:any;#distinctness;#closed=false;#failed=false;#handles=new WeakSet<object>();
  constructor(root:string,mode:'create'|'resume',options:{rootBinding:string;capacity:number;authorize?:(binding:Binding,action:string,evidence?:unknown)=>boolean;realCapability?:object;ordinaryCapability?:object;bootstrapFixtureCapability?:object;bootstrapRealCapability?:object}){
    if(!['create','resume'].includes(mode)||!options||!digestPattern.test(options.rootBinding)||!Number.isSafeInteger(options.capacity)||options.capacity<1)throw Error('invalid host ledger policy');
    this.#real=options.realCapability!==undefined;
    if(options.bootstrapFixtureCapability!==undefined||options.bootstrapRealCapability!==undefined){
      if(this.#real||options.ordinaryCapability!==undefined||options.authorize!==undefined||mode!=='resume'||
        options.bootstrapFixtureCapability!==undefined&&options.bootstrapRealCapability!==undefined)throw Error('ledger capability conflict');
      const policy=options.bootstrapRealCapability!==undefined?realBootstrapLedgerPolicy(options.bootstrapRealCapability,root):legacyBootstrapFixturePolicy(options.bootstrapFixtureCapability!,root);
      if(policy.rootBinding!==options.rootBinding||policy.capacity!==options.capacity)throw Error('bootstrap capability denied');
      this.#bootstrap=true;this.#bootstrapFixture=options.bootstrapFixtureCapability!==undefined;this.#bootstrapPolicy=policy;this.#check=policy.authorize;
    }else if(this.#real){
      if(options.ordinaryCapability!==undefined)throw Error('ledger capability conflict');
      const policy=realLedgerPolicy(options.realCapability!,root);
      if(policy.rootBinding!==options.rootBinding||policy.capacity!==options.capacity||policy.lifecycle!==mode)throw Error('real ledger policy denied');
      this.#check=policy.authorize;
    }else if(options.ordinaryCapability!==undefined){
      const policy=syntheticOrdinaryPolicy(options.ordinaryCapability,root);
      if(policy.rootBinding!==options.rootBinding||policy.capacity!==options.capacity||policy.lifecycle!==mode||options.authorize!==undefined)throw Error('ordinary ledger policy denied');
      this.#ordinary=true;this.#check=policy.authorize;this.#distinctness=policy.distinctness;
    }else{
      if(typeof options.authorize!=='function')throw Error('invalid host ledger policy');this.#check=options.authorize;
    }
    const path=resolve(root);if(mode==='create')mkdirSync(path,{recursive:true});
    if(!existsSync(path)||lstatSync(path).isSymbolicLink()||realpathSync(path)!==path)throw Error('trusted root unavailable');
    this.#rootBinding=options.rootBinding;this.#capacity=options.capacity;
    const marker=join(path,'consult.initialized'),database=join(path,'consult.sqlite');
    for(const p of [marker,database,join(path,'writer.sqlite')])if(existsSync(p)&&lstatSync(p).isSymbolicLink())throw Error('aliased ledger');
    this.#lock=new DatabaseSync(join(path,'writer.sqlite'),{timeout:0});
    try{
      this.#lock.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE');
      const marked=existsSync(marker),present=existsSync(database);
      if(marked!==present||mode==='create'&&(marked||present)||mode==='resume'&&(!marked||!present))throw Error('ledger lifecycle mismatch');
      if(mode==='create')writeFileSync(marker,'DCO-CONSULT-1\n',{flag:'wx'});
      else if(readFileSync(marker,'utf8')!=='DCO-CONSULT-1\n')throw Error('ledger marker invalid');
      this.#db=new DatabaseSync(database,{timeout:0});this.#db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL');
      if(mode==='create'){
        this.#db.exec('CREATE TABLE state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, checksum TEXT NOT NULL) STRICT');
        this.#write({version:this.#ordinary?2:1,rootBinding:this.#rootBinding,capacity:this.#capacity,attempts:[],events:[],suspensions:[],releases:[],acceptances:[],
          ...(this.#ordinary?{migration:null,ordinary:{authority:null,invalidations:[],distinctness:{},fence:null}}:{})});
      }
      if(this.#db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('ledger integrity');
      const state=this.#read();
      if(this.#ordinary&&state.version!==2)throw Error('ordinary version required');
      if(state.version===1&&!this.#bootstrap||this.#ordinary)this.#tx(s=>{for(const a of s.attempts)if(a.phase==='authorized'){a.phase='unknown';s.events.push({attempt:a.id,type:'restart_unknown'});}});
    }catch(e){try{this.#db?.close();}catch{}try{this.#lock.exec('ROLLBACK');}catch{}try{this.#lock.close();}catch{}throw e;}
  }
  #read():State{
    if(this.#closed)throw Error('ledger closed');const row=this.#db.prepare('SELECT payload,checksum FROM state WHERE id=1').get();
    if(!row||hash(row.payload)!==row.checksum)throw Error('ledger checksum');
    const s=JSON.parse(row.payload);
    if((s.version!==1&&s.version!==2&&!(s.version===3&&this.#bootstrap))||s.rootBinding!==this.#rootBinding||!Array.isArray(s.attempts)||!Array.isArray(s.events)||!Array.isArray(s.suspensions)||!Array.isArray(s.releases)||!Array.isArray(s.acceptances)||
      (s.capacity!==this.#capacity&&!(this.#capacity===1&&validContinuationState(s))&&!(this.#bootstrap&&s.version===1&&s.capacity===1)))throw Error('ledger binding');
    if(s.version!==3&&s.bootstrap!==undefined)throw Error('unexpected bootstrap state');
    if(s.version===3&&!validBootstrapFixtureState(s))throw Error('bootstrap migration integrity');
    if(s.version===2){
      // Earlier synthetic V2 records have no session fence. Their prior
      // shutdown cannot be proven clean, so retain them as uncertain.
      if(s.ordinary&&Object.keys(s.ordinary).sort().join(',')==='authority,distinctness,invalidations'){
        const old=s.ordinary.authority;
        s.ordinary.fence=old?{id:hash('legacy-v2:'+digest(old)),openedAt:null,grantDigest:old.grantDigest,pending:null}:null;
      }
      if(s.ordinary?.fence&&Object.keys(s.ordinary.fence).sort().join(',')==='grantDigest,id,openedAt')s.ordinary.fence.pending=null;
      if(this.#real||this.#rootBinding!==hash('synthetic-session-root')||!s.ordinary||
        Object.keys(s.ordinary).sort().join(',')!=='authority,distinctness,fence,invalidations'||!Array.isArray(s.ordinary.invalidations)||
        !s.ordinary.distinctness||typeof s.ordinary.distinctness!=='object'||Array.isArray(s.ordinary.distinctness)||
        (s.migration!==null&&!validSyntheticMigration(s)))throw Error('synthetic migration integrity');
      const authority=s.ordinary.authority;
      const fence=s.ordinary.fence;
      if(fence!==null&&(!fence||Object.keys(fence).sort().join(',')!=='grantDigest,id,openedAt,pending'||
        !(attemptPattern.test(fence.id??'')||digestPattern.test(fence.id??''))||!digestPattern.test(fence.grantDigest??'')||
        !authority||fence.grantDigest!==authority.grantDigest||
        (fence.openedAt!==null&&(!Number.isSafeInteger(fence.openedAt)||fence.openedAt<0))||
        (fence.pending!==null&&(!fence.pending||Object.keys(fence.pending).sort().join(',')!=='at,evidenceDigest,evidenceKind,id,kind'||
          !attemptPattern.test(fence.pending.id??'')||!Number.isSafeInteger(fence.pending.at)||fence.pending.at<0||
          (fence.openedAt!==null&&fence.pending.at<fence.openedAt)||
          !['revocation','evidence'].includes(fence.pending.kind)||
          (fence.pending.kind==='revocation'&&(fence.pending.evidenceKind!==null||fence.pending.evidenceDigest!==null))||
          (fence.pending.kind==='evidence'&&(typeof fence.pending.evidenceKind!=='string'||!digestPattern.test(fence.pending.evidenceDigest??'')))||
          !s.events.some((e:any)=>e.type==='synthetic_invalidation_intent'&&e.eventId===fence.pending.id&&e.at===fence.pending.at&&e.fenceId===fence.id&&
            e.kind===fence.pending.kind&&e.evidenceKind===fence.pending.evidenceKind&&e.evidenceDigest===fence.pending.evidenceDigest)))))throw Error('synthetic recovery fence integrity');
      // R15-R1 invalidations did not record the event time. Preserve that
      // uncertainty rather than interpreting the observation time as it.
      s.ordinary.invalidations=s.ordinary.invalidations.map((i:any)=>Object.keys(i).sort().join(',')==='digest,kind,observedAt'?
        {...i,eventId:hash('legacy-invalidation:'+digest(i)),invalidatedAt:null}:i);
      if((authority!==null&&(!authority||Object.keys(authority).sort().join(',')!=='evidence,generation,grantDigest,grantId,revoked'||
        typeof authority.grantId!=='string'||!authority.grantId||!Number.isSafeInteger(authority.generation)||authority.generation<1||
        !digestPattern.test(authority.grantDigest??'')||typeof authority.revoked!=='boolean'||!Array.isArray(authority.evidence)||
        authority.evidence.length!==5||new Set(authority.evidence.map((e:any)=>e.kind)).size!==5||
        authority.evidence.some((e:any)=>!e||Object.keys(e).sort().join(',')!=='digest,kind,observedAt'||typeof e.kind!=='string'||
          !digestPattern.test(e.digest??'')||!Number.isSafeInteger(e.observedAt))))||
        s.ordinary.invalidations.some((i:any)=>!i||Object.keys(i).sort().join(',')!=='digest,eventId,invalidatedAt,kind,observedAt'||
          typeof i.kind!=='string'||!digestPattern.test(i.digest??'')||!Number.isSafeInteger(i.observedAt)||
          !(attemptPattern.test(i.eventId??'')||digestPattern.test(i.eventId??''))||
          (i.invalidatedAt!==null&&(!Number.isSafeInteger(i.invalidatedAt)||i.invalidatedAt<i.observedAt||
            !s.events.some((e:any)=>e.type==='synthetic_evidence_invalidated'&&e.eventId===i.eventId&&e.at===i.invalidatedAt&&e.kind===i.kind&&e.evidenceDigest===i.digest)))))throw Error('synthetic authority integrity');
    }else if(s.migration!==undefined||s.ordinary!==undefined)throw Error('unexpected migration');
    const ids=new Set();for(const a of s.attempts){if(!a||!validBinding(a.binding)||(!this.#real&&!this.#bootstrap&&(a.binding.resource!=='inert-resource'||a.binding.model!=='inert-model'))||digest(a.binding)!==a.bindingDigest||!phases.has(a.phase)||!Number.isSafeInteger(a.allocation)||a.allocation<1||ids.has(a.id)||typeof a.launchConsumed!=='boolean')throw Error('invalid attempt');ids.add(a.id);}
    if(s.version===2&&(Object.keys(s.ordinary.distinctness).length!==s.attempts.length||s.attempts.some((a:any)=>!digestPattern.test(s.ordinary.distinctness[a.id]??''))||
      new Set(Object.values(s.ordinary.distinctness)).size!==s.attempts.length))throw Error('ordinary distinctness integrity');
    if(s.version===2){
      const oldReleases=s.migration?.source?.releases?.length??0,publications=s.releases.slice(oldReleases);
      const publicationIds=new Set();
      for(const p of publications){
        const a=s.attempts.find((item:any)=>item.id===p.attempt);
        if(!a||p.resultDigest!==a.resultDigest||!digestPattern.test(p.publicationDigest??'')||!attemptPattern.test(p.publicationId??'')||
          !Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>8192||!digestPattern.test(p.scopeDigest??'')||
          !['agent','session','envelope','grantId','logicalId'].every(k=>typeof p[k]==='string'&&p[k].length>0)||!digestPattern.test(p.grantDigest??'')||
          !Number.isSafeInteger(p.generation)||!Array.isArray(p.allowedTargets)||publicationIds.has(p.publicationId)||
          !s.events.some((e:any)=>e.type==='synthetic_authority'&&e.grantId===p.grantId&&e.generation===p.generation&&e.grantDigest===p.grantDigest)||
          !s.events.some((e:any)=>e.type==='synthetic_publication_authorized'&&e.attempt===p.attempt&&e.publicationId===p.publicationId&&e.publicationDigest===p.publicationDigest))throw Error('synthetic publication integrity');
        publicationIds.add(p.publicationId);
      }
    }
    return s;
  }
  #write(s:State){const value=JSON.stringify(s);this.#db.prepare('INSERT INTO state(id,payload,checksum) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,checksum=excluded.checksum').run(value,hash(value));}
  #tx<T>(fn:(state:State)=>T):T{
    if(this.#failed)throw Error('ledger failed');let s:State;
    try{this.#db.exec('BEGIN IMMEDIATE');s=this.#read();if(s.version===2&&!this.#ordinary)throw Error('ordinary capability required');}catch(e){this.#failed=true;try{this.#db.exec('ROLLBACK');}catch{}throw e;}
    let r:T;try{r=fn(s);if(this.#bootstrap&&s.version===3&&!validBootstrapFixtureState(s))throw Error('bootstrap migration integrity');}catch(e){try{this.#db.exec('ROLLBACK');}catch{this.#failed=true;}throw e;}
    try{this.#write(s);this.#db.exec('COMMIT');return r;}catch(e){this.#failed=true;try{this.#db.exec('ROLLBACK');}catch{}throw e;}
  }
  snapshot(){return copy(this.#read());}
  bindSyntheticAuthority(next:{grantId:string;generation:number;grantDigest:string;evidence:{kind:string;digest:string;observedAt:number}[]},decision?:any){
    if(!this.#ordinary||!next||typeof next.grantId!=='string'||!next.grantId||!Number.isSafeInteger(next.generation)||next.generation<1||
      !digestPattern.test(next.grantDigest)||!Array.isArray(next.evidence)||next.evidence.length!==5||
      new Set(next.evidence.map(e=>e.kind)).size!==5||next.evidence.some(e=>!e||typeof e.kind!=='string'||!digestPattern.test(e.digest)||!Number.isSafeInteger(e.observedAt)))throw Error('synthetic authority denied');
    return this.#tx(s=>{
      const o=s.ordinary,old=o.authority;
      const pending=o.fence;
      const revoked=old?.revoked?s.events.findLast((e:any)=>e.type==='synthetic_authority_revoked'&&e.grantDigest===old.grantDigest&&e.generation===old.generation):null;
      const revokedId=revoked?(revoked.eventId??hash('legacy-revocation:'+digest(revoked))):null;
      if(pending){
        if(!old||!decision||Object.keys(decision).sort().join(',')!=='evidenceDigest,fenceId,grantDigest,kind,priorGeneration,resolution,resolvedEvents'||
          decision.kind!=='synthetic-recovery'||decision.resolution!=='trusted-reauthorization'||decision.fenceId!==pending.id||
          decision.priorGeneration!==old.generation||next.generation<=old.generation||decision.grantDigest!==next.grantDigest||
          decision.evidenceDigest!==digest(next.evidence)||!Array.isArray(decision.resolvedEvents)||
          new Set(decision.resolvedEvents).size!==decision.resolvedEvents.length||
          decision.resolvedEvents.some((id:any)=>typeof id!=='string'||id!==pending.pending?.id&&id!==revokedId&&!o.invalidations.some((i:any)=>i.eventId===id))||next.evidence.some(e=>{
            const prior=old.evidence.find((p:any)=>p.kind===e.kind);
            return !prior||e.digest===prior.digest||(pending.openedAt!==null&&e.observedAt<pending.openedAt);
          })||(pending.pending&&!decision.resolvedEvents.includes(pending.pending.id)&&
            next.evidence.some(e=>e.observedAt<=pending.pending.at)))throw Error('uncertain synthetic session requires trusted recovery');
      }
      if(old){
        if(next.generation<old.generation)throw Error('stale synthetic authority');
        if(next.generation===old.generation){
          if(old.revoked||old.grantId!==next.grantId||old.grantDigest!==next.grantDigest||digest(old.evidence)!==digest(next.evidence)||
            o.invalidations.some((i:any)=>next.evidence.some(e=>e.kind===i.kind&&e.digest===i.digest)))throw Error('synthetic authority invalidated');
          const id=randomUUID();o.fence={id,openedAt:Date.now(),grantDigest:next.grantDigest,pending:null};return id;
        }
        if(!pending&&(!decision||Object.keys(decision).sort().join(',')!=='evidenceDigest,grantDigest,kind,priorGeneration'||
          decision.kind!=='synthetic-new-grant'||decision.priorGeneration!==old.generation||decision.grantDigest!==next.grantDigest||
          decision.evidenceDigest!==digest(next.evidence)))throw Error('new synthetic authority decision required');
      }
      if(old?.revoked){
        if(!revoked)throw Error('synthetic revocation history unavailable');
        const resolved=!!pending&&decision.resolvedEvents.includes(revokedId);
        if(!resolved&&(!Number.isSafeInteger(revoked.at)||next.evidence.some(e=>e.observedAt<=revoked.at)))throw Error('fresh synthetic observation required');
      }
      for(const i of o.invalidations){
        const e=next.evidence.find(x=>x.kind===i.kind);
        const resolved=!!pending&&decision.resolvedEvents.includes(i.eventId);
        if(!e||e.digest===i.digest||(!resolved&&(i.invalidatedAt===null||e.observedAt<=i.invalidatedAt)))throw Error('fresh synthetic observation required');
      }
      if(pending)s.events.push({type:'synthetic_recovery_authorized',fenceId:pending.id,priorGeneration:old.generation,
        grantDigest:next.grantDigest,evidenceDigest:digest(next.evidence),resolvedEvents:copy(decision.resolvedEvents)});
      o.authority={...copy(next),revoked:false};s.events.push({type:'synthetic_authority',grantId:next.grantId,generation:next.generation,grantDigest:next.grantDigest});
      const id=randomUUID();o.fence={id,openedAt:Date.now(),grantDigest:next.grantDigest,pending:null};return id;
    });
  }
  prepareSyntheticInvalidation(fenceId:string,grantDigest:string,event:{id:string;at:number},kind:'revocation'|'evidence',evidenceKind:string|null,evidenceDigest:string|null){
    if(!this.#ordinary||!attemptPattern.test(fenceId)||!event||!attemptPattern.test(event.id)||!Number.isSafeInteger(event.at)||event.at<0||event.at>Date.now()||
      !['revocation','evidence'].includes(kind)||(kind==='revocation'&&(evidenceKind!==null||evidenceDigest!==null))||
      (kind==='evidence'&&(typeof evidenceKind!=='string'||!digestPattern.test(evidenceDigest??''))))throw Error('invalid synthetic event');
    this.#tx(s=>{
      const fence=s.ordinary.fence,a=s.ordinary.authority;
      if(!fence||fence.id!==fenceId||fence.pending!==null||!a||a.grantDigest!==grantDigest||
        s.events.some((e:any)=>e.eventId===event.id)||
        (fence.openedAt!==null&&event.at<fence.openedAt)||
        (kind==='evidence'&&!a.evidence.some((e:any)=>e.kind===evidenceKind&&e.digest===evidenceDigest&&e.observedAt<=event.at)))throw Error('invalid synthetic event or invalidation intent');
      fence.pending={id:event.id,at:event.at,kind,evidenceKind,evidenceDigest};
      s.events.push({type:'synthetic_invalidation_intent',eventId:event.id,at:event.at,fenceId,kind,evidenceKind,evidenceDigest});
    });
  }
  endSyntheticSession(fenceId:string){
    if(!this.#ordinary||!attemptPattern.test(fenceId))throw Error('synthetic recovery fence denied');
    this.#tx(s=>{if(s.ordinary.fence?.id!==fenceId||s.ordinary.fence.pending!==null)throw Error('synthetic recovery fence mismatch');s.ordinary.fence=null;});
  }
  revokeSyntheticAuthority(grantDigest:string,event:{id:string;at:number}){
    if(!this.#ordinary)throw Error('ordinary capability required');
    if(!event||!attemptPattern.test(event.id)||!Number.isSafeInteger(event.at)||event.at<0||event.at>Date.now())throw Error('invalid synthetic event');
    this.#tx(s=>{const a=s.ordinary.authority,p=s.ordinary.fence?.pending;if(!a||a.grantDigest!==grantDigest||
      !p||p.kind!=='revocation'||p.id!==event.id||p.at!==event.at)throw Error('synthetic authority mismatch');
      a.revoked=true;s.events.push({type:'synthetic_authority_revoked',grantDigest,generation:a.generation,eventId:event.id,at:event.at});s.ordinary.fence.pending=null;});
  }
  invalidateSyntheticEvidence(grantDigest:string,kind:string,evidenceDigest:string,observedAt:number,event:{id:string;at:number}){
    if(!this.#ordinary)throw Error('ordinary capability required');
    if(!event||!attemptPattern.test(event.id)||!Number.isSafeInteger(event.at)||event.at<observedAt||event.at>Date.now())throw Error('invalid synthetic event');
    this.#tx(s=>{const a=s.ordinary.authority,e=a?.evidence.find((x:any)=>x.kind===kind),p=s.ordinary.fence?.pending;
      if(!a||a.grantDigest!==grantDigest||!e||e.digest!==evidenceDigest||e.observedAt!==observedAt||!p||
        p.kind!=='evidence'||p.id!==event.id||p.at!==event.at||p.evidenceKind!==kind||p.evidenceDigest!==evidenceDigest)throw Error('synthetic evidence mismatch');
      if(s.ordinary.invalidations.some((i:any)=>i.eventId===event.id))throw Error('synthetic invalidation replay');
      s.ordinary.invalidations.push({kind,digest:evidenceDigest,observedAt,eventId:event.id,invalidatedAt:event.at});
      s.events.push({type:'synthetic_evidence_invalidated',grantDigest,kind,evidenceDigest,observedAt,eventId:event.id,at:event.at});s.ordinary.fence.pending=null;});
  }
  // Deliberately restricted to the synthetic session root and synthetic
  // references. This is not a migration entry for an actual private ledger.
  migrateSynthetic(expectedSourceDigest:string,references:{id:string;record:string;digest:string}[],distinctness:Record<string,string>={}){
    if(this.#real||this.#rootBinding!==hash('synthetic-session-root')||!digestPattern.test(expectedSourceDigest)||
      !Array.isArray(references)||!references.length||new Set(references.map(x=>x.id)).size!==references.length||
      references.some(x=>!x||Object.keys(x).sort().join(',')!=='digest,id,record'||!/^synthetic:[a-z0-9-]{1,80}$/.test(x.id)||
        typeof x.record!=='string'||!x.record||x.record.length>4096||x.digest!==hash(x.record))||!distinctness||typeof distinctness!=='object'||Array.isArray(distinctness))throw Error('synthetic migration denied');
    this.#tx(s=>{
      if(s.version!==1||s.migration!==undefined||digest(s)!==expectedSourceDigest||s.attempts.some(a=>a.phase==='authorized')||!validSyntheticHistory(s))throw Error('synthetic migration denied');
      if(Object.keys(distinctness).length!==s.attempts.length||s.attempts.some(a=>!digestPattern.test(distinctness[a.id]??''))||
        new Set(Object.values(distinctness)).size!==s.attempts.length)throw Error('synthetic migration distinctness denied');
      const source=copy(s);s.version=2;s.migration={source,sourceDigest:expectedSourceDigest,references:copy(references),distinctness:copy(distinctness)};
      s.ordinary={authority:null,invalidations:[],distinctness:copy(distinctness),fence:null};
      s.events.push({type:'synthetic_migration',sourceDigest:expectedSourceDigest});
      // Check the entire migrated structure before committing under the
      // existing exclusive writer and SQLite transaction.
      if(!validSyntheticMigration(s))throw Error('synthetic migration integrity');
    });
  }
  // This path accepts only the opaque disposable-fixture capability; no
  // actual-root bootstrap capability is issued in this revision.
  #consumeBootstrapApproval(){
    const p=this.#bootstrapPolicy,d=p.decision,b=p.binding,id=digest({kind:'bootstrap-execution-approval',id:d.executionApprovalId});
    if(!digestPattern.test(id)||this.#check(copy(b),'migration',{attemptId:d.newAttempt})!==true)throw Error('bootstrap approval denied');
    const schema='CREATE TABLE bootstrap_approval_fence (id TEXT PRIMARY KEY CHECK(length(id)=64)) STRICT';
    try{
      this.#db.exec('BEGIN IMMEDIATE');
      const source=this.#read();
      if(source.version!==1||digest(source)!==p.sourceDigest||this.#check(copy(b),'migration',{attemptId:d.newAttempt})!==true)throw Error('bootstrap approval denied');
      const old=this.#db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='bootstrap_approval_fence'").get() as any;
      if(!old)this.#db.exec(schema);else if(old.sql!==schema)throw Error('bootstrap approval fence invalid');
      this.#db.prepare('INSERT INTO bootstrap_approval_fence(id) VALUES(?)').run(id);
      this.#db.exec('COMMIT');
    }catch(e){this.#failed=true;try{this.#db.exec('ROLLBACK');}catch{}throw e;}
  }
  prepareBootstrapApproval(){
    if(!this.#bootstrap||this.#bootstrapApprovalPrepared||this.#bootstrapReady||this.#read().version!==1)throw Error('bootstrap approval denied');
    this.#consumeBootstrapApproval();this.#bootstrapApprovalPrepared=true;
  }
  migrateBootstrap(){
    if(!this.#bootstrap)throw Error('bootstrap capability denied');
    const p=this.#bootstrapPolicy,d=p.decision,b=p.binding;
    if(this.#check(copy(b),'migration',{attemptId:d.newAttempt})!==true)throw Error('bootstrap migration denied');
    if(this.#read().version!==1)throw Error('bootstrap migration denied');
    // Consume the exact execution approval first. If migration later rolls
    // back, the old approval is still spent and cannot be replayed on reopen.
    if(!this.#bootstrapApprovalPrepared)this.prepareBootstrapApproval();
    const id=this.#tx(s=>{
      if(s.version!==1||digest(s)!==p.sourceDigest||this.#check(copy(b),'migration',{attemptId:d.newAttempt})!==true)throw Error('bootstrap migration denied');
      validateBootstrapDecision(d,s,b,p.manifest,p.references);
      const source=copy(s),a:Attempt={id:d.newAttempt,binding:copy(b),bindingDigest:digest(b),allocation:1,phase:'intent',launchConsumed:false,
        localClosure:'unknown',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown',outcome:'unknown',resultDigest:null,processObservation:null};
      s.version=3;s.capacity=2;s.bootstrap={source,sourceDigest:digest(source),references:copy(p.references),manifest:copy(p.manifest),decision:copy(d)};
      s.attempts.push(a);s.events.push({type:'bootstrap_migration',sourceDigest:digest(source),decisionDigest:digest(d)},{attempt:a.id,type:'intent'});
      return a.id;
    });
    this.#bootstrapReady=true;return id;
  }
  migrateBootstrapFixture(){if(!this.#bootstrapFixture)throw Error('bootstrap fixture denied');return this.migrateBootstrap();}
  bootstrapFixtureBound(binding:Binding,id:string){return this.#bootstrapFixture&&this.#bootstrapReady&&this.#check(copy(binding),'launch',{attemptId:id})===true;}
  bootstrapRealPrepared(binding:Binding,id:string,manifest:unknown){return this.#bootstrap&&!this.#bootstrapFixture&&!this.#bootstrapReady&&this.#bootstrapApprovalPrepared&&
    digest(manifest)===digest(this.#bootstrapPolicy.manifest)&&this.#check(copy(binding),'migration',{attemptId:id})===true;}
  bootstrapRealBound(binding:Binding,id:string,manifest:unknown){return this.#bootstrap&&!this.#bootstrapFixture&&this.#bootstrapReady&&
    digest(manifest)===digest(this.#bootstrapPolicy.manifest)&&this.#check(copy(binding),'launch',{attemptId:id})===true;}
  bootstrapFixtureExpiry(binding:Binding,id:string){if(!this.bootstrapFixtureBound(binding,id))throw Error('bootstrap fixture denied');return this.#bootstrapPolicy.decision.expiresAt;}
  begin(binding:Binding,allocation:number,attemptId?:string){
    if(this.#bootstrap)throw Error('bootstrap further intent denied');
    if(!validBinding(binding)||(!this.#real&&(binding.resource!=='inert-resource'||binding.model!=='inert-model'))||!Number.isSafeInteger(allocation)||allocation<1||
      (attemptId!==undefined&&(typeof attemptId!=='string'||!attemptPattern.test(attemptId))))throw Error('intent denied');
    const id=attemptId??randomUUID();
    if(this.#check(copy(binding),'intent',{attemptId:id,allocation})!==true)throw Error('intent denied');
    return this.#tx(s=>{
      if(!this.#real&&this.#rootBinding===hash('synthetic-session-root')&&this.#check(copy(binding),'intent',{attemptId:id,allocation})!==true)throw Error('intent denied');
      if(s.suspensions.some(x=>applies(x,binding)))throw Error('suspended');
      if(s.attempts.some(a=>a.binding.taskId===binding.taskId))throw Error('duplicate task');
      if(s.attempts.some(a=>a.phase==='intent'||a.phase==='authorized'||a.phase==='unknown'&&a.localClosure!=='observed'))throw Error('unresolved local process');
      if(s.attempts.some(a=>a.binding.resource===binding.resource&&['closed','unknown'].includes(a.phase)&&a.remote==='unknown')&&this.#check(copy(binding),'overlap')!==true)throw Error('overlap denied');
      if(s.attempts.some(a=>a.binding.resource===binding.resource&&a.binding.inputDigest===binding.inputDigest&&a.binding.baseline===binding.baseline)&&this.#check(copy(binding),'supersede')!==true)throw Error('supersede denied');
      if(s.attempts.reduce((n,a)=>n+a.allocation,0)+allocation>s.capacity)throw Error('capacity unavailable');
      if(binding.reviewOf!==null&&!s.attempts.some(a=>a.binding.taskId===binding.reviewOf&&a.resultDigest!==null&&a.resultDigest===binding.artifactDigest))throw Error('review binding unavailable');
      if(s.attempts.some(a=>a.id===id))throw Error('duplicate attempt');
      if(this.#ordinary){
        const distinct=this.#distinctness(copy(binding));
        if(!digestPattern.test(distinct??'')||Object.values(s.ordinary.distinctness).includes(distinct))throw Error('synthetic task not distinct');
        s.ordinary.distinctness[id]=distinct;
      }
      const a:Attempt={id,binding:copy(binding),bindingDigest:digest(binding),allocation,phase:'intent',launchConsumed:false,localClosure:'unknown',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown',outcome:'unknown',resultDigest:null,processObservation:null};
      s.attempts.push(a);s.events.push({attempt:a.id,type:'intent'});return a.id;
    });
  }
  beginContinuation(binding:Binding,decision:unknown){
    if(this.#bootstrap)throw Error('bootstrap continuation denied');
    const d=decision as any,now=Date.now();
    if(!validBinding(binding)||(!this.#real&&(binding.resource!=='inert-resource'||binding.model!=='inert-model'))||!d||typeof d!=='object')throw Error('continuation denied');
    const record={...d,attemptId:d.newAttemptId,riskDecision:'operator-verified-credits-disabled',ledgerLifecycle:'resume',executionApproval:'approved'};
    validateContinuationDecision(d,record,now,!this.#real);
    const authorization={attemptId:d.newAttemptId,allocation:1,decision:copy(d)};
    if(this.#capacity!==1||this.#check(copy(binding),'continuation',authorization)!==true||this.#check(copy(binding),'intent',{attemptId:d.newAttemptId,allocation:1})!==true)throw Error('continuation denied');
    return this.#tx(s=>{
      validateContinuationDecision(d,record,Date.now(),!this.#real);
      if(this.#check(copy(binding),'continuation',authorization)!==true||this.#check(copy(binding),'intent',{attemptId:d.newAttemptId,allocation:1})!==true)throw Error('continuation denied');
      if(s.capacity!==1||s.attempts.length!==1||s.events.length!==3||s.suspensions.length||s.releases.length||s.acceptances.length||
        digest(s)!==d.expectedStateDigest||s.rootBinding!==d.rootBinding)throw Error('continuation prior state denied');
      const prior=s.attempts[0],o=prior.processObservation;
      if(prior.id!==d.priorAttemptId||digest(prior)!==d.priorAttemptDigest||prior.allocation!==1||prior.phase!=='closed'||prior.launchConsumed!==true||
        prior.localClosure!=='observed'||prior.outcome!=='unknown'||prior.resultDigest!==null||!['remote','effects','usage','billing'].every(k=>(prior as any)[k]==='unknown')||
        !o||o.spawnObserved!==true||o.exitObserved!==true||o.closeObserved!==true||o.exitCode!==null||o.signal!=='SIGTERM'||o.reason!=='cancelled'||
        s.events.some((e,i)=>e.attempt!==prior.id||e.type!==['intent','launch_authorized','observation'][i]))throw Error('continuation prior attempt denied');
      if(binding.taskId!=='p0-'+d.newAttemptId||binding.reviewOf!==null||binding.artifactDigest!==null||
        binding.resource!==d.resourceDigest||binding.worktree!==d.privateRootDigest||binding.authorityGeneration!==d.authorityGeneration||
        binding.authorityGeneration<=prior.binding.authorityGeneration||prior.binding.resource!==binding.resource||prior.binding.worktree!==binding.worktree||
        !['inputDigest','executableDigest','model','argvDigest','limitsDigest','recipient','baseline'].every(k=>(prior.binding as any)[k]===(binding as any)[k])||
        !['inputDigest','executableDigest','model','argvDigest','limitsDigest','disclosureDigest'].every(k=>(binding as any)[k]===d[k]))throw Error('continuation binding denied');
      const link={priorAttemptId:prior.id,priorAttemptDigest:d.priorAttemptDigest,decisionDigest:digest(d)};
      const next:Attempt={id:d.newAttemptId,binding:copy(binding),bindingDigest:digest(binding),allocation:1,phase:'intent',launchConsumed:false,
        localClosure:'unknown',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown',outcome:'unknown',resultDigest:null,processObservation:null,continuation:link};
      s.capacity=2;s.attempts.push(next);
      s.events.push({type:'continuation_policy',priorAttemptId:prior.id,newAttemptId:next.id,priorAttemptDigest:d.priorAttemptDigest,decisionDigest:link.decisionDigest,
        expectedStateDigest:d.expectedStateDigest,policyEvidenceDigest:d.policyEvidenceDigest,overlapAuthorityEvidenceDigest:d.overlapAuthorityEvidenceDigest,
        allocationAuthorityEvidenceDigest:d.allocationAuthorityEvidenceDigest,
        localStopEvidenceDigest:d.localStopEvidenceDigest,integrityEvidenceDigest:d.integrityEvidenceDigest});
      s.events.push({attempt:next.id,type:'intent'});return next.id;
    });
  }
  authorizeLaunch(id:string,binding:Binding){
    if(this.#bootstrap&&!this.#bootstrapReady)throw Error('bootstrap recovery denied');
    if(!validBinding(binding)||this.#check(copy(binding),'launch',{attemptId:id})!==true)throw Error('launch denied');
    this.#tx(s=>{if((this.#bootstrap||!this.#real&&this.#rootBinding===hash('synthetic-session-root'))&&this.#check(copy(binding),'launch',{attemptId:id})!==true)throw Error('launch denied');
      const a=s.attempts.find(x=>x.id===id);if(!a||a.phase!=='intent'||a.bindingDigest!==digest(binding)||s.suspensions.some(x=>applies(x,binding)))throw Error('attempt mismatch');
      a.phase='authorized';a.launchConsumed=true;s.events.push({attempt:id,type:'launch_authorized'});});
    const handle=Object.freeze({attempt:id});this.#handles.add(handle);return handle;
  }
  consumeLaunch(handle:object){
    if(this.#failed||!this.#handles.has(handle))throw Error('launch handle unavailable');this.#handles.delete(handle);
    const id=(handle as any).attempt as string,s=this.#read(),a=s.attempts.find(x=>x.id===id);
    if(!a||a.phase!=='authorized'||s.suspensions.some(x=>applies(x,a.binding))||this.#check(copy(a.binding),'launch',{attemptId:id})!==true)throw Error('launch revalidation denied');
    return id;
  }
  observe(id:string,observation:{localClosure:'observed'|'unknown';outcome:'unknown'|'valid';resultDigest:string|null;
    spawnObserved?:boolean;exitObserved?:boolean;closeObserved?:boolean;exitCode?:number|null;signal?:string|null;
    reason?:string;parserValid?:boolean;cancelled?:boolean;conflicting?:boolean;cancellation?:{source:string;elapsedMs:number;item:string;event:string;origin:string}}){
    if(!observation||!['observed','unknown'].includes(observation.localClosure)||!['unknown','valid'].includes(observation.outcome)||
      (observation.localClosure==='observed'&&observation.closeObserved!==true)||(observation.localClosure==='unknown'&&observation.closeObserved===true)||
      (observation.outcome==='valid'?!digestPattern.test(observation.resultDigest??''):observation.resultDigest!==null))throw Error('invalid observation');
    this.#tx(s=>{const a=s.attempts.find(x=>x.id===id);if(!a||a.phase!=='authorized'&&a.phase!=='unknown')throw Error('attempt unavailable');
      if(a.phase==='unknown'&&(this.#check(copy(a.binding),'reconcile')!==true||observation.outcome!=='unknown'))throw Error('reconciliation denied');
      if(observation.outcome==='valid'&&(this.#check(copy(a.binding),'observe')!==true||observation.localClosure!=='observed'||observation.spawnObserved!==true||
        observation.exitObserved!==true||observation.closeObserved!==true||observation.exitCode!==0||observation.signal!==null||observation.reason!=='closed'||
        observation.parserValid!==true||observation.cancelled!==false||observation.conflicting!==false))throw Error('success evidence incomplete');
      a.localClosure=observation.localClosure;a.outcome=observation.outcome;a.resultDigest=observation.resultDigest;
      const flag=(v:unknown)=>typeof v==='boolean'?v:null;
      const c=observation.cancellation;
      if(c!==undefined&&(observation.reason!=='cancelled'||!['approval_expired','host_signal','configuration_invalidated','watcher_error','ambiguous_fs_event','stdin_failure','unknown'].includes(c.source)||
        !Number.isSafeInteger(c.elapsedMs)||c.elapsedMs<0||c.elapsedMs>600000||!['approval','configuration','entry','unknown'].includes(c.item)||
        !['change','rename','missing','other','unknown'].includes(c.event)||!['host','process'].includes(c.origin)||
        Object.keys(c).sort().join(',')!=='elapsedMs,event,item,origin,source'))throw Error('invalid cancellation');
      a.processObservation={spawnObserved:flag(observation.spawnObserved),exitObserved:flag(observation.exitObserved),closeObserved:flag(observation.closeObserved),
        exitCode:observation.exitCode===null?null:Number.isSafeInteger(observation.exitCode)?observation.exitCode:'unknown',signal:observation.signal===null?null:typeof observation.signal==='string'&&/^SIG[A-Z0-9]+$/.test(observation.signal)?observation.signal:'unknown',
        reason:['closed','timeout','cancelled','stdout_limit','stderr_limit','stream_error'].includes(observation.reason??'')?observation.reason:'unknown',...(c?{cancellation:copy(c)}:{})};
      a.phase=observation.localClosure==='observed'?'closed':'unknown';s.events.push({attempt:id,type:'observation'});});
  }
  cancel(id:string){
    this.#tx(s=>{const a=s.attempts.find(x=>x.id===id);if(!a||!['intent','authorized','closed'].includes(a.phase)||s.releases.some(x=>x.attempt===id))throw Error('cancellation denied');
      a.phase='unknown';a.outcome='unknown';a.resultDigest=null;s.events.push({attempt:id,type:'cancelled'});});
  }
  suspend(scope:'ledger'|'resource'|'worktree'|'request',target:string|null,reason:string){
    if(!['ledger','resource','worktree','request'].includes(scope)||scope!=='ledger'&&(!target||typeof target!=='string')||!reason)throw Error('invalid suspension');
    this.#tx(s=>{s.suspensions.push({scope,target,reason});});
  }
  recoverResource(binding:Binding,evidence:unknown){
    if(!validBinding(binding)||!evidence||typeof evidence!=='object'||this.#check(copy(binding),'recover',copy(evidence))!==true)throw Error('recovery denied');
    this.#tx(s=>{
      if(s.suspensions.some(x=>x.scope==='ledger')||s.attempts.some(a=>a.binding.resource===binding.resource&&a.phase==='unknown'&&a.localClosure!=='observed'))throw Error('recovery unresolved');
      if(!s.suspensions.some(x=>x.scope==='resource'&&x.target===binding.resource))throw Error('resource not suspended');
      s.suspensions=s.suspensions.filter(x=>!(x.scope==='resource'&&x.target===binding.resource));s.events.push({resource:binding.resource,type:'resource_recovered'});
    });
  }
  release(id:string,binding:Binding,body:Buffer){
    if(this.#real||this.#ordinary||this.#bootstrap)throw Error('legacy release unavailable');
    if(!Buffer.isBuffer(body)||this.#check(copy(binding),'release')!==true)throw Error('release denied');
    return this.#tx(s=>{if(this.#rootBinding===hash('synthetic-session-root')&&this.#check(copy(binding),'release')!==true)throw Error('release denied');
      const a=s.attempts.find(x=>x.id===id);if(!a||a.phase!=='closed'||a.outcome!=='valid'||a.bindingDigest!==digest(binding)||a.resultDigest!==hash(body)||s.suspensions.some(x=>applies(x,binding))||s.releases.some(x=>x.attempt===id))throw Error('release denied');
      const receipt={attempt:id,resultDigest:a.resultDigest,recipient:binding.recipient};s.releases.push(receipt);s.events.push({attempt:id,type:'release'});return copy(receipt);});
  }
  releaseSyntheticPublication(id:string,binding:Binding,body:Buffer,json:string,publication:any){
    if(!this.#ordinary||!Buffer.isBuffer(body)||typeof json!=='string'||!publication||this.#check(copy(binding),'release')!==true)throw Error('synthetic publication denied');
    const keys=['agent','allowedTargets','bytes','envelope','generation','grantDigest','grantId','logicalId','publicationId','scopeDigest','session','sha256'];
    if(Object.keys(publication).sort().join(',')!==keys.sort().join(',')||!attemptPattern.test(publication.publicationId??'')||
      !digestPattern.test(publication.scopeDigest??'')||publication.sha256!==hash(json)||publication.bytes!==Buffer.byteLength(json,'utf8')||
      !['agent','envelope','grantId','logicalId','session'].every(k=>typeof publication[k]==='string'&&publication[k].length>0)||
      !Number.isSafeInteger(publication.generation)||!digestPattern.test(publication.grantDigest??'')||!Array.isArray(publication.allowedTargets)||!publication.allowedTargets.length||
      publication.allowedTargets.some((x:any)=>!['session-history','result-observer','coordinator','compaction','test-observer'].includes(x))||
      new Set(publication.allowedTargets).size!==publication.allowedTargets.length)throw Error('synthetic publication binding denied');
    let value:any;try{value=JSON.parse(json);}catch{throw Error('synthetic publication binding denied');}
    if(!value||Object.keys(value).sort().join(',')!=='attemptId,logicalId,status,text'||value.attemptId!==id||value.logicalId!==publication.logicalId||
      value.status!=='completed'||typeof value.text!=='string'||!Buffer.from(value.text,'utf8').equals(body))throw Error('synthetic publication binding denied');
    return this.#tx(s=>{
      const a=s.attempts.find(x=>x.id===id),authority=s.ordinary.authority;
      if(this.#check(copy(binding),'release')!==true||!authority||authority.revoked||authority.grantId!==publication.grantId||
        authority.grantDigest!==publication.grantDigest||authority.generation!==publication.generation||
        !a||a.phase!=='closed'||a.outcome!=='valid'||a.bindingDigest!==digest(binding)||a.resultDigest!==hash(body)||
        s.suspensions.some(x=>applies(x,binding))||s.releases.some(x=>x.attempt===id||x.publicationId===publication.publicationId))throw Error('synthetic publication denied');
      const receipt={attempt:id,resultDigest:a.resultDigest,publicationDigest:publication.sha256,bytes:publication.bytes,logicalId:publication.logicalId,
        grantId:publication.grantId,grantDigest:publication.grantDigest,generation:publication.generation,agent:publication.agent,session:publication.session,envelope:publication.envelope,
        allowedTargets:copy(publication.allowedTargets),scopeDigest:publication.scopeDigest,publicationId:publication.publicationId};
      s.releases.push(receipt);s.events.push({attempt:id,type:'synthetic_publication_authorized',publicationId:publication.publicationId,publicationDigest:publication.sha256});return copy(receipt);
    });
  }
  accept(id:string,binding:Binding,reviewId:string){
    // A successful linked review is not proof of reviewer independence or an
    // approving conclusion. No trusted acceptance-decision issuer exists here.
    void id;void binding;void reviewId;throw Error('independent acceptance unavailable');
  }
  close(){if(this.#closed)return;this.#closed=true;this.#db.close();this.#lock.exec('ROLLBACK');this.#lock.close();}
}
export {digest as consultBindingDigest};
