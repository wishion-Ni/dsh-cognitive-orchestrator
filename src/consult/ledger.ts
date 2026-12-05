import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,realpathSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {realLedgerPolicy} from './claude-cli.ts';
import {validateContinuationDecision} from './continuation.ts';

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
type State={version:number;rootBinding:string;capacity:number;attempts:Attempt[];events:any[];suspensions:any[];releases:any[];acceptances:any[];migration?:any};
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
  if(s.attempts.reduce((n,a)=>n+a.allocation,0)>s.capacity)return false;
  for(const a of s.attempts){
    const events=s.events.filter(e=>e.attempt===a.id),intents=events.filter(e=>e.type==='intent'),launches=events.filter(e=>e.type==='launch_authorized');
    if(intents.length!==1||launches.length!==(a.launchConsumed?1:0)||
      !['observed','unknown'].includes(a.localClosure)||a.phase==='closed'&&a.localClosure!=='observed'||
      !['unknown','valid'].includes(a.outcome)||(a.outcome==='valid'?!digestPattern.test(a.resultDigest??''):a.resultDigest!==null)||
      !['remote','effects','usage','billing'].every(k=>(a as any)[k]==='unknown'))return false;
  }
  return true;
}
function validSyntheticMigration(s:State){
  try{
    const m=s.migration,old=m?.source;
    return s.version===2&&!!m&&Object.keys(m).sort().join(',')==='references,source,sourceDigest'&&
      !!old&&old.version===1&&old.rootBinding===s.rootBinding&&old.capacity===s.capacity&&m.sourceDigest===digest(old)&&
      Array.isArray(m.references)&&m.references.length>0&&new Set(m.references).size===m.references.length&&
      m.references.every((x:any)=>typeof x==='string'&&/^synthetic:[a-z0-9-]{1,80}$/.test(x))&&
      Array.isArray(old.attempts)&&Array.isArray(old.events)&&Array.isArray(old.suspensions)&&Array.isArray(old.releases)&&Array.isArray(old.acceptances)&&
      validSyntheticHistory(old)&&s.attempts.reduce((n,a)=>n+a.allocation,0)<=s.capacity&&
      digest(s.attempts.slice(0,old.attempts.length))===digest(old.attempts)&&digest(s.events.slice(0,old.events.length))===digest(old.events)&&
      digest(s.suspensions.slice(0,old.suspensions.length))===digest(old.suspensions)&&digest(s.releases.slice(0,old.releases.length))===digest(old.releases)&&
      digest(s.acceptances.slice(0,old.acceptances.length))===digest(old.acceptances)&&
      s.events[old.events.length]?.type==='synthetic_migration'&&s.events[old.events.length]?.sourceDigest===m.sourceDigest;
  }catch{return false;}
}
export class ConsultLedger {
  #lock;#db;#rootBinding;#capacity;#check;#real;#closed=false;#failed=false;#handles=new WeakSet<object>();
  constructor(root:string,mode:'create'|'resume',options:{rootBinding:string;capacity:number;authorize?:(binding:Binding,action:string,evidence?:unknown)=>boolean;realCapability?:object}){
    if(!['create','resume'].includes(mode)||!options||!digestPattern.test(options.rootBinding)||!Number.isSafeInteger(options.capacity)||options.capacity<1)throw Error('invalid host ledger policy');
    this.#real=options.realCapability!==undefined;
    if(this.#real){
      const policy=realLedgerPolicy(options.realCapability!,root);
      if(policy.rootBinding!==options.rootBinding||policy.capacity!==options.capacity||policy.lifecycle!==mode)throw Error('real ledger policy denied');
      this.#check=policy.authorize;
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
        this.#write({version:1,rootBinding:this.#rootBinding,capacity:this.#capacity,attempts:[],events:[],suspensions:[],releases:[],acceptances:[]});
      }
      if(this.#db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('ledger integrity');
      this.#read();
      this.#tx(s=>{for(const a of s.attempts)if(a.phase==='authorized'){a.phase='unknown';s.events.push({attempt:a.id,type:'restart_unknown'});}});
    }catch(e){try{this.#db?.close();}catch{}try{this.#lock.exec('ROLLBACK');}catch{}try{this.#lock.close();}catch{}throw e;}
  }
  #read():State{
    if(this.#closed)throw Error('ledger closed');const row=this.#db.prepare('SELECT payload,checksum FROM state WHERE id=1').get();
    if(!row||hash(row.payload)!==row.checksum)throw Error('ledger checksum');
    const s=JSON.parse(row.payload);
    if((s.version!==1&&s.version!==2)||s.rootBinding!==this.#rootBinding||!Array.isArray(s.attempts)||!Array.isArray(s.events)||!Array.isArray(s.suspensions)||!Array.isArray(s.releases)||!Array.isArray(s.acceptances)||
      (s.capacity!==this.#capacity&&!(this.#capacity===1&&validContinuationState(s))))throw Error('ledger binding');
    if(s.version===2){
      if(this.#real||this.#rootBinding!==hash('synthetic-session-root')||!validSyntheticMigration(s))throw Error('synthetic migration integrity');
    }else if(s.migration!==undefined)throw Error('unexpected migration');
    const ids=new Set();for(const a of s.attempts){if(!a||!validBinding(a.binding)||(!this.#real&&(a.binding.resource!=='inert-resource'||a.binding.model!=='inert-model'))||digest(a.binding)!==a.bindingDigest||!phases.has(a.phase)||!Number.isSafeInteger(a.allocation)||a.allocation<1||ids.has(a.id)||typeof a.launchConsumed!=='boolean')throw Error('invalid attempt');ids.add(a.id);}
    return s;
  }
  #write(s:State){const value=JSON.stringify(s);this.#db.prepare('INSERT INTO state(id,payload,checksum) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,checksum=excluded.checksum').run(value,hash(value));}
  #tx<T>(fn:(state:State)=>T):T{
    if(this.#failed)throw Error('ledger failed');let s:State;
    try{this.#db.exec('BEGIN IMMEDIATE');s=this.#read();}catch(e){this.#failed=true;try{this.#db.exec('ROLLBACK');}catch{}throw e;}
    let r:T;try{r=fn(s);}catch(e){try{this.#db.exec('ROLLBACK');}catch{this.#failed=true;}throw e;}
    try{this.#write(s);this.#db.exec('COMMIT');return r;}catch(e){this.#failed=true;try{this.#db.exec('ROLLBACK');}catch{}throw e;}
  }
  snapshot(){return copy(this.#read());}
  // Deliberately restricted to the synthetic session root and synthetic
  // references. This is not a migration entry for an actual private ledger.
  migrateSynthetic(expectedSourceDigest:string,references:string[]){
    if(this.#real||this.#rootBinding!==hash('synthetic-session-root')||!digestPattern.test(expectedSourceDigest)||
      !Array.isArray(references)||!references.length||new Set(references).size!==references.length||
      references.some(x=>typeof x!=='string'||!/^synthetic:[a-z0-9-]{1,80}$/.test(x)))throw Error('synthetic migration denied');
    this.#tx(s=>{
      if(s.version!==1||s.migration!==undefined||digest(s)!==expectedSourceDigest||s.attempts.some(a=>a.phase==='authorized')||!validSyntheticHistory(s))throw Error('synthetic migration denied');
      const source=copy(s);s.version=2;s.migration={source,sourceDigest:expectedSourceDigest,references:copy(references)};
      s.events.push({type:'synthetic_migration',sourceDigest:expectedSourceDigest});
      // Check the entire migrated structure before committing under the
      // existing exclusive writer and SQLite transaction.
      if(!validSyntheticMigration(s))throw Error('synthetic migration integrity');
    });
  }
  begin(binding:Binding,allocation:number,attemptId?:string){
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
      const a:Attempt={id,binding:copy(binding),bindingDigest:digest(binding),allocation,phase:'intent',launchConsumed:false,localClosure:'unknown',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown',outcome:'unknown',resultDigest:null,processObservation:null};
      s.attempts.push(a);s.events.push({attempt:a.id,type:'intent'});return a.id;
    });
  }
  beginContinuation(binding:Binding,decision:unknown){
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
    if(!validBinding(binding)||this.#check(copy(binding),'launch',{attemptId:id})!==true)throw Error('launch denied');
    this.#tx(s=>{if(!this.#real&&this.#rootBinding===hash('synthetic-session-root')&&this.#check(copy(binding),'launch',{attemptId:id})!==true)throw Error('launch denied');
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
    if(this.#real)throw Error('real release unavailable');
    if(!Buffer.isBuffer(body)||this.#check(copy(binding),'release')!==true)throw Error('release denied');
    return this.#tx(s=>{if(this.#rootBinding===hash('synthetic-session-root')&&this.#check(copy(binding),'release')!==true)throw Error('release denied');
      const a=s.attempts.find(x=>x.id===id);if(!a||a.phase!=='closed'||a.outcome!=='valid'||a.bindingDigest!==digest(binding)||a.resultDigest!==hash(body)||s.suspensions.some(x=>applies(x,binding))||s.releases.some(x=>x.attempt===id))throw Error('release denied');
      const receipt={attempt:id,resultDigest:a.resultDigest,recipient:binding.recipient};s.releases.push(receipt);s.events.push({attempt:id,type:'release'});return copy(receipt);});
  }
  accept(id:string,binding:Binding,reviewId:string){
    // A successful linked review is not proof of reviewer independence or an
    // approving conclusion. No trusted acceptance-decision issuer exists here.
    void id;void binding;void reviewId;throw Error('independent acceptance unavailable');
  }
  close(){if(this.#closed)return;this.#closed=true;this.#db.close();this.#lock.exec('ROLLBACK');this.#lock.close();}
}
export {digest as consultBindingDigest};
