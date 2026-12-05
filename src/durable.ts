import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,lstatSync,realpathSync,existsSync,openSync,writeSync,fsyncSync,closeSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {canonical,digest,logicalRequestIdentity,validateGrant,validateCapability,validateBudget,validateUsage,usageTotal} from './contracts.ts';
import {OfflineController} from './run.ts';
import {isR7SyntheticBackend,r7Identity,r7Input} from './providers/r7-synthetic.ts';

const durableJournals=new WeakSet<object>();
// Read-only membership check; issuance is private to the SQLite coordinator.
export function isDurableJournal(value:unknown):boolean {return typeof value==='object'&&value!==null&&durableJournals.has(value);}
// This root is supplied only by the trusted synthetic host, never model input.
// A changed/replaced root is an operator trust-boundary violation, not recovery.
export function validateDurablePacket(packet,pin) {
  for(const k of ['taskId','resourceId','provider','adapterVersion','grantId','baseline','deadline'])if(packet[k]!==pin[k])throw Error('durable packet binding mismatch: '+k);
  if(canonical([...packet.effectiveScope].sort())!==canonical([...packet.request.requestedScope].sort()))throw Error('durable packet scope mismatch');
  for(const scope of packet.effectiveScope)if(!pin.grantScopes.includes(scope)||!pin.capabilityScopes.includes(scope))throw Error('durable packet scope denied');
  if(canonical(Object.keys(packet.inputHashes).sort())!==canonical([...packet.request.inputRefs].sort()))throw Error('durable packet input refs mismatch');
  for(const [ref,hash] of Object.entries(packet.inputHashes))if(!Object.hasOwn(pin.inputHashes,ref)||pin.inputHashes[ref]!==hash)throw Error('durable packet input hash mismatch');
  return true;
}
export class DurableOfflineCoordinator {
  #lock;#db;#catalog;#controller;#binding;#pin;#budget;#closed=false;#pending=null;#fault;#verify;#processId=randomUUID();#last=null;#r7=false;
  constructor(directory,options,fault=null,verify=null,mode='resume') {
    if(!['create','resume'].includes(mode))throw Error('explicit create or resume required');
    if(![null,'exit_after_intent','begin_fail','not_sent_fail','settle_fail','cancel_fail','reconcile_fail'].includes(fault))throw Error('invalid synthetic fault');
    if(verify!==null&&typeof verify!=='function')throw Error('invalid trusted verifier');this.#fault=fault;this.#verify=verify;
    const mock=options?.host?.provider==='mock'&&options?.capability?.mockOnly===true&&!options?.syntheticBackend;
    this.#r7=options?.host?.provider===r7Identity.provider&&options?.host?.adapterVersion===r7Identity.adapterVersion&&options?.host?.resourceId===r7Identity.resourceId&&
      options?.grant?.ownerDomain==='synthetic'&&options?.capability?.syntheticProcessOnly===true&&isR7SyntheticBackend(options?.syntheticBackend);
    if(!options||(!mock&&!this.#r7)||options.host?.classification!=='synthetic')throw Error('synthetic mock only or trusted subprocess required');
    validateGrant(options.grant);validateCapability(options.capability);validateBudget(options.budget);
    this.#pin=structuredClone({taskId:options.host.taskId,resourceId:options.host.resourceId,provider:options.host.provider,adapterVersion:options.host.adapterVersion,grantId:options.grant.id,baseline:options.host.baseline,deadline:options.budget.deadline,grantScopes:options.grant.scopes,capabilityScopes:options.capability.scopes,inputHashes:options.grant.inputHashes});
    const root=resolve(directory);if(mode==='create')mkdirSync(root,{recursive:true});
    if(!existsSync(root)||lstatSync(root).isSymbolicLink()||realpathSync(root)!==root)throw Error('trusted root unavailable or aliased');
    const key=digest({taskId:options.host.taskId}),location='task-'+key.slice(0,24),path=join(root,location),catalogPath=join(root,'catalog.sqlite'),rootMark=join(root,'catalog.initialized');
    for(const file of ['writer.sqlite','catalog.sqlite','catalog.initialized'])try{if(lstatSync(join(root,file)).isSymbolicLink())throw Error('database link denied');}catch(e){if(e.code!=='ENOENT')throw e;}
    this.#binding=digest({root,host:options.host,grant:options.grant,capability:options.capability,budget:options.budget,inputs:Object.fromEntries(Object.entries(options.inputs).map(([k,v])=>[k,digest(v)])),...(this.#r7?{syntheticBackend:options.syntheticBackend.binding}:{})});
    this.#budget=structuredClone(options.budget);this.#lock=new DatabaseSync(join(root,'writer.sqlite'),{timeout:0});
    try {
      this.#lock.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE');
      const cat=existsSync(catalogPath),mark=existsSync(rootMark);
      if(cat!==mark||(!cat&&mode==='resume'))throw Error('expected catalog missing');
      if(mark&&readFileSync(rootMark,'utf8')!=='DCO007-CATALOG-1\n')throw Error('invalid catalog marker');
      if(!mark){const fd=openSync(rootMark,'wx');try{writeSync(fd,'DCO007-CATALOG-1\n');fsyncSync(fd);}finally{closeSync(fd);}}
      this.#catalog=new DatabaseSync(catalogPath,{timeout:0});this.#catalog.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL');
      if(!cat)this.#catalog.exec('CREATE TABLE domains (task TEXT PRIMARY KEY, location TEXT NOT NULL UNIQUE) STRICT');
      const row=this.#catalog.prepare('SELECT location FROM domains WHERE task=?').get(key);
      if(mode==='create'){
        // One resource domain per trusted root: a different task or changed
        // resource cannot sidestep any prior unresolved reservation.
        if(row||this.#catalog.prepare('SELECT COUNT(*) AS count FROM domains').get().count!==0||existsSync(path))throw Error('resource domain already exists; use resume');
        this.#catalog.prepare('INSERT INTO domains(task,location) VALUES(?,?)').run(key,location);mkdirSync(path);
      }else if(!row||row.location!==location||!existsSync(path))throw Error('expected task ledger missing');
      if(lstatSync(path).isSymbolicLink()||realpathSync(path)!==path)throw Error('task directory aliased');
      for(const file of ['ledger.sqlite','initialized'])try{if(lstatSync(join(path,file)).isSymbolicLink())throw Error('database link denied');}catch(e){if(e.code!=='ENOENT')throw e;}
      const ledger=join(path,'ledger.sqlite'),marker=join(path,'initialized'),existing=existsSync(ledger),marked=existsSync(marker);
      if(existing!==marked||(mode==='resume'&&!existing)||(mode==='create'&&existing))throw Error('incomplete or missing ledger');
      if(marked&&readFileSync(marker,'utf8')!=='DCO007-SYNTHETIC-2\n')throw Error('invalid ledger marker');
      if(!marked){const fd=openSync(marker,'wx');try{writeSync(fd,'DCO007-SYNTHETIC-2\n');fsyncSync(fd);}finally{closeSync(fd);}}
      this.#db=new DatabaseSync(ledger,{timeout:0});this.#db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL');
      if(!existing)this.#db.exec('CREATE TABLE ledger (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, checksum TEXT NOT NULL) STRICT');
      if(this.#db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('ledger integrity check failed');
      const saved=this.#db.prepare('SELECT payload FROM ledger WHERE id=1').get();
      if(!saved){if(existing)throw Error('missing ledger state');this.#write({version:2,binding:this.#binding,attempts:0,delegations:0,reservations:0,unknownUsage:0,items:[]});}
      const state=this.#read();if(state.items.some(x=>x.phase==='intent'))this.#tx(s=>{for(const x of s.items)if(x.phase==='intent')x.phase='unknown_in_flight';});
      const journal=Object.freeze({begin:(packet,meta)=>this.#begin(packet,meta),notSent:(p,g)=>this.#notSent(p,g),settle:(p,r)=>this.#settle(p,r),cancel:(p,g)=>this.#cancel(p,g),assertIntent:(p,g)=>this.#assertIntent(p,g),assertBinding:(p,g)=>this.#match(this.#read(),p,g)});
      durableJournals.add(journal);
      this.#controller=new OfflineController({...options,journal});
    }catch(e){try{this.#db?.close();}catch{}try{this.#catalog?.close();}catch{}try{this.#lock.exec('ROLLBACK');}catch{}try{this.#lock.close();}catch{}throw e;}
  }
  #open(){if(this.#closed)throw Error('coordinator closed');}
  #read(){
    const row=this.#db.prepare('SELECT payload,checksum FROM ledger WHERE id=1').get();if(!row||digest(row.payload)!==row.checksum)throw Error('corrupt ledger');
    let s;try{s=JSON.parse(row.payload);}catch{throw Error('corrupt ledger');}
    if(canonical(s)!==row.payload||s.version!==2||s.binding!==this.#binding||!Array.isArray(s.items)||Object.keys(s).sort().join(',')!=='attempts,binding,delegations,items,reservations,unknownUsage,version'||!['attempts','delegations','reservations','unknownUsage'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0))throw Error('invalid ledger or authority binding');
    const ids=new Set();for(const x of s.items){const keys=this.#r7?'attemptId,coreAttemptId,coreLogicalId,coreProcessId,generation,identity,inputDigest,logicalId,phase,usage,usageTokens':'attemptId,coreAttemptId,coreLogicalId,coreProcessId,identity,logicalId,phase,usage,usageTokens';if(!x||Object.keys(x).sort().join(',')!==keys||(this.#r7&&(!Number.isSafeInteger(x.generation)||x.generation<0||!/^[a-f0-9]{64}$/.test(x.inputDigest)))||!/^[-a-f0-9]{36}$/.test(x.coreProcessId)||!/^attempt-[1-9][0-9]*$/.test(x.coreAttemptId)||!/^logical-[1-9][0-9]*$/.test(x.coreLogicalId)||!/^[-a-f0-9]{64}$/.test(x.identity)||!/^logical-[-a-f0-9]{36}$/.test(x.logicalId)||!/^attempt-[-a-f0-9]{36}$/.test(x.attemptId)||!['intent','unknown_in_flight','completed','failed','cancelled','reconciled','not_sent'].includes(x.phase)||ids.has(x.attemptId)||!['unknown','reported','actual'].includes(x.usage)||(x.usage==='unknown'?x.usageTokens!==null:(!Number.isSafeInteger(x.usageTokens)||x.usageTokens<0)))throw Error('invalid ledger record');ids.add(x.attemptId);}
    const charged=s.items.filter(x=>x.phase!=='not_sent').length;
    const reservations=s.items.filter(x=>x.phase!=='not_sent'&&x.usage==='unknown').length;
    const unknownUsage=s.items.filter(x=>x.usage==='unknown'&&['completed','failed','reconciled'].includes(x.phase)).length;
    if(s.items.some(x=>['intent','unknown_in_flight','cancelled','reconciled','not_sent'].includes(x.phase)&&x.usage!=='unknown')||new Set(s.items.map(x=>x.identity)).size!==s.items.length||s.items.filter(x=>['intent','unknown_in_flight','cancelled'].includes(x.phase)).length>1||s.attempts!==charged||s.delegations!==charged||s.reservations!==reservations||s.unknownUsage!==unknownUsage||s.attempts>this.#budget.maxAttempts-this.#budget.reviewReserve||s.delegations>this.#budget.maxDelegations-this.#budget.reviewReserve)throw Error('invalid ledger counters');return s;
  }
  #write(s){const p=canonical(s);this.#db.prepare('INSERT INTO ledger(id,payload,checksum) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,checksum=excluded.checksum').run(p,digest(p));}
  #tx(fn){this.#open();this.#db.exec('BEGIN IMMEDIATE');try{const s=this.#read(),v=fn(s);this.#write(s);this.#db.exec('COMMIT');return v;}catch(e){try{this.#db.exec('ROLLBACK');}catch{}throw e;}}
  #match(s,p,generation){const x=s.items.find(v=>v.coreProcessId===this.#processId&&v.coreLogicalId===p.logicalId&&v.coreAttemptId===p.attemptId);if(!x)throw Error('exact attempt unavailable');
    if(this.#r7){validateDurablePacket(p,this.#pin);if(x.generation!==generation||x.inputDigest!==digest(r7Input(p))||x.identity!==logicalRequestIdentity(p))throw Error('exact synthetic binding changed');}return x;}
  #assertIntent(p,generation){const x=this.#match(this.#read(),p,generation);if(x.phase!=='intent')throw Error('synthetic intent unavailable');}
  #begin(p,{identity,reserved,isRetry,generation}){
    if(reserved||isRetry||p.request.mode==='review')throw Error('durable review/retry unsupported');if(this.#fault==='begin_fail')throw Error('synthetic journal failure');
    validateDurablePacket(p,this.#pin);
    if(this.#r7&&identity!==logicalRequestIdentity(p))throw Error('logical identity mismatch');
    const logicalId='logical-'+randomUUID(),attemptId='attempt-'+randomUUID();
    const extra=this.#r7?{generation,inputDigest:digest(r7Input(p))}:{};
    if(this.#r7&&(!Number.isSafeInteger(generation)||generation<0))throw Error('invalid synthetic generation');
    this.#tx(s=>{if(s.items.some(x=>['intent','unknown_in_flight','cancelled'].includes(x.phase)))throw Error('unresolved attempt');if(s.items.some(x=>x.identity===identity))throw Error('duplicate logical request');if(s.attempts>=this.#budget.maxAttempts-this.#budget.reviewReserve||s.delegations>=this.#budget.maxDelegations-this.#budget.reviewReserve)throw Error('budget or review reserve exceeded');s.attempts++;s.delegations++;s.reservations++;s.items.push({logicalId,attemptId,identity,phase:'intent',usage:'unknown',usageTokens:null,coreLogicalId:p.logicalId,coreAttemptId:p.attemptId,coreProcessId:this.#processId,...extra});});
    this.#last={logicalId,attemptId};if(this.#fault==='exit_after_intent')process.exit(73);
  }
  #notSent(p,generation){if(this.#fault==='not_sent_fail')throw Error('synthetic not-sent journal failure');this.#tx(s=>{const x=this.#match(s,p,generation);if(x.phase!=='intent')throw Error('stale not-sent');x.phase='not_sent';s.attempts--;s.delegations--;s.reservations--;});}
  #settle(p,{status,usage,fenced,generation}){
    if(this.#fault==='settle_fail')throw Error('synthetic settlement failure');validateUsage(usage);
    this.#tx(s=>{const x=this.#match(s,p,generation);if(x.phase==='cancelled')return;if(x.phase!=='intent')throw Error('stale settlement');if(fenced){x.phase='unknown_in_flight';return;}const known=['reported','actual'].includes(usage.source)&&usage.coverage==='complete';x.phase=status==='failed'?'failed':'completed';x.usage=known?usage.source:'unknown';x.usageTokens=known?usageTotal(usage):null;if(known)s.reservations--;else s.unknownUsage++;});
  }
  #cancel(p,generation){if(this.#fault==='cancel_fail')throw Error('synthetic cancellation journal failure');this.#tx(s=>{const x=this.#match(s,p,generation);if(x.phase!=='intent')throw Error('stale cancellation');x.phase='cancelled';});}
  snapshot(){this.#open();return structuredClone(this.#read());} mockCalls(){this.#open();return this.#controller.snapshot().providerCalls;}
  budget(){this.#open();const s=this.#read();return Object.freeze({attempts:s.attempts,delegations:s.delegations,reservations:s.reservations,unknownUsage:s.unknownUsage,remainingAttempts:this.#budget.maxAttempts-this.#budget.reviewReserve-s.attempts,remainingDelegations:this.#budget.maxDelegations-this.#budget.reviewReserve-s.delegations});}
  // The journal is already attached to this exact controller before it can dispatch.
  controller(){this.#open();return this.#controller;}
  submit(req){this.#open();this.#last=null;const p=this.#controller.submit(req),record=this.#last;if(!record)throw Error('missing durable intent');const result=Promise.resolve(p).then(v=>({logicalId:record.logicalId,attemptId:record.attemptId,status:v.status}));this.#pending=result;return result.finally(()=>{if(this.#pending===result)this.#pending=null;});}
  cancel(){this.#open();return this.#controller.cancel();}resolveMock(v){this.#open();return this.#controller.resolveMock(v);}
  reconcile({attemptId,quiescence,effects,evidence}){this.#open();if(quiescence!=='confirmed'||effects!=='none'||!this.#verify||this.#verify({attemptId,evidence})!==true)throw Error('independent synthetic evidence required');const x=this.#read().items.find(v=>v.attemptId===attemptId);if(!x||!['intent','unknown_in_flight','cancelled'].includes(x.phase))throw Error('attempt not reconcilable');if(this.#controller.snapshot().inFlight)this.#controller.reconcileSynthetic({quiescence,effects});else if(x.phase==='intent')throw Error('active intent requires core reconciliation');if(this.#fault==='reconcile_fail')throw Error('synthetic reconciliation write failure');this.#tx(s=>{const v=s.items.find(y=>y.attemptId===attemptId);if(!v||!['intent','unknown_in_flight','cancelled'].includes(v.phase))throw Error('stale reconciliation');v.phase='reconciled';s.unknownUsage++;});}
  close(){this.#open();if(this.#pending||this.#controller.snapshot().inFlight)throw Error('backend quiescence required before close');this.#closed=true;this.#db.close();this.#catalog.close();this.#lock.exec('ROLLBACK');this.#lock.close();}
}
