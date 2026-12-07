import {spawnSync} from 'node:child_process';
import {createManualDshComponents} from '../src/dsh/manual-host.ts';
import {createManagedDcoToolPlugin} from '../src/dsh/managed-tool.ts';
import {loadFixedManualHost} from '../src/consult/manual-host.ts';
import {issueOfficialManualCapability} from '../src/providers/manual-process.ts';
import {createOfficialManualBackend} from '../src/providers/manual-backend.ts';
import {OfflineController} from '../src/run.ts';
import {fixture} from '../fixtures/synthetic.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import {runInertManualProcess,runOfficialManualProcess,REAL_MANUAL_ENABLED} from '../src/providers/manual-process.ts';
import {ManualAttemptRecord} from '../src/consult/manual-record.ts';
import {parseOfficialManualResponse} from '../src/providers/manual-response.ts';

const binding=()=>({taskDigest:'a'.repeat(64),resourceDigest:'b'.repeat(64),grantDigest:'c'.repeat(64),attemptId:randomUUID()});
function temporary(){
 const parent=realpathSync(tmpdir()),root=mkdtempSync(join(parent,'dco-mvp-'));
 return {root,cleanup(){const actual=realpathSync(root),inside=relative(parent,actual);
  if(!inside||inside==='..'||inside.startsWith('..'+sep)||isAbsolute(inside)||!inside.startsWith('dco-mvp-'))throw Error('unsafe temporary cleanup');
  rmSync(actual,{recursive:true});}};
}
test('official entry is disabled for forged capability before process creation',async()=>{
 assert.equal(REAL_MANUAL_ENABLED,false);
 await assert.rejects(()=>runOfficialManualProcess({}),/disabled/);
});
test('shared launch performs one fixed inert subprocess with bounded capture',async()=>{
 const r=await runInertManualProcess('fixture text');
 assert.equal(r.evidence.localClosure,'observed');assert.equal(r.evidence.executionExit,'successful');
 assert.equal(r.evidence.remote,'unknown');assert.equal(r.evidence.usage,'unknown');
 const out=r.inspect();assert.match(out.stdout.toString(),/fixture text/);
 assert.throws(()=>r.inspect());out.stdout.fill(0);out.stderr.fill(0);
});
test('shared launch fences timed out and cancelled fixture results',async()=>{
 const timed=await runInertManualProcess('fixture','hang',undefined,200);
 assert.equal(timed.evidence.reason,'timeout');assert.throws(()=>timed.inspect());
 const a=new AbortController();const pending=runInertManualProcess('fixture','hang',a.signal);
 setTimeout(()=>a.abort(),100);const r=await pending;assert.equal(r.evidence.reason,'cancelled');assert.throws(()=>r.inspect());
});
test('committed intent retains the exact attempt and denies redispatch across restart',()=>{
 const t=temporary(),b=binding();try{
  let db=new ManualAttemptRecord(t.root,'create');db.begin(b);db.close();
  const child=spawnSync(process.execPath,['--no-warnings','tests/fixtures/manual-record-restart.cjs',t.root],{shell:false,encoding:'utf8',timeout:5000,env:{SystemRoot:process.env.SystemRoot??'C:\\Windows',WINDIR:process.env.WINDIR??'C:\\Windows'}});
  assert.equal(child.status,0);assert.equal(child.stdout,'DUPLICATE_DENIED');
  db=new ManualAttemptRecord(t.root,'open');const before=db.snapshot();
  assert.equal(before.length,1);assert.equal(before[0].state,'intent');assert.equal(before[0].usage,'unknown');assert.equal(before[0].reservation,'retained');
  assert.throws(()=>db.begin(b));assert.throws(()=>db.begin({...binding(),taskDigest:'d'.repeat(64)}));
  assert.throws(()=>db.observe({...b,grantDigest:'e'.repeat(64)},null));assert.deepEqual(db.snapshot(),before);
  db.observe(b,'f'.repeat(64));assert.equal(db.snapshot()[0].state,'observed');db.close();
  db=new ManualAttemptRecord(t.root,'open');assert.equal(db.snapshot()[0].result_digest,'f'.repeat(64));
  assert.throws(()=>db.begin(binding()));db.close();
 }finally{t.cleanup();}
});
test('invalid binding fails before intent and no subprocess runs',async()=>{
 const t=temporary();try{const db=new ManualAttemptRecord(t.root,'create');let launches=0;
  try{db.begin({...binding(),resourceDigest:'invalid'});launches++;}catch{}
  assert.equal(launches,0);assert.equal(db.snapshot().length,0);db.close();
 }finally{t.cleanup();}
});


test('official result boundary does not require synthetic stop fields or infer billing',()=>{
 const payload=JSON.stringify({type:'result',subtype:'success',is_error:false,result:'public candidate',total_cost_usd:1.25,usage:{input_tokens:4}});
 const parsed=parseOfficialManualResponse(Buffer.from(payload),4096);
 assert.equal(parsed.candidate,'public candidate');assert.equal(parsed.compatibility,'unverified');
 assert.equal(parsed.usage,'unknown');assert.equal(parsed.billing,'unknown');assert.equal(parsed.remote,'unknown');
 for(const text of [
  '{"type":"result","type":"result","subtype":"success","is_error":false,"result":"x"}',
  '{"type":"result","subtype":"error","is_error":false,"result":"x"}',
  '{"type":"result","subtype":"success","is_error":true,"result":"x"}',
  '{"type":"result","subtype":"success","is_error":false,"result":"x","permission_denials":[{}]}',
  '{"type":"result","subtype":"success","is_error":false,"result":"x","error":"bad"}'
 ])assert.throws(()=>parseOfficialManualResponse(Buffer.from(text),4096));
 assert.throws(()=>parseOfficialManualResponse(Buffer.from([0xff]),4096));
});


test('forged real backend and disabled host cannot bypass synthetic core',()=>{
 assert.throws(()=>loadFixedManualHost(),/manual host denied/);
 assert.throws(()=>issueOfficialManualCapability(),/disabled/);
 assert.throws(()=>createOfficialManualBackend(),/disabled/);
 assert.throws(()=>createManualDshComponents({},()=>{}),/disabled/);
 const f=fixture();
 f.options.host={...f.options.host,provider:'official-claude-code',adapterVersion:'official-cli-2.1.334',classification:'public-safe',audience:'approved'};
 f.options.grant={...f.options.grant,provider:'official-claude-code',adapterVersion:'official-cli-2.1.334',ownerDomain:'organization',classification:'public-safe',audience:'approved'};
 f.options.capability={...f.options.capability,provider:'official-claude-code',adapterVersion:'official-cli-2.1.334',mockOnly:false};
 assert.throws(()=>new OfflineController({...f.options,trustedBackend:{start(){throw Error('must never start');}}}),/trusted official capability/);
});

test('missing host authority returns bounded status before any backend dispatch',async()=>{
 let calls=0,tool:any;
 const managed=createManagedDcoToolPlugin({safeFailures:true,startManaged(){calls++;}},(x:any)=>x,()=>undefined);
 managed.apply({tools:{register:(x:any)=>{tool=x;}}});
 const session={},agent={session},exec={agent,signal:new AbortController().signal,token:Symbol('test')};
 assert.deepEqual(await tool.execute({request:'{}'},exec),{ready:false});
 assert.deepEqual(JSON.parse(tool.finalizeContent(exec,{isError:false})[0].text),{status:'unavailable',accepted:false});
 assert.equal(calls,0);managed.dispose();
});
