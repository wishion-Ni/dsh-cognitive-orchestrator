import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,lstatSync,realpathSync,existsSync,openSync,writeSync,fsyncSync,closeSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {canonical,digest,validateRequest,validateGrant,validateCapability,validateBudget,validateUsage,usageTotal} from './contracts.ts';
import {OfflineController} from './run.ts';

// Synthetic Mock only. The caller owns the private local test directory and
// must not substitute paths, files, processes, or provider implementations.
export class DurableOfflineCoordinator {
  #lock; #db; #controller; #binding; #budget; #closed=false; #pending=null; #testFault; #verifyEvidence; #processId=randomUUID();
  constructor(directory,options,testFault=null,verifyEvidence=null) {
    if(testFault!==null&&testFault!=='exit_after_intent')throw Error('invalid synthetic fault');this.#testFault=testFault;
    if(verifyEvidence!==null&&typeof verifyEvidence!=='function')throw Error('invalid trusted verifier');this.#verifyEvidence=verifyEvidence;
    if(!options||options.host?.provider!=='mock'||options.host?.classification!=='synthetic'||options.capability?.mockOnly!==true)throw Error('synthetic mock only');
    validateGrant(options.grant);validateCapability(options.capability);validateBudget(options.budget);
    const path=resolve(directory);mkdirSync(path,{recursive:true});
    if(lstatSync(path).isSymbolicLink()||realpathSync(path)!==path)throw Error('test directory alias denied');
    for(const file of ['writer.sqlite','ledger.sqlite','initialized'])try{if(lstatSync(join(path,file)).isSymbolicLink())throw Error('database link denied');}catch(e){if(e.code!=='ENOENT')throw e;}
    this.#binding=digest({host:options.host,grant:options.grant,capability:options.capability,budget:options.budget,inputs:Object.fromEntries(Object.entries(options.inputs).map(([k,v])=>[k,digest(v)]))});
    this.#budget=structuredClone(options.budget);
    this.#lock=new DatabaseSync(join(path,'writer.sqlite'),{timeout:0});
    try {
      this.#lock.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE');
      const ledgerPath=join(path,'ledger.sqlite'),markerPath=join(path,'initialized'),existing=existsSync(ledgerPath),marked=existsSync(markerPath);
      if(existing!==marked)throw Error('incomplete or missing ledger');
      if(marked&&readFileSync(markerPath,'utf8')!=='DCO007-SYNTHETIC-1\n')throw Error('invalid ledger marker');
      if(!marked){const fd=openSync(markerPath,'wx');try{writeSync(fd,'DCO007-SYNTHETIC-1\n');fsyncSync(fd);}finally{closeSync(fd);}}
      this.#db=new DatabaseSync(ledgerPath,{timeout:0});
      this.#db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL');
      if(!existing)this.#db.exec('CREATE TABLE ledger (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, checksum TEXT NOT NULL) STRICT');
      if(this.#db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('ledger integrity check failed');
      const row=this.#db.prepare('SELECT payload,checksum FROM ledger WHERE id=1').get();
      if(!row){if(existing)throw Error('missing ledger state');this.#write({version:1,binding:this.#binding,attempts:0,delegations:0,reservations:0,unknownUsage:0,items:[]});}
      const state=this.#read();
      if(state.items.some(x=>x.phase==='intent'))this.#transaction(s=>{for(const x of s.items)if(x.phase==='intent')x.phase='unknown_in_flight';});
      this.#controller=new OfflineController(options);
    } catch(e) {try{this.#db?.close();}catch{} try{this.#lock.exec('ROLLBACK');}catch{} try{this.#lock.close();}catch{} throw e;}
  }
  #assertOpen(){if(this.#closed)throw Error('coordinator closed');}
  #read(){
    const row=this.#db.prepare('SELECT payload,checksum FROM ledger WHERE id=1').get();
    if(!row||digest(row.payload)!==row.checksum)throw Error('corrupt ledger');
    let s;try{s=JSON.parse(row.payload);}catch{throw Error('corrupt ledger');}
    if(canonical(s)!==row.payload||s.version!==1||s.binding!==this.#binding||!Array.isArray(s.items)||
       !['attempts','delegations','reservations','unknownUsage'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)||
       Object.keys(s).sort().join(',')!=='attempts,binding,delegations,items,reservations,unknownUsage,version')throw Error('invalid ledger or authority binding');
    const ids=new Set();for(const x of s.items){
      if(!x||Object.keys(x).sort().join(',')!=='attemptId,coreAttemptId,coreLogicalId,coreProcessId,identity,logicalId,phase,usage,usageTokens' ||
         !/^[a-f0-9]{64}$/.test(x.identity)||!/^logical-[a-f0-9-]{36}$/.test(x.logicalId)||!/^attempt-[a-f0-9-]{36}$/.test(x.attemptId)||
         !['intent','unknown_in_flight','completed','failed','cancelled','reconciled'].includes(x.phase)||ids.has(x.attemptId)||
         !/^attempt-[1-9][0-9]*$/.test(x.coreAttemptId)||!/^logical-[1-9][0-9]*$/.test(x.coreLogicalId)||!/^[a-f0-9-]{36}$/.test(x.coreProcessId)||
         !['unknown','reported','actual'].includes(x.usage)||(x.usage==='unknown'?x.usageTokens!==null:(!Number.isSafeInteger(x.usageTokens)||x.usageTokens<0)))throw Error('invalid ledger record');ids.add(x.attemptId);
    }
    if(s.items.filter(x=>['intent','unknown_in_flight','cancelled'].includes(x.phase)).length>1||s.reservations>s.attempts||s.attempts!==s.items.length||s.delegations!==s.items.length)throw Error('invalid ledger counters');
    return s;
  }
  #write(s){const payload=canonical(s);this.#db.prepare('INSERT INTO ledger(id,payload,checksum) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,checksum=excluded.checksum').run(payload,digest(payload));}
  #transaction(fn){this.#assertOpen();this.#db.exec('BEGIN IMMEDIATE');try{const s=this.#read();const v=fn(s);this.#write(s);this.#db.exec('COMMIT');return v;}catch(e){try{this.#db.exec('ROLLBACK');}catch{}throw e;}}
  snapshot(){this.#assertOpen();return structuredClone(this.#read());}
  mockCalls(){this.#assertOpen();return this.#controller.snapshot().providerCalls;}
  submit(request){
    this.#assertOpen();validateRequest(request);const req=structuredClone(request);for(const k of ['inputRefs','requestedScope','acceptanceCriteria'])req[k].sort();
    const identity=digest({binding:this.#binding,request:req}),logicalId='logical-'+randomUUID(),attemptId='attempt-'+randomUUID();
    const previous=this.#controller.snapshot().events.findLast(e=>e.type==='dispatch_intent');
    const coreLogicalId='logical-'+(previous?Number(previous.logicalId.slice(8))+1:1),coreAttemptId='attempt-'+(previous?Number(previous.attemptId.slice(8))+1:1);
    this.#transaction(s=>{
      if(s.items.some(x=>['intent','unknown_in_flight','cancelled'].includes(x.phase)))throw Error('unresolved attempt');
      if(s.items.some(x=>x.identity===identity))throw Error('duplicate logical request');
      if(s.attempts>=this.#budget.maxAttempts-this.#budget.reviewReserve||s.delegations>=this.#budget.maxDelegations-this.#budget.reviewReserve)throw Error('budget or review reserve exceeded');
      s.attempts++;s.delegations++;s.reservations++;s.items.push({logicalId,attemptId,identity,phase:'intent',usage:'unknown',usageTokens:null,coreLogicalId,coreAttemptId,coreProcessId:this.#processId});
    });
    // Test-only synthetic process crash, deliberately after durable commit and before dispatch.
    if(this.#testFault==='exit_after_intent')process.exit(73);
    // COMMIT has completed before the only allowed dispatch call.
    let pending;try{pending=this.#controller.submit(req);}catch(e){this.#transaction(s=>{const x=s.items.find(v=>v.attemptId===attemptId);x.phase='reconciled';s.reservations--;});throw e;}
    const event=this.#controller.snapshot().events.findLast(e=>e.type==='dispatch_intent');
    if(event?.logicalId!==coreLogicalId||event?.attemptId!==coreAttemptId){this.#controller.cancel();Promise.resolve(pending).catch(()=>{});throw Error('core attempt mapping mismatch; intent remains unresolved');}
    const result=Promise.resolve(pending).then(value=>{
      this.#transaction(s=>{const x=s.items.find(v=>v.attemptId===attemptId);if(x.phase!=='intent')return;
        if(['completed','partial','failed'].includes(value.status)&&value.usage){validateUsage(value.usage);const known=['reported','actual'].includes(value.usage.source)&&value.usage.coverage==='complete';x.phase=value.status==='failed'?'failed':'completed';x.usage=known?value.usage.source:'unknown';x.usageTokens=known?usageTotal(value.usage):null;if(known)s.reservations--;else s.unknownUsage++;}
        else x.phase='unknown_in_flight';
      });return {logicalId,attemptId,status:value.status};
    });this.#pending=result;return result.finally(()=>{if(this.#pending===result)this.#pending=null;});
  }
  cancel(){this.#assertOpen();this.#transaction(s=>{const x=s.items.find(v=>v.phase==='intent');if(!x)throw Error('no active attempt');x.phase='cancelled';});return this.#controller.cancel();}
  resolveMock(value){this.#assertOpen();return this.#controller.resolveMock(value);}
  reconcile({attemptId,quiescence,effects,evidence}){
    this.#assertOpen();if(quiescence!=='confirmed'||effects!=='none'||!this.#verifyEvidence||this.#verifyEvidence({attemptId,evidence})!==true)throw Error('independent synthetic evidence required');
    const state=this.#read(),x=state.items.find(v=>v.attemptId===attemptId);if(!x||!['unknown_in_flight','cancelled'].includes(x.phase))throw Error('attempt not reconcilable');
    // For this process, the core independently rejects reconciliation until its Mock is quiescent.
    if(this.#controller.snapshot().inFlight)this.#controller.reconcileSynthetic({quiescence,effects});
    this.#transaction(s=>{const v=s.items.find(y=>y.attemptId===attemptId);if(!v||!['unknown_in_flight','cancelled'].includes(v.phase))throw Error('stale reconciliation');v.phase='reconciled';s.unknownUsage++;});
  }
  close(){this.#assertOpen();if(this.#pending||this.#controller.snapshot().inFlight)throw Error('backend quiescence required before close');this.#closed=true;this.#db.close();this.#lock.exec('ROLLBACK');this.#lock.close();}
}
