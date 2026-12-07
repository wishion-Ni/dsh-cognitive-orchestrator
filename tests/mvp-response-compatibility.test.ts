import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {isAbsolute,join,relative,sep} from 'node:path';
import {inspectResponseFraming,parseOfficialManualResponse,supportsObservedFraming} from '../src/providers/manual-response.ts';
import {ManualAttemptRecord} from '../src/consult/manual-record.ts';

const success={type:'result',subtype:'success',is_error:false,result:'INERT_PRIVATE_MARKER'};
const toBytes=(value:unknown)=>Buffer.from(JSON.stringify(value),'utf8');

test('observation compatibility uses the exact strict Manual response predicate',()=>{
 const cases:Array<[string,Buffer,boolean]>=[
  ['valid',toBytes(success),true],
  ['valid explicit no error or denials',toBytes({...success,error:null,permission_denials:[],status:'ok'}),true],
  ['contradictory permission denial',toBytes({...success,permission_denials:[{}]}),false],
  ['invalid permission denial type',toBytes({...success,permission_denials:null}),false],
  ['contradictory error field',toBytes({...success,error:'synthetic error'}),false],
  ['contradictory status',toBytes({...success,status:'error'}),false],
  ['invalid result type',toBytes({...success,result:17}),false],
  ['unpaired surrogate',toBytes({...success,result:'\ud800'}),false],
  ['error status',toBytes({...success,subtype:'error'}),false],
  ['inconsistent is_error',toBytes({...success,is_error:true}),false],
  ['duplicate escaped key',Buffer.from('{"type":"result","\\u0074ype":"result","subtype":"success","is_error":false,"result":"ok"}'),false],
  ['trailing data',Buffer.from(JSON.stringify(success)+' {}'),false],
  ['malformed UTF-8',Buffer.from([0xff]),false],
  ['oversized',Buffer.alloc(65537,0x20),false],
  ['non-object',toBytes(null),false]
 ];
 for(const [name,bytes,expected] of cases){
  let accepted=true;try{parseOfficialManualResponse(bytes,65536);}catch{accepted=false;}
  assert.equal(accepted,expected,name+' manual parser');
  assert.equal(supportsObservedFraming(bytes),expected,name+' observation');
  if(bytes.length<=65536){const metadata=inspectResponseFraming(bytes);assert.equal(Object.hasOwn(metadata,'candidate'),false,name);
   assert.ok(!JSON.stringify(metadata).includes('INERT_PRIVATE_MARKER'),name+' disclosure');}
 }
});

test('contradictory observation cannot become persisted compatibility evidence',()=>{
 const base=realpathSync(tmpdir()),root=mkdtempSync(join(base,'dco-final-')),db=new ManualAttemptRecord(root,'create');
 const resourceDigest='a'.repeat(64),executableDigest='b'.repeat(64);
 const commit=(bytes:Buffer,slot:string)=>{
  const binding={taskDigest:slot.repeat(64),resourceDigest,grantDigest:'c'.repeat(64),authorizationDigest:randomUUID().replaceAll('-','').repeat(2),
   allocationDigest:randomUUID().replaceAll('-','').repeat(2),purpose:'observation' as const,executableDigest,attemptId:randomUUID()};
  const resultDigest=createHash('sha256').update(bytes).digest('hex');
  db.begin(binding);
  db.observe(binding,resultDigest,'observed',supportsObservedFraming(bytes)?'object':'invalid');
  return resultDigest;
 };
 try{
  const bad=commit(toBytes({...success,permission_denials:[{}]}),'1');
  assert.equal(db.hasObservedFraming(resourceDigest,executableDigest,bad),false);
  const good=commit(toBytes(success),'2');
  assert.equal(db.hasObservedFraming(resourceDigest,executableDigest,good),true);
  assert.ok(db.snapshot().every(row=>row.usage==='unknown'&&row.billing==='unknown'&&row.reservation==='retained'));
 }finally{
  db.close();const actual=realpathSync(root),inside=relative(base,actual);
  if(!inside||inside==='..'||inside.startsWith('..'+sep)||isAbsolute(inside)||!inside.startsWith('dco-final-'))throw Error('unsafe test cleanup');
  rmSync(actual,{recursive:true});
 }
});
