import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,realpathSync,openSync,closeSync} from 'node:fs';
import {join,resolve} from 'node:path';

const hex=(v:any)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=(v:any)=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);

// Append-only resource-scoped execution fence. A caller must first establish the
// trusted fixed root and authority; this module does not authorize a launch.
// No raw prompt, response, credentials or private metadata is persisted.
export function inspectManualAttempts(root:string){
 const canonical=resolve(root);
 if(lstatSync(canonical).isSymbolicLink()||!lstatSync(canonical).isDirectory()||realpathSync(canonical).toLowerCase()!==canonical.toLowerCase())throw Error('manual record root denied');
 const file=join(canonical,'manual-execution.sqlite');
 if(!existsSync(file)||lstatSync(file).isSymbolicLink())throw Error('manual record unavailable');
 const db=new DatabaseSync(file,{readOnly:true,timeout:0});
 try{
  const row=db.prepare('SELECT version FROM metadata').get();
  if(!row||row.version!==2||db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok')throw Error('manual record integrity');
  return db.prepare('SELECT task_digest,resource_digest,grant_digest,authorization_digest,allocation_digest,purpose,executable_digest,attempt_id,state,local_closure,frame_state,result_digest,usage,remote,effects,billing,reservation FROM attempts').all().map(r=>({...r}));
 }finally{db.close();}
}

export class ManualAttemptRecord {
 #db:DatabaseSync; #closed=false;
 constructor(root:string,mode:'create'|'open'){
  const canonical=resolve(root);
  if(!['create','open'].includes(mode)||lstatSync(canonical).isSymbolicLink()||
    !lstatSync(canonical).isDirectory()||realpathSync(canonical).toLowerCase()!==canonical.toLowerCase())throw Error('manual record root denied');
  const file=join(canonical,'manual-execution.sqlite'),exists=existsSync(file);
  if(mode==='create'&&exists||mode==='open'&&!exists||exists&&lstatSync(file).isSymbolicLink())throw Error('manual record unavailable');
  // Reject older/unknown formats read-only before any journal-mode mutation.
  if(mode==='open'){
   const audit=new DatabaseSync(file,{readOnly:true,timeout:0});
   try{const row=audit.prepare('SELECT version FROM metadata').get();
    if(!row||row.version!==2||audit.prepare('PRAGMA quick_check').get()?.quick_check!=='ok')throw Error('manual record integrity');
   }catch{throw Error('manual record unavailable');}finally{audit.close();}
  }
  // Exclusively create a new file; a concurrent creator must never be overwritten.
  if(mode==='create'){const fd=openSync(file,'wx');closeSync(fd);}
  this.#db=new DatabaseSync(file,{timeout:0});
  try{
   this.#db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL');
   if(mode==='create'){
    this.#db.exec("CREATE TABLE metadata (version INTEGER NOT NULL CHECK(version=2)) STRICT; INSERT INTO metadata VALUES (2); CREATE TABLE attempts (task_digest TEXT NOT NULL, resource_digest TEXT NOT NULL, grant_digest TEXT NOT NULL, authorization_digest TEXT NOT NULL UNIQUE, allocation_digest TEXT NOT NULL UNIQUE, purpose TEXT NOT NULL CHECK(purpose IN ('manual','observation','inert')), executable_digest TEXT NOT NULL, attempt_id TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('intent','observed')), local_closure TEXT NOT NULL CHECK(local_closure IN ('unknown','observed')), frame_state TEXT NOT NULL CHECK(frame_state IN ('object','invalid','not_applicable')), result_digest TEXT, usage TEXT NOT NULL CHECK(usage='unknown'), remote TEXT NOT NULL CHECK(remote='unknown'), effects TEXT NOT NULL CHECK(effects='unknown'), billing TEXT NOT NULL CHECK(billing='unknown'), reservation TEXT NOT NULL CHECK(reservation='retained')) STRICT");
   }
   const row=this.#db.prepare('SELECT version FROM metadata').get();
   if(!row||row.version!==2||this.#db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok')throw Error('manual record integrity');
  }catch{this.#db.close();throw Error('manual record unavailable');}
 }
 #open(){if(this.#closed)throw Error('manual record closed');}
 begin(binding:{taskDigest:string;resourceDigest:string;grantDigest:string;authorizationDigest:string;allocationDigest:string;purpose:'manual'|'observation'|'inert';executableDigest:string;attemptId:string}){
  this.#open();
  if(!binding||!hex(binding.taskDigest)||!hex(binding.resourceDigest)||!hex(binding.grantDigest)||!hex(binding.authorizationDigest)||!hex(binding.allocationDigest)||!['manual','observation','inert'].includes(binding.purpose)||!hex(binding.executableDigest)||!uuid(binding.attemptId))throw Error('manual binding denied');
  this.#db.exec('BEGIN IMMEDIATE');
  try{
   // Every consumed authorization is unique; unknown local closure blocks all
   // dispatch. Unknown prior results also fence related tasks, even after close.
   if(this.#db.prepare("SELECT count(*) AS n FROM attempts WHERE resource_digest<>? OR local_closure='unknown' OR (task_digest=? AND result_digest IS NULL)").get(binding.resourceDigest,binding.taskDigest)?.n!==0)throw Error('retained conflict');
   this.#db.prepare("INSERT INTO attempts VALUES (?,?,?,?,?,?,?,?,'intent','unknown','not_applicable',NULL,'unknown','unknown','unknown','unknown','retained')")
    .run(binding.taskDigest,binding.resourceDigest,binding.grantDigest,binding.authorizationDigest,binding.allocationDigest,binding.purpose,binding.executableDigest,binding.attemptId);
   this.#db.exec('COMMIT');
  }catch{try{this.#db.exec('ROLLBACK');}catch{}throw Error('manual intent denied');}
 }
 observe(binding:{taskDigest:string;resourceDigest:string;grantDigest:string;authorizationDigest:string;allocationDigest:string;purpose:'manual'|'observation'|'inert';executableDigest:string;attemptId:string},resultDigest:string|null,localClosure:'observed'|'unknown'='unknown',frameState:'object'|'invalid'|'not_applicable'='not_applicable'){
  this.#open();
  if(!binding||!hex(binding.taskDigest)||!hex(binding.resourceDigest)||!hex(binding.grantDigest)||!hex(binding.authorizationDigest)||!hex(binding.allocationDigest)||!['manual','observation','inert'].includes(binding.purpose)||!hex(binding.executableDigest)||!uuid(binding.attemptId)||
    resultDigest!==null&&!hex(resultDigest)||!['observed','unknown'].includes(localClosure)||!['object','invalid','not_applicable'].includes(frameState)||
    (binding.purpose!=='observation'&&frameState!=='not_applicable')||(frameState==='object'&&resultDigest===null))throw Error('manual observation denied');
  this.#db.exec('BEGIN IMMEDIATE');
  try{
   const change=this.#db.prepare("UPDATE attempts SET state='observed',local_closure=?,frame_state=?,result_digest=? WHERE task_digest=? AND resource_digest=? AND grant_digest=? AND authorization_digest=? AND allocation_digest=? AND purpose=? AND executable_digest=? AND attempt_id=? AND state='intent'")
    .run(localClosure,frameState,resultDigest,binding.taskDigest,binding.resourceDigest,binding.grantDigest,binding.authorizationDigest,binding.allocationDigest,binding.purpose,binding.executableDigest,binding.attemptId);
   if(change.changes!==1)throw Error('attempt mismatch');
   this.#db.exec('COMMIT');
  }catch{try{this.#db.exec('ROLLBACK');}catch{}throw Error('manual observation denied');}
 }
 hasObservedFraming(resourceDigest:string,executableDigest:string,resultDigest:string){
  this.#open();if(!hex(resourceDigest)||!hex(executableDigest)||!hex(resultDigest))return false;
  return !!this.#db.prepare("SELECT 1 FROM attempts WHERE resource_digest=? AND executable_digest=? AND result_digest=? AND purpose='observation' AND frame_state='object' AND state='observed' AND local_closure='observed'").get(resourceDigest,executableDigest,resultDigest);
 }
 snapshot(){
  this.#open();return this.#db.prepare('SELECT task_digest,resource_digest,grant_digest,authorization_digest,allocation_digest,purpose,executable_digest,attempt_id,state,local_closure,frame_state,result_digest,usage,remote,effects,billing,reservation FROM attempts').all().map(r=>({...r}));
 }
 close(){this.#open();this.#closed=true;this.#db.close();}
}
