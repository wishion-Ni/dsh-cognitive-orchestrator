import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';

const hex=(v:any)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=(v:any)=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);

// Single resource-scoped execution fence. A caller must first establish the
// trusted fixed root and authority; this module does not authorize a launch.
// No raw prompt, response, credentials or private metadata is persisted.
export class ManualAttemptRecord {
 #db:DatabaseSync; #closed=false;
 constructor(root:string,mode:'create'|'open'){
  const canonical=resolve(root);
  if(!['create','open'].includes(mode)||lstatSync(canonical).isSymbolicLink()||
    !lstatSync(canonical).isDirectory()||realpathSync(canonical).toLowerCase()!==canonical.toLowerCase())throw Error('manual record root denied');
  const file=join(canonical,'manual-execution.sqlite'),exists=existsSync(file);
  if(mode==='create'&&exists||mode==='open'&&!exists||exists&&lstatSync(file).isSymbolicLink())throw Error('manual record unavailable');
  this.#db=new DatabaseSync(file,{timeout:0});
  try{
   this.#db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL');
   if(mode==='create'){
    this.#db.exec("CREATE TABLE metadata (version INTEGER NOT NULL CHECK(version=1)) STRICT; INSERT INTO metadata VALUES (1); CREATE TABLE attempts (task_digest TEXT PRIMARY KEY, resource_digest TEXT NOT NULL, grant_digest TEXT NOT NULL, attempt_id TEXT NOT NULL UNIQUE, state TEXT NOT NULL CHECK(state IN ('intent','observed')), result_digest TEXT, usage TEXT NOT NULL CHECK(usage='unknown'), reservation TEXT NOT NULL CHECK(reservation='retained')) STRICT");
   }
   const row=this.#db.prepare('SELECT version FROM metadata').get();
   if(!row||row.version!==1||this.#db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok')throw Error('manual record integrity');
  }catch{this.#db.close();throw Error('manual record unavailable');}
 }
 #open(){if(this.#closed)throw Error('manual record closed');}
 begin(binding:{taskDigest:string;resourceDigest:string;grantDigest:string;attemptId:string}){
  this.#open();
  if(!binding||!hex(binding.taskDigest)||!hex(binding.resourceDigest)||!hex(binding.grantDigest)||!uuid(binding.attemptId))throw Error('manual binding denied');
  this.#db.exec('BEGIN IMMEDIATE');
  try{
   // Unknown usage stays reserved. Without a separately reviewed resolution
   // mechanism this small record denies subsequent dispatch, even after close.
   if(this.#db.prepare('SELECT count(*) AS n FROM attempts').get()?.n!==0)throw Error('retained attempt');
   this.#db.prepare("INSERT INTO attempts VALUES (?,?,?,?, 'intent',NULL,'unknown','retained')")
    .run(binding.taskDigest,binding.resourceDigest,binding.grantDigest,binding.attemptId);
   this.#db.exec('COMMIT');
  }catch{try{this.#db.exec('ROLLBACK');}catch{}throw Error('manual intent denied');}
 }
 observe(binding:{taskDigest:string;resourceDigest:string;grantDigest:string;attemptId:string},resultDigest:string|null){
  this.#open();
  if(!binding||!hex(binding.taskDigest)||!hex(binding.resourceDigest)||!hex(binding.grantDigest)||!uuid(binding.attemptId)||
    resultDigest!==null&&!hex(resultDigest))throw Error('manual observation denied');
  this.#db.exec('BEGIN IMMEDIATE');
  try{
   const change=this.#db.prepare("UPDATE attempts SET state='observed',result_digest=? WHERE task_digest=? AND resource_digest=? AND grant_digest=? AND attempt_id=? AND state='intent'")
    .run(resultDigest,binding.taskDigest,binding.resourceDigest,binding.grantDigest,binding.attemptId);
   if(change.changes!==1)throw Error('attempt mismatch');
   this.#db.exec('COMMIT');
  }catch{try{this.#db.exec('ROLLBACK');}catch{}throw Error('manual observation denied');}
 }
 snapshot(){
  this.#open();return this.#db.prepare('SELECT task_digest,resource_digest,grant_digest,attempt_id,state,result_digest,usage,reservation FROM attempts').all().map(r=>({...r}));
 }
 close(){this.#open();this.#closed=true;this.#db.close();}
}
