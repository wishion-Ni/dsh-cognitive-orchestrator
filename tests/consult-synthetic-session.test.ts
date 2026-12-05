import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {digest,type TaskPacket} from '../src/contracts.ts';
import {SyntheticConsultSession,syntheticPacketDigest,type SyntheticSessionGrant} from '../src/consult/synthetic-session.ts';
import {ConsultLedger,consultBindingDigest} from '../src/consult/ledger.ts';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {SyntheticReleaseAuthority} from '../src/dsh/release.ts';
import {executeFixtureAttempt,fixtureBindingData} from '../src/consult/claude-cli.ts';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';

function fixture(){
  const now=Date.now();
  const grant:SyntheticSessionGrant={id:'grant',resource:'inert-resource',authority:'synthetic-authority',purpose:'offline-test',
    classification:'public-synthetic',scope:'P0-no-tools',recipient:'synthetic-coordinator',agent:'synthetic-agent',session:'scripted-session',envelope:'synthetic-echo-only',
    generation:1,expiresAt:now+60000,revoked:false,capacity:2,maxTasks:2,overlap:true,bootstrapManifestDigest:null,retained:[]};
  const evidence=['authority','configuration','economic','route','disclosure'].map(kind=>({kind,source:'fixture-source',provenance:'hand-authored',
    resource:grant.resource,purpose:grant.purpose,observedAt:now-1000,expiresAt:now+60000,status:'current' as const,complete:true,invalidated:false}));
  const packet=(taskId:string,text:string):TaskPacket=>({taskId,baseline:'fixture-base',logicalId:'logical-'+taskId,attemptId:randomUUID(),
    resourceId:grant.resource,provider:'synthetic-process',adapterVersion:'synthetic-v1',grantId:grant.id,inputHashes:{input:digest(text)},
    inputContents:{input:text},reviewTarget:null,reviewContent:null,effectiveScope:[],deadline:new Date(now+60000).toISOString(),
    request:{mode:'consult',objective:'synthetic objective',bottleneck:'synthetic question',facts:[],inputRefs:['input'],requestedScope:[],acceptanceCriteria:['echo']}});
  const one=packet('one','first synthetic input'),two=packet('two','second synthetic input');
  const entries={one:{packetDigest:syntheticPacketDigest(one),input:one.inputContents.input,distinctness:'distinct-one'},
    two:{packetDigest:syntheticPacketDigest(two),input:two.inputContents.input,distinctness:'distinct-two'}};
  return {grant,evidence,one,two,entries};
}
function root(){return realpathSync(mkdtempSync(join(tmpdir(),'dco-r15-')));}
function cleanup(path:string){const parent=realpathSync(tmpdir());assert.equal(path.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(path.slice(parent.length+1),/^dco-r15-[A-Za-z0-9]+$/);rmSync(path,{recursive:true,force:true});}
function scriptedHost(grant:SyntheticSessionGrant,packet:TaskPacket){
  const session={id:grant.session,snapshotEvents:()=>[]},agent={id:grant.agent,session},token=Symbol('fixture-release'),signal=new AbortController().signal;
  const binding={taskId:packet.taskId,classification:'synthetic',grantId:grant.id,generation:grant.generation};
  const authority=new SyntheticReleaseAuthority({agent,session,task:packet.taskId,route:{provider:'dco-scripted',model:'synthetic'},cwd:'synthetic-cwd',
    config:'synthetic-config',readCwd:()=> 'synthetic-cwd',readConfig:()=> 'synthetic-config',now:()=>Date.now(),releaseExpires:grant.expiresAt,
    executionExpires:grant.expiresAt,classification:'synthetic',expectedBinding:binding,allowedTargets:['session-history','result-observer','coordinator']});
  authority.admit({agent,session,token,task:packet.taskId,signal});authority.claimDispatch({agent,session,token,signal});
  return {authority,agent,session,token};
}

test('one synthetic session performs two distinct durable consultations with one-shot exact release',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  const firstHost=scriptedHost(x.grant,x.one),secondHost=scriptedHost(x.grant,x.two);
  try{
    const first=await runtime.consult(x.one);assert.equal(first.status,'usable_synthetic');
    assert.equal('content' in first,false);assert.equal(JSON.parse(runtime.releaseToScriptedHost(first.attempt,x.one,firstHost).json).text,x.one.inputContents.input);
    assert.throws(()=>runtime.releaseToScriptedHost(first.attempt,x.one,firstHost),/denied/);
    const second=await runtime.consult(x.two);assert.equal(second.status,'usable_synthetic');
    assert.equal(JSON.parse(runtime.releaseToScriptedHost(second.attempt,x.two,secondHost).json).text,x.two.inputContents.input);
    const s=runtime.state();assert.equal(s.attempts.length,2);assert.equal(s.releases.length,2);
    for(const a of s.attempts){assert.equal(a.allocation,1);assert.equal(a.remote,'unknown');assert.equal(a.effects,'unknown');assert.equal(a.usage,'unknown');assert.equal(a.billing,'unknown');}
  }finally{firstHost.authority.dispose();secondHost.authority.dispose();runtime.close();cleanup(path);}
});

test('synthetic DSH finalizer releases exact bound result only after durable release',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  const host=scriptedHost(x.grant,x.one);
  try{
    const result=await runtime.consult(x.one);assert.equal(result.status,'usable_synthetic');assert.equal('content' in result,false);
    assert.equal(host.authority.receipts().length,0);assert.equal(runtime.state().releases.length,0);
    const released=runtime.releaseToScriptedHost(result.attempt,x.one,host),parsed=JSON.parse(released.json);
    assert.equal(parsed.text,x.one.inputContents.input);assert.equal(parsed.attemptId,x.one.attemptId);
    assert.equal(released.receipt.attemptId,x.one.attemptId);assert.equal(runtime.state().releases.length,1);
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host),/denied/);
  }finally{host.authority.dispose();runtime.close();cleanup(path);}
});

test('wrong host, changed packet and revoked release authority do not disclose or record a release',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  const host=scriptedHost(x.grant,x.one);
  try{
    const result=await runtime.consult(x.one);const changed=structuredClone(x.one);changed.logicalId='forged';
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,changed,host),/denied/);
    const other={...host,session:{...host.session,id:'other'}};
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,other),/denied/);
    host.authority.revokeRelease();assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host));
    assert.equal(host.authority.receipts().length,0);assert.equal(runtime.state().releases.length,0);
  }finally{host.authority.dispose();runtime.close();cleanup(path);}
});

test('expiration between synthetic process completion and release denies disclosure',async()=>{
  const x=fixture(),path=root();const expires=Date.now()+1600;for(const e of x.evidence)e.expiresAt=expires;
  const runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries),host=scriptedHost(x.grant,x.one);
  try{
    const result=await runtime.consult(x.one);assert.equal(result.status,'usable_synthetic');
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,expires-Date.now()+25)));
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host),/evidence/);
    assert.equal(host.authority.receipts().length,0);assert.equal(runtime.state().releases.length,0);
  }finally{host.authority.dispose();runtime.close();cleanup(path);}
});

test('unknown remote work needs overlap authority even for a distinct task',async()=>{
  const x=fixture(),path=root();x.grant.overlap=false;
  const runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{assert.equal((await runtime.consult(x.one)).status,'usable_synthetic');await assert.rejects(()=>runtime.consult(x.two),/overlap denied/);
    assert.equal(runtime.state().attempts.length,1);assert.equal(runtime.state().attempts[0].allocation,1);}
  finally{runtime.close();cleanup(path);}
});

test('retained allocations count against cumulative capacity',async()=>{
  const x=fixture(),path=root();x.grant.maxTasks=3;
  const third=structuredClone(x.one);third.taskId='three';third.logicalId='logical-three';third.attemptId=randomUUID();
  third.inputContents.input='third synthetic input';third.inputHashes.input=digest(third.inputContents.input);
  const entries={...x.entries,three:{packetDigest:syntheticPacketDigest(third),input:third.inputContents.input,distinctness:'distinct-three'}};
  const runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,entries);
  try{assert.equal((await runtime.consult(x.one)).status,'usable_synthetic');assert.equal((await runtime.consult(x.two)).status,'usable_synthetic');
    await assert.rejects(()=>runtime.consult(third),/capacity unavailable/);
    assert.equal(runtime.state().attempts.reduce((n:number,a:any)=>n+a.allocation,0),2);}
  finally{runtime.close();cleanup(path);}
});

test('a new synthetic grant must bind exact prior retained reservations',async()=>{
  const x=fixture(),path=root();let runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{
    const first=await runtime.consult(x.one);runtime.close();
    const next=structuredClone(x.grant);next.id='next-grant';next.generation=2;
    const second=structuredClone(x.two);second.grantId=next.id;
    const entries={...x.entries,two:{...x.entries.two,packetDigest:syntheticPacketDigest(second)}};
    assert.throws(()=>new SyntheticConsultSession(path,'resume',next,x.evidence,entries),/retained binding/);
    next.retained=[{attempt:first.attempt,allocation:1}];
    runtime=new SyntheticConsultSession(path,'resume',next,x.evidence,entries);
    const result=await runtime.consult(second);assert.equal(result.status,'usable_synthetic');
    assert.equal(runtime.state().attempts.reduce((n:number,a:any)=>n+a.allocation,0),2);
  }finally{runtime.close();cleanup(path);}
});

test('grant expansion, invalid evidence and forged packet are denied',async()=>{
  const x=fixture();
  for(const change of ['cached','failed','contradictory','incomplete','over-hour','expired','resource','extra']){
    const path=root(),g=structuredClone(x.grant),e=structuredClone(x.evidence);
    if(change==='cached')e[0].status='cached' as never;
    if(change==='failed')e[0].status='failed' as never;
    if(change==='contradictory')e[0].status='contradictory' as never;
    if(change==='incomplete')e[0].complete=false;
    if(change==='over-hour')e[0].expiresAt=e[0].observedAt+3600001;
    if(change==='expired')e[0].expiresAt=Date.now()-1;
    if(change==='resource')e[0].resource='other' as never;
    if(change==='extra')(g as any).executable='claude';
    try{assert.throws(()=>new SyntheticConsultSession(path,'create',g,e,x.entries));}finally{cleanup(path);}
  }
  const path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{const forged=structuredClone(x.one);forged.inputContents.input='changed';await assert.rejects(()=>runtime.consult(forged));assert.equal(runtime.state().attempts.length,0);}
  finally{runtime.close();cleanup(path);}
});

test('evidence invalidation fences an otherwise valid synthetic result',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries),host=scriptedHost(x.grant,x.one);
  try{const result=await runtime.consult(x.one);assert.equal(result.status,'usable_synthetic');runtime.invalidateEvidence('configuration');
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host),/evidence/);assert.equal(runtime.state().releases.length,0);}
  finally{host.authority.dispose();runtime.close();cleanup(path);}
});

test('duplicate and disguised retry are denied; revocation fences private result',async()=>{
  const x=fixture(),path=root();x.entries.two.distinctness=x.entries.one.distinctness;
  const runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  const host=scriptedHost(x.grant,x.one);
  try{
    const first=await runtime.consult(x.one);assert.equal(first.status,'usable_synthetic');
    await assert.rejects(()=>runtime.consult(x.one));
    await assert.rejects(()=>runtime.consult(x.two),/not distinct/);
    runtime.revoke();assert.throws(()=>runtime.releaseToScriptedHost(first.attempt,x.one,host));assert.equal(runtime.state().releases.length,0);
  }finally{host.authority.dispose();runtime.close();cleanup(path);}
});

test('revocation while the inert subprocess runs prevents a releasable result',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{
    const pending=runtime.consult(x.one);runtime.revoke();const result=await pending;
    assert.equal(result.status,'unknown');assert.equal('content' in result,false);
    const state=runtime.state();assert.equal(state.attempts.length,1);assert.equal(state.releases.length,0);
    assert.equal(state.attempts[0].allocation,1);assert.equal(state.attempts[0].remote,'unknown');
  }finally{runtime.close();cleanup(path);}
});

test('timeout, invalid UTF-8 and failed exit retain unknown reservations without output',async()=>{
  for(const mode of ['hang','invalid-utf8','exit-nonzero'] as const){
    const x=fixture(),path=root();const entries={...x.entries,one:{...x.entries.one,mode,deadlineMs:mode==='hang'?100:5000}};
    const runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,entries);
    try{const result=await runtime.consult(x.one);assert.equal(result.status,'unknown');assert.equal('content' in result,false);
      const s=runtime.state();assert.equal(s.attempts.length,1);assert.equal(s.attempts[0].outcome,'unknown');assert.equal(s.attempts[0].allocation,1);
      assert.equal(s.attempts[0].remote,'unknown');assert.equal(s.releases.length,0);}
    finally{runtime.close();cleanup(path);}
  }
});

test('synthetic bootstrap is quarantined and fences later launches across restart',async()=>{
  const x=fixture(),path=root();x.one.taskId='bootstrap-one';
  x.grant.bootstrapManifestDigest=syntheticPacketDigest(x.one);
  const entries={'bootstrap-one':{...x.entries.one,packetDigest:syntheticPacketDigest(x.one),mode:'invalid-utf8' as const},two:x.entries.two};
  let runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,entries);
  try{
    const result=await runtime.bootstrap(x.one);assert.equal(result.status,'quarantined_synthetic_bootstrap');
    assert.equal('content' in result,false);assert.equal(runtime.state().attempts[0].outcome,'unknown');
    const privateBytes=runtime.inspectSyntheticBootstrap(result.attempt,x.one);assert.ok(privateBytes.length>0);
    assert.throws(()=>new TextDecoder('utf-8',{fatal:true}).decode(privateBytes));privateBytes.fill(0);
    assert.throws(()=>runtime.inspectSyntheticBootstrap(result.attempt,x.one),/denied/);
    await assert.rejects(()=>runtime.consult(x.two),/bootstrap fences/);runtime.close();
    runtime=new SyntheticConsultSession(path,'resume',x.grant,x.evidence,entries);
    await assert.rejects(()=>runtime.consult(x.two),/bootstrap fences/);
  }finally{runtime.close();cleanup(path);}
});

test('synthetic migration preserves history and reservations, survives restart and rejects replay',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{
    const first=await runtime.consult(x.one);assert.equal(first.status,'usable_synthetic');runtime.close();
    const options={rootBinding:createHash('sha256').update('synthetic-session-root').digest('hex'),capacity:2,authorize:()=>true};
    let ledger=new ConsultLedger(path,'resume',options);
    const before=ledger.snapshot(),beforeDigest=consultBindingDigest(before);
    assert.throws(()=>ledger.migrateSynthetic('0'.repeat(64),['synthetic:incident']),/denied/);
    ledger.migrateSynthetic(beforeDigest,['synthetic:incident','synthetic:human-observation']);
    const after=ledger.snapshot();assert.equal(after.version,2);assert.deepEqual(after.migration.source,before);
    assert.deepEqual(after.attempts,before.attempts);assert.equal(after.attempts[0].allocation,1);
    assert.throws(()=>ledger.migrateSynthetic(beforeDigest,['synthetic:incident']),/denied/);
    ledger.close();ledger=new ConsultLedger(path,'resume',options);
    try{assert.deepEqual(ledger.snapshot(),after);}finally{ledger.close();}
  }finally{runtime.close();cleanup(path);}
});

test('migration retains an independently constructed unknown historical attempt and rejects a foreign root',async()=>{
  const x=fixture(),path=root(),entries={...x.entries,one:{...x.entries.one,mode:'invalid-utf8' as const}};
  const runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,entries);
  try{
    const result=await runtime.consult(x.one);assert.equal(result.status,'unknown');runtime.close();
    const binding=createHash('sha256').update('synthetic-session-root').digest('hex');
    assert.throws(()=>new ConsultLedger(path,'resume',{rootBinding:'0'.repeat(64),capacity:2,authorize:()=>true}),/binding/);
    const ledger=new ConsultLedger(path,'resume',{rootBinding:binding,capacity:2,authorize:()=>true});
    try{
      const before=ledger.snapshot();assert.equal(before.attempts[0].launchConsumed,true);assert.equal(before.attempts[0].outcome,'unknown');
      ledger.migrateSynthetic(consultBindingDigest(before),['synthetic:incident','synthetic:human-observation']);
      const after=ledger.snapshot();assert.deepEqual(after.attempts,before.attempts);assert.equal(after.attempts[0].allocation,1);
      for(const key of ['remote','effects','usage','billing'])assert.equal(after.attempts[0][key],'unknown');
    }finally{ledger.close();}
  }finally{runtime.close();cleanup(path);}
});

test('failed migration transaction keeps version one; recomputed checksum cannot hide altered history',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{
    await runtime.consult(x.one);runtime.close();
    const options={rootBinding:createHash('sha256').update('synthetic-session-root').digest('hex'),capacity:2,authorize:()=>true};
    let ledger=new ConsultLedger(path,'resume',options),db=new DatabaseSync(join(path,'consult.sqlite'));
    const before=ledger.snapshot(),expected=consultBindingDigest(before);
    db.exec("CREATE TRIGGER fail_migration BEFORE UPDATE ON state BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
    assert.throws(()=>ledger.migrateSynthetic(expected,['synthetic:incident']));
    assert.equal(ledger.snapshot().version,1);db.exec('DROP TRIGGER fail_migration');db.close();ledger.close();
    ledger=new ConsultLedger(path,'resume',options);ledger.migrateSynthetic(expected,['synthetic:incident']);ledger.close();
    db=new DatabaseSync(join(path,'consult.sqlite'));const row=db.prepare('SELECT payload FROM state WHERE id=1').get() as any;
    const corrupt=JSON.parse(row.payload);corrupt.attempts[0].remote='none';const payload=JSON.stringify(corrupt);
    db.prepare('UPDATE state SET payload=?, checksum=? WHERE id=1').run(payload,createHash('sha256').update(payload).digest('hex'));db.close();
    assert.throws(()=>new ConsultLedger(path,'resume',options),/migration integrity/);
  }finally{runtime.close();cleanup(path);}
});

test('an interrupted synthetic migration rolls back before restart',async()=>{
  const path=root(),options={rootBinding:createHash('sha256').update('synthetic-session-root').digest('hex'),capacity:2,authorize:()=>true};
  const ledger=new ConsultLedger(path,'create',options),before=ledger.snapshot();ledger.close();
  const db=new DatabaseSync(join(path,'consult.sqlite'));
  db.exec('CREATE TRIGGER slow_migration AFTER UPDATE ON state BEGIN SELECT sum(x) FROM (WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x<20000000) SELECT x FROM c); END');db.close();
  const child=childProcess.spawn(process.execPath,['--no-warnings',join(process.cwd(),'tests','consult-migration-interrupt-child.cjs'),path,consultBindingDigest(before)],{stdio:['ignore','pipe','pipe'],windowsHide:true});
  let killed=false,ready=false,errors='';child.stdout.on('data',chunk=>{if(String(chunk).includes('ready'))ready=true;});
  child.stderr.on('data',chunk=>{errors+=String(chunk);});
  try{
    const exited=new Promise<void>((resolve,reject)=>{child.once('error',reject);child.once('exit',()=>resolve());});
    const timer=setInterval(()=>{if(ready&&existsSync(join(path,'consult.sqlite-journal'))&&!killed){killed=true;child.kill();}},5);
    const deadline=setTimeout(()=>{if(!killed)child.kill();},10000);
    try{await exited;}finally{clearInterval(timer);clearTimeout(deadline);}
    assert.equal(killed,true,'migration transaction was not observed: '+errors);
    const resumed=new ConsultLedger(path,'resume',options);try{assert.deepEqual(resumed.snapshot(),before);}finally{resumed.close();}
  }finally{if(child.exitCode===null&&child.signalCode===null)child.kill();cleanup(path);}
});

test('loss of authority immediately after one-shot authorization cannot launch or refund',async()=>{
  const path=root(),id=randomUUID(),input='synthetic pre-spawn denial';
  const originalNow=Date.now;let now=originalNow(),checks=0;const expires=now+5000;
  const ledger=new ConsultLedger(path,'create',{rootBinding:createHash('sha256').update('synthetic-session-root').digest('hex'),capacity:1,
    authorize:(_binding,action)=>{if(action==='launch'&&++checks===3)now=expires;return true;}});
  const binding={taskId:'pre-spawn',inputDigest:createHash('sha256').update(input).digest('hex'),artifactDigest:null,resource:'inert-resource',
    authorityGeneration:1,...fixtureBindingData('normal'),model:'inert-model',disclosureDigest:'0'.repeat(64),recipient:'synthetic-coordinator',
    baseline:'synthetic',worktree:'inert-worktree',reviewOf:null};
  let calls=0;const original=childProcess.spawn;
  try{
    (childProcess as any).spawn=(...args:any[])=>{calls++;return (original as any)(...args);};syncBuiltinESMExports();
    Date.now=()=>now;
    await assert.rejects(()=>executeFixtureAttempt(ledger,binding,input,{notAfter:expires},undefined,id),/expired/);
    assert.equal(calls,0);assert.equal(ledger.snapshot().attempts[0].phase,'authorized');assert.equal(ledger.snapshot().attempts[0].allocation,1);
  }finally{Date.now=originalNow;(childProcess as any).spawn=original;syncBuiltinESMExports();ledger.close();}
  const resumed=new ConsultLedger(path,'resume',{rootBinding:createHash('sha256').update('synthetic-session-root').digest('hex'),capacity:1,authorize:()=>true});
  try{assert.equal(resumed.snapshot().attempts[0].phase,'unknown');assert.throws(()=>resumed.begin({...binding,taskId:'other'},1));}
  finally{resumed.close();cleanup(path);}
});
