import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {digest,type TaskPacket} from '../src/contracts.ts';
import {SyntheticConsultSession,syntheticPacketDigest,syntheticAuthorityDecision,syntheticRecoveryDecision,type SyntheticSessionGrant} from '../src/consult/synthetic-session.ts';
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
    generation:1,expiresAt:now+60000,revoked:false,capacity:2,maxTasks:2,overlap:true,bootstrapManifestDigest:null,retained:[],allowedTargets:['coordinator','result-observer','session-history']};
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
async function nextClockTick(){
  const before=Date.now(),deadline=performance.now()+2000;
  while(Date.now()<=before){if(performance.now()>=deadline)throw Error('synthetic test clock did not advance');await new Promise(resolve=>setTimeout(resolve,2));}
}
function cleanup(path:string){const parent=realpathSync(tmpdir());assert.equal(path.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(path.slice(parent.length+1),/^dco-r15-[A-Za-z0-9]+$/);rmSync(path,{recursive:true,force:true});}
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const reference=(id:string,record:string)=>({id,record,digest:sha(record)});
const refs=()=>[reference('synthetic:incident','synthetic incident record'),reference('synthetic:observation','synthetic observation record')];
function legacyState(path:string,capacity=2){
  const options={rootBinding:sha('synthetic-session-root'),capacity,authorize:()=>true};
  const ledger=new ConsultLedger(path,'create',options),id=randomUUID(),input='legacy synthetic input';
  const binding={taskId:'legacy',inputDigest:sha(input),artifactDigest:null,resource:'inert-resource',authorityGeneration:1,
    ...fixtureBindingData('normal'),model:'inert-model',disclosureDigest:sha('legacy-private-approval'),recipient:'inert-host',
    baseline:'legacy-baseline',worktree:'inert-worktree',reviewOf:null};
  ledger.begin(binding,1,id);const permit=ledger.authorizeLaunch(id,binding);ledger.consumeLaunch(permit);
  ledger.observe(id,{localClosure:'observed',outcome:'unknown',resultDigest:null,spawnObserved:true,exitObserved:true,closeObserved:true,
    exitCode:0,signal:null,reason:'closed'});
  return {ledger,id,options,binding,input};
}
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
    const durable=runtime.state().releases[0];
    assert.equal(durable.resultDigest,sha(x.one.inputContents.input));assert.equal(durable.publicationDigest,sha(released.json));
    assert.equal(durable.bytes,Buffer.byteLength(released.json));assert.equal(durable.publicationId,released.receipt.publicationId);
    assert.equal(durable.publicationDigest,released.receipt.sha256);assert.equal(durable.session,released.receipt.sessionId);
    assert.equal(durable.grantId,released.receipt.grantId);assert.equal(durable.generation,released.receipt.coreGeneration);
    assert.equal(durable.grantDigest,runtime.state().events.find((e:any)=>e.type==='synthetic_authority').grantDigest);
    assert.equal(durable.logicalId,released.receipt.logicalId);assert.equal(durable.agent,x.grant.agent);assert.equal(durable.envelope,x.grant.envelope);
    assert.deepEqual(durable.allowedTargets,[...x.grant.allowedTargets].sort());assert.equal(durable.scopeDigest,released.receipt.scopeDigest);
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host),/denied/);
  }finally{host.authority.dispose();runtime.close();cleanup(path);}
});

test('modified staged bytes or expanded handling scope never publish',async()=>{
  for(const variant of ['bytes','scope'] as const){
    const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
    const host=scriptedHost(x.grant,x.one);
    try{
      const result=await runtime.consult(x.one);
      if(variant==='bytes'){
        const original=host.authority.stage.bind(host.authority);
        (host.authority as any).stage=(args:any)=>original({...args,json:args.json.replace('first synthetic input','altered synthetic input')});
      }else{
        host.authority.dispose();
        const signal=new AbortController().signal,binding={taskId:x.one.taskId,classification:'synthetic',grantId:x.grant.id,generation:x.grant.generation};
        host.authority=new SyntheticReleaseAuthority({agent:host.agent,session:host.session,task:x.one.taskId,route:{provider:'dco-scripted',model:'synthetic'},
          cwd:'synthetic-cwd',config:'synthetic-config',readCwd:()=> 'synthetic-cwd',readConfig:()=> 'synthetic-config',now:()=>Date.now(),
          releaseExpires:x.grant.expiresAt,executionExpires:x.grant.expiresAt,classification:'synthetic',expectedBinding:binding,
          allowedTargets:['session-history','result-observer','coordinator','test-observer']});
        host.authority.admit({agent:host.agent,session:host.session,token:host.token,task:x.one.taskId,signal});
        host.authority.claimDispatch({agent:host.agent,session:host.session,token:host.token,signal});
      }
      assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host),/invalidated/);
      assert.equal(runtime.state().releases.length,0);assert.equal(host.authority.receipts().length,0);
      assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host),/denied/);
    }finally{host.authority.dispose();runtime.close();cleanup(path);}
  }
});

test('publication persistence failure prevents output and cannot be replayed after restart',async()=>{
  const x=fixture(),path=root();let runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries),db=new DatabaseSync(join(path,'consult.sqlite'));
  const host=scriptedHost(x.grant,x.one);
  try{
    const result=await runtime.consult(x.one);
    db.exec(`CREATE TRIGGER fail_publication BEFORE UPDATE ON state WHEN NEW.payload LIKE '%synthetic_publication_authorized%' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END`);
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host));assert.equal(host.authority.receipts().length,0);
    assert.equal(runtime.state().releases.length,0);assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host));
    db.exec('DROP TRIGGER fail_publication');db.close();runtime.close();
    assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,x.entries),/uncertain synthetic session/);
    const read=new ConsultLedger(path,'resume',{rootBinding:sha('synthetic-session-root'),capacity:2,authorize:()=>true});
    try{assert.equal(read.snapshot().releases.length,0);}finally{read.close();}
  }finally{try{db.close();}catch{}host.authority.dispose();runtime.close();cleanup(path);}
});

test('an ambiguous committed publication authorization cannot be delivered twice',async()=>{
  const x=fixture(),path=root();let runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  const host=scriptedHost(x.grant,x.one),original=DatabaseSync.prototype.exec;let injected=false;
  try{
    const result=await runtime.consult(x.one);
    DatabaseSync.prototype.exec=function(sql:string){
      const value=original.call(this,sql);
      if(sql==='COMMIT'&&!injected){injected=true;throw Error('synthetic uncertain commit');}
      return value;
    };
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host),/uncertain commit/);
    DatabaseSync.prototype.exec=original;
    assert.equal(injected,true);assert.equal(host.authority.receipts().length,0);assert.equal(runtime.state().releases.length,1);
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host));
    runtime.close();assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,x.entries),/uncertain synthetic session/);
    const read=new ConsultLedger(path,'resume',{rootBinding:sha('synthetic-session-root'),capacity:2,authorize:()=>true});
    try{assert.equal(read.snapshot().releases.length,1);}finally{read.close();}
  }finally{DatabaseSync.prototype.exec=original;host.authority.dispose();runtime.close();cleanup(path);}
});

test('expiry after durable authorization prevents delivery and consumes that publication',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  const host=scriptedHost(x.grant,x.one),originalExec=DatabaseSync.prototype.exec,originalNow=Date.now;let now=originalNow(),advanced=false;
  try{
    const result=await runtime.consult(x.one);Date.now=()=>now;
    DatabaseSync.prototype.exec=function(sql:string){
      const value=originalExec.call(this,sql);
      if(sql==='COMMIT'&&!advanced){advanced=true;now=x.grant.expiresAt+1;}
      return value;
    };
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host),/invalidated|expired/);
    DatabaseSync.prototype.exec=originalExec;Date.now=originalNow;
    assert.equal(advanced,true);assert.equal(runtime.state().releases.length,1);assert.equal(host.authority.receipts().length,0);
    assert.throws(()=>runtime.releaseToScriptedHost(result.attempt,x.one,host));
  }finally{DatabaseSync.prototype.exec=originalExec;Date.now=originalNow;host.authority.dispose();runtime.close();cleanup(path);}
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
    runtime=new SyntheticConsultSession(path,'resume',next,x.evidence,entries,syntheticAuthorityDecision(next,x.evidence,1));
    const result=await runtime.consult(second);assert.equal(result.status,'usable_synthetic');
    assert.equal(runtime.state().attempts.reduce((n:number,a:any)=>n+a.allocation,0),2);
  }finally{runtime.close();cleanup(path);}
});

test('revocation before any attempt survives close and rejects original grant',()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{runtime.revoke();runtime.close();assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,x.entries),/invalidated/);}
  finally{runtime.close();cleanup(path);}
});

test('revocation and evidence invalidation cannot be replayed after restart',async()=>{
  for(const operation of ['revoke','invalidate'] as const){
    const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
    try{await runtime.consult(x.one);if(operation==='revoke')runtime.revoke();else runtime.invalidateEvidence('configuration');
      runtime.close();assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,x.entries),/invalidated/);}
    finally{runtime.close();cleanup(path);}
  }
});

test('failed or ambiguous revocation and invalidation retain a restart fence until trusted recovery',async()=>{
  for(const operation of ['revoke','invalidate'] as const)for(const failure of ['rollback','ambiguous'] as const){
    const x=fixture(),path=root();let runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
    const db=new DatabaseSync(join(path,'consult.sqlite')),originalExec=DatabaseSync.prototype.exec;let priorAttempt:string|undefined,injected=false,commits=0;
    try{
      if(operation==='invalidate'){priorAttempt=(await runtime.consult(x.one)).attempt;}
      const fence=runtime.state().ordinary.fence;assert.ok(fence?.id);
      if(failure==='rollback'){
        const marker=operation==='revoke'?'synthetic_authority_revoked':'synthetic_evidence_invalidated';
        db.exec(`CREATE TRIGGER fail_invalidation BEFORE UPDATE ON state WHEN NEW.payload LIKE '%"type":"${marker}"%' BEGIN SELECT RAISE(ABORT,'synthetic rollback'); END`);
      }else{
        DatabaseSync.prototype.exec=function(sql:string){const value=originalExec.call(this,sql);
          if(sql==='COMMIT'&&++commits===2&&!injected){injected=true;throw Error('synthetic uncertain commit');}return value;};
      }
      assert.throws(()=>operation==='revoke'?runtime.revoke():runtime.invalidateEvidence('configuration'));
      DatabaseSync.prototype.exec=originalExec;
      const after=runtime.state();
      if(failure==='rollback'){
        assert.equal(after.ordinary.authority.revoked,false);assert.equal(after.ordinary.invalidations.length,0);
        assert.ok(after.ordinary.fence.pending?.id);assert.ok(Number.isSafeInteger(after.ordinary.fence.pending.at));
        assert.equal(after.events.findLast((e:any)=>e.type==='synthetic_invalidation_intent').eventId,after.ordinary.fence.pending.id);
        db.exec('DROP TRIGGER fail_invalidation');
      }else if(operation==='revoke'){
        assert.equal(after.ordinary.authority.revoked,true);
        const event=after.events.findLast((e:any)=>e.type==='synthetic_authority_revoked');
        assert.match(event.eventId,/^[a-f0-9-]{36}$/);assert.ok(Number.isSafeInteger(event.at));
      }else{
        assert.equal(after.ordinary.invalidations.length,1);
        const event=after.events.findLast((e:any)=>e.type==='synthetic_evidence_invalidated');
        assert.equal(event.eventId,after.ordinary.invalidations[0].eventId);
        assert.equal(event.at,after.ordinary.invalidations[0].invalidatedAt);
      }
      runtime.close();
      assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,x.entries),/uncertain synthetic session/);
      const next=structuredClone(x.grant);next.id='recovered-grant';next.generation=2;
      if(priorAttempt)next.retained=[{attempt:priorAttempt,allocation:1}];
      const packet=structuredClone(priorAttempt?x.two:x.one);packet.grantId=next.id;
      const entries={...x.entries,[packet.taskId]:{...x.entries[packet.taskId as 'one'|'two'],packetDigest:syntheticPacketDigest(packet)}};
      assert.throws(()=>new SyntheticConsultSession(path,'resume',next,x.evidence,entries,
        syntheticRecoveryDecision(next,x.evidence,1,fence.id)),/uncertain synthetic session/);
      await nextClockTick();
      const now=Date.now(),fresh=structuredClone(x.evidence).map(e=>({...e,observedAt:now,expiresAt:now+60000,provenance:'trusted-synthetic-recovery'}));
      runtime=new SyntheticConsultSession(path,'resume',next,fresh,entries,syntheticRecoveryDecision(next,fresh,1,fence.id));
      assert.equal((await runtime.consult(packet)).status,'usable_synthetic');
    }finally{DatabaseSync.prototype.exec=originalExec;try{db.close();}catch{}runtime.close();cleanup(path);}
  }
});

test('pre-transaction invalidation failure cannot clear the pre-existing recovery fence',()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries),original=Date.now;
  try{
    const config=x.evidence.find(e=>e.kind==='configuration')!;
    Date.now=()=>config.observedAt-1;
    assert.throws(()=>runtime.invalidateEvidence('configuration'),/invalid synthetic event/);
    Date.now=original;runtime.close();
    assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,x.entries),/uncertain synthetic session/);
  }finally{Date.now=original;runtime.close();cleanup(path);}
});

test('failure to persist the invalidation intent still requires explicit trusted reauthorization',async()=>{
  for(const operation of ['revoke','invalidate'] as const){
    const x=fixture(),path=root();let runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
    const db=new DatabaseSync(join(path,'consult.sqlite'));
    try{
      const fence=runtime.state().ordinary.fence;
      db.exec(`CREATE TRIGGER fail_preparation BEFORE UPDATE ON state WHEN NEW.payload LIKE '%"type":"synthetic_invalidation_intent"%' BEGIN SELECT RAISE(ABORT,'synthetic rollback'); END`);
      assert.throws(()=>operation==='revoke'?runtime.revoke():runtime.invalidateEvidence('configuration'));
      const state=runtime.state();assert.equal(state.ordinary.fence.pending,null);
      assert.equal(state.events.some((e:any)=>e.type==='synthetic_invalidation_intent'),false);
      db.exec('DROP TRIGGER fail_preparation');runtime.close();
      assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,x.entries),/uncertain synthetic session/);
      const next=structuredClone(x.grant);next.id='trusted-recovery';next.generation=2;
      await nextClockTick();
      const now=Date.now(),fresh=structuredClone(x.evidence).map(e=>({...e,observedAt:now,expiresAt:now+60000,provenance:'trusted-synthetic-recovery'}));
      const packet=structuredClone(x.one);packet.grantId=next.id;
      const entries={...x.entries,one:{...x.entries.one,packetDigest:syntheticPacketDigest(packet)}};
      runtime=new SyntheticConsultSession(path,'resume',next,fresh,entries,syntheticRecoveryDecision(next,fresh,1,fence.id));
      assert.equal((await runtime.consult(packet)).status,'usable_synthetic');
    }finally{db.close();runtime.close();cleanup(path);}
  }
});

test('an ambiguous committed invalidation intent remains fenced with its actual event identity',async()=>{
  const x=fixture(),path=root();let runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  const original=DatabaseSync.prototype.exec;let injected=false;
  try{
    const fence=runtime.state().ordinary.fence;
    DatabaseSync.prototype.exec=function(sql:string){const value=original.call(this,sql);
      if(sql==='COMMIT'&&!injected){injected=true;throw Error('synthetic uncertain intent');}return value;};
    assert.throws(()=>runtime.invalidateEvidence('configuration'),/uncertain intent/);
    DatabaseSync.prototype.exec=original;
    const state=runtime.state(),pending=state.ordinary.fence.pending;
    assert.ok(pending?.id);assert.ok(Number.isSafeInteger(pending.at));
    assert.equal(state.events.findLast((e:any)=>e.type==='synthetic_invalidation_intent').eventId,pending.id);
    assert.equal(state.ordinary.invalidations.length,0);runtime.close();
    assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,x.entries),/uncertain synthetic session/);
    await nextClockTick();
    const now=Date.now(),fresh=structuredClone(x.evidence).map(e=>({...e,observedAt:now,expiresAt:now+60000,provenance:'trusted-synthetic-recovery'}));
    const next=structuredClone(x.grant);next.id='uncertain-intent-recovery';next.generation=2;
    runtime=new SyntheticConsultSession(path,'resume',next,fresh,x.entries,syntheticRecoveryDecision(next,fresh,1,fence.id));
    assert.equal(runtime.state().ordinary.authority.grantId,next.id);
  }finally{DatabaseSync.prototype.exec=original;runtime.close();cleanup(path);}
});

test('older synthetic V2 invalidation with unknown event time requires explicit resolution',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{
    runtime.invalidateEvidence('configuration');runtime.close();
    const db=new DatabaseSync(join(path,'consult.sqlite')),row=db.prepare('SELECT payload FROM state WHERE id=1').get() as any;
    const old=JSON.parse(row.payload);delete old.ordinary.fence;
    delete old.ordinary.invalidations[0].eventId;delete old.ordinary.invalidations[0].invalidatedAt;
    const legacyEvent=old.events.findLast((e:any)=>e.type==='synthetic_evidence_invalidated');delete legacyEvent.eventId;delete legacyEvent.at;
    const payload=JSON.stringify(old);db.prepare('UPDATE state SET payload=?, checksum=? WHERE id=1').run(payload,sha(payload));db.close();
    assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,x.entries),/uncertain synthetic session/);
    const read=new ConsultLedger(path,'resume',{rootBinding:sha('synthetic-session-root'),capacity:2,authorize:()=>true});
    const state=read.snapshot(),fence=state.ordinary.fence,unknown=state.ordinary.invalidations[0];read.close();
    assert.equal(unknown.invalidatedAt,null);assert.ok(fence.id);
    await nextClockTick();
    const now=Date.now(),fresh=structuredClone(x.evidence).map(e=>({...e,observedAt:now,expiresAt:now+60000,provenance:'trusted-synthetic-recovery'}));
    const next=structuredClone(x.grant);next.id='legacy-recovery';next.generation=2;
    assert.throws(()=>new SyntheticConsultSession(path,'resume',next,fresh,x.entries,syntheticRecoveryDecision(next,fresh,1,fence.id)),/fresh synthetic observation/);
    const recovered=new SyntheticConsultSession(path,'resume',next,fresh,x.entries,syntheticRecoveryDecision(next,fresh,1,fence.id,[unknown.eventId]));
    try{assert.equal(recovered.state().events.findLast((e:any)=>e.type==='synthetic_recovery_authorized').resolvedEvents[0],unknown.eventId);}
    finally{recovered.close();}
  }finally{runtime.close();cleanup(path);}
});

test('an alternative observation before the invalidation event is not fresh recovery evidence',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{
    const alternate=structuredClone(x.evidence),config=alternate.find(e=>e.kind==='configuration')!;
    config.observedAt+=500;config.provenance='alternate-before-invalidation';
    runtime.invalidateEvidence('configuration');const event=runtime.state().ordinary.invalidations[0];
    assert.ok(config.observedAt>event.observedAt);assert.ok(config.observedAt<event.invalidatedAt);
    assert.match(event.eventId,/^[a-f0-9-]{36}$/);runtime.close();
    const next=structuredClone(x.grant);next.id='next-grant';next.generation=2;
    assert.throws(()=>new SyntheticConsultSession(path,'resume',next,alternate,x.entries,syntheticAuthorityDecision(next,alternate,1)),/fresh synthetic observation/);
    await nextClockTick();
    config.observedAt=Date.now();config.expiresAt=config.observedAt+60000;config.provenance='trusted-post-event-observation';
    const packet=structuredClone(x.one);packet.grantId=next.id;
    const entries={...x.entries,one:{...x.entries.one,packetDigest:syntheticPacketDigest(packet)}};
    const recovered=new SyntheticConsultSession(path,'resume',next,alternate,entries,syntheticAuthorityDecision(next,alternate,1));
    try{assert.equal((await recovered.consult(packet)).status,'usable_synthetic');}finally{recovered.close();}
  }finally{runtime.close();cleanup(path);}
});

test('trusted recovery may explicitly resolve the exact pending event rather than relabel an older observation',async()=>{
  const x=fixture(),path=root();let runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  const db=new DatabaseSync(join(path,'consult.sqlite'));
  try{
    const fence=runtime.state().ordinary.fence;await nextClockTick();
    const observedAt=Date.now(),earlier=structuredClone(x.evidence).map(e=>({...e,observedAt,expiresAt:observedAt+60000,provenance:'verified-before-event'}));
    await nextClockTick();
    db.exec(`CREATE TRIGGER fail_completion BEFORE UPDATE ON state WHEN NEW.payload LIKE '%"type":"synthetic_evidence_invalidated"%' BEGIN SELECT RAISE(ABORT,'synthetic rollback'); END`);
    assert.throws(()=>runtime.invalidateEvidence('configuration'));
    const event=runtime.state().ordinary.fence.pending;assert.ok(event.at>observedAt);
    db.exec('DROP TRIGGER fail_completion');runtime.close();
    const next=structuredClone(x.grant);next.id='explicit-resolution';next.generation=2;
    assert.throws(()=>new SyntheticConsultSession(path,'resume',next,earlier,x.entries,syntheticRecoveryDecision(next,earlier,1,fence.id)),/uncertain synthetic session/);
    const malformed={...syntheticRecoveryDecision(next,earlier,1,fence.id),resolvedEvents:[null]};
    assert.throws(()=>new SyntheticConsultSession(path,'resume',next,earlier,x.entries,malformed),/uncertain synthetic session/);
    runtime=new SyntheticConsultSession(path,'resume',next,earlier,x.entries,syntheticRecoveryDecision(next,earlier,1,fence.id,[event.id]));
    const recorded=runtime.state().events.findLast((e:any)=>e.type==='synthetic_recovery_authorized');
    assert.deepEqual(recorded.resolvedEvents,[event.id]);
  }finally{db.close();runtime.close();cleanup(path);}
});

test('a later invalidation supersedes an observation made after the first event',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{
    runtime.invalidateEvidence('configuration');await nextClockTick();
    const alternate=structuredClone(x.evidence),config=alternate.find(e=>e.kind==='configuration')!;
    config.observedAt=Date.now();config.expiresAt=config.observedAt+60000;config.provenance='between-invalidations';
    await nextClockTick();runtime.invalidateEvidence('configuration');
    const events=runtime.state().ordinary.invalidations;assert.equal(events.length,2);
    assert.ok(config.observedAt>events[0].invalidatedAt);assert.ok(config.observedAt<events[1].invalidatedAt);
    runtime.close();const next=structuredClone(x.grant);next.id='next-grant';next.generation=2;
    assert.throws(()=>new SyntheticConsultSession(path,'resume',next,alternate,x.entries,syntheticAuthorityDecision(next,alternate,1)),/fresh synthetic observation/);
  }finally{runtime.close();cleanup(path);}
});

test('a new grant after revocation cannot use observations collected before the revocation',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{
    await nextClockTick();
    const observedAt=Date.now(),earlier=structuredClone(x.evidence).map(e=>({...e,observedAt,expiresAt:observedAt+60000,provenance:'before-revocation'}));
    await nextClockTick();runtime.revoke();
    const event=runtime.state().events.findLast((e:any)=>e.type==='synthetic_authority_revoked');assert.ok(event.at>observedAt);
    runtime.close();const next=structuredClone(x.grant);next.id='post-revocation';next.generation=2;
    assert.throws(()=>new SyntheticConsultSession(path,'resume',next,earlier,x.entries,syntheticAuthorityDecision(next,earlier,1)),/fresh synthetic observation/);
    await nextClockTick();
    const now=Date.now(),fresh=earlier.map(e=>({...e,observedAt:now,expiresAt:now+60000,provenance:'after-revocation'}));
    const recovered=new SyntheticConsultSession(path,'resume',next,fresh,x.entries,syntheticAuthorityDecision(next,fresh,1));recovered.close();
  }finally{runtime.close();cleanup(path);}
});

test('only an explicit newer grant with fresh invalidated evidence can resume',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{
    runtime.invalidateEvidence('configuration');runtime.close();
    const next=structuredClone(x.grant);next.id='new-grant';next.generation=2;
    assert.throws(()=>new SyntheticConsultSession(path,'resume',next,x.evidence,x.entries),/decision required/);
    assert.throws(()=>new SyntheticConsultSession(path,'resume',next,x.evidence,x.entries,syntheticAuthorityDecision(next,x.evidence,1)),/fresh synthetic observation/);
    await nextClockTick();
    const fresh=structuredClone(x.evidence),config=fresh.find(e=>e.kind==='configuration')!;
    config.observedAt=Date.now();config.expiresAt=config.observedAt+60000;
    const packet=structuredClone(x.one);packet.grantId=next.id;
    const entries={...x.entries,one:{...x.entries.one,packetDigest:syntheticPacketDigest(packet)}};
    const resumed=new SyntheticConsultSession(path,'resume',next,fresh,entries,syntheticAuthorityDecision(next,fresh,1));
    try{
      assert.equal(resumed.state().ordinary.invalidations.length,1);
      const forged=structuredClone(packet);forged.resourceId='real-resource';
      await assert.rejects(()=>resumed.consult(forged));assert.equal((await resumed.consult(packet)).status,'usable_synthetic');
    }finally{resumed.close();}
    assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,x.entries),/stale synthetic authority/);
  }finally{runtime.close();cleanup(path);}
});

test('historical distinctness cannot be relabelled on resume even under a new grant',async()=>{
  const x=fixture(),path=root(),runtime=new SyntheticConsultSession(path,'create',x.grant,x.evidence,x.entries);
  try{
    const first=await runtime.consult(x.one);runtime.close();
    const changed=structuredClone(x.entries);changed.one.distinctness='replacement-label';
    assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,changed),/historical distinctness/);
    const next=structuredClone(x.grant);next.id='new-grant';next.generation=2;next.retained=[{attempt:first.attempt,allocation:1}];
    assert.throws(()=>new SyntheticConsultSession(path,'resume',next,x.evidence,changed,syntheticAuthorityDecision(next,x.evidence,1)),/historical distinctness/);
  }finally{runtime.close();cleanup(path);}
});

test('grant expansion, invalid evidence and forged packet are denied',async()=>{
  const x=fixture();
  for(const change of ['cached','failed','contradictory','incomplete','over-hour','expired','resource','extra','envelope','recipient']){
    const path=root(),g=structuredClone(x.grant),e=structuredClone(x.evidence);
    if(change==='cached')e[0].status='cached' as never;
    if(change==='failed')e[0].status='failed' as never;
    if(change==='contradictory')e[0].status='contradictory' as never;
    if(change==='incomplete')e[0].complete=false;
    if(change==='over-hour')e[0].expiresAt=e[0].observedAt+3600001;
    if(change==='expired')e[0].expiresAt=Date.now()-1;
    if(change==='resource')e[0].resource='other' as never;
    if(change==='extra')(g as any).executable='claude';
    if(change==='envelope')(g as any).envelope='unapproved';
    if(change==='recipient')(g as any).recipient='other';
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

test('independent legacy unknown migrates and supports one distinct ordinary publication with retained history',async()=>{
  const x=fixture(),path=root(),legacy=legacyState(path);let runtime:SyntheticConsultSession|undefined;
  try{
    const before=legacy.ledger.snapshot(),expected=consultBindingDigest(before);
    assert.equal(before.version,1);assert.equal(before.attempts[0].launchConsumed,true);assert.equal(before.attempts[0].outcome,'unknown');
    assert.throws(()=>legacy.ledger.migrateSynthetic('0'.repeat(64),refs(),{[legacy.id]:sha('legacy-distinct')}),/denied/);
    legacy.ledger.migrateSynthetic(expected,refs(),{[legacy.id]:sha('legacy-distinct')});
    assert.deepEqual(legacy.ledger.snapshot().migration.source,before);
    assert.throws(()=>new ConsultLedger(path,'resume',{rootBinding:legacy.options.rootBinding,capacity:2,ordinaryCapability:{}}),/capability denied/);
    assert.throws(()=>legacy.ledger.begin({...legacy.binding,taskId:'forged'},1),/capability required/);
    legacy.ledger.close();
    x.grant.retained=[{attempt:legacy.id,allocation:1}];
    const entries={...x.entries,legacy:{packetDigest:'0'.repeat(64),input:legacy.input,distinctness:'legacy-distinct'}};
    runtime=new SyntheticConsultSession(path,'resume',x.grant,x.evidence,entries);
    const result=await runtime.consult(x.one);assert.equal(result.status,'usable_synthetic');
    const host=scriptedHost(x.grant,x.one);
    try{
      const published=runtime.releaseToScriptedHost(result.attempt,x.one,host),state=runtime.state();
      assert.equal(state.attempts.length,2);assert.deepEqual(state.attempts[0],before.attempts[0]);
      assert.deepEqual(state.events.slice(0,before.events.length),before.events);assert.equal(state.releases.length,1);
      const receipt=state.releases[0];assert.equal(receipt.publicationDigest,sha(published.json));assert.equal(receipt.bytes,Buffer.byteLength(published.json));
      assert.equal(receipt.publicationId,published.receipt.publicationId);assert.equal(receipt.scopeDigest,published.receipt.scopeDigest);
      assert.equal(receipt.session,published.receipt.sessionId);assert.equal(receipt.logicalId,published.receipt.logicalId);
      for(const key of ['remote','effects','usage','billing'])assert.equal(state.attempts[0][key],'unknown');
      runtime.close();runtime=new SyntheticConsultSession(path,'resume',x.grant,x.evidence,entries);
      assert.deepEqual(runtime.state().releases,state.releases);assert.deepEqual(runtime.state().attempts[0],before.attempts[0]);
    }finally{host.authority.dispose();}
  }finally{runtime?.close();legacy.ledger.close();cleanup(path);}
});

test('ordinary sessions cannot open an unmigrated legacy ledger',()=>{
  const x=fixture(),path=root(),legacy=legacyState(path),before=legacy.ledger.snapshot();
  try{
    legacy.ledger.close();x.grant.retained=[{attempt:legacy.id,allocation:1}];
    const entries={...x.entries,legacy:{packetDigest:'0'.repeat(64),input:legacy.input,distinctness:'legacy-distinct'}};
    assert.throws(()=>new SyntheticConsultSession(path,'resume',x.grant,x.evidence,entries),/ordinary version required/);
    const read=new ConsultLedger(path,'resume',legacy.options);try{assert.deepEqual(read.snapshot(),before);}finally{read.close();}
  }finally{legacy.ledger.close();cleanup(path);}
});

test('narrow legacy migration accepts a consistently observed cancelled process without a cancellation event',()=>{
  const path=root(),legacy=legacyState(path);let ledger:ConsultLedger|undefined;
  try{
    const source=legacy.ledger.snapshot();legacy.ledger.close();
    source.attempts[0].processObservation={spawnObserved:true,exitObserved:true,closeObserved:true,exitCode:null,signal:'SIGTERM',reason:'cancelled',
      cancellation:{source:'unknown',elapsedMs:100,item:'unknown',event:'unknown',origin:'process'}};
    const payload=JSON.stringify(source),db=new DatabaseSync(join(path,'consult.sqlite'));
    db.prepare('UPDATE state SET payload=?, checksum=? WHERE id=1').run(payload,sha(payload));db.close();
    ledger=new ConsultLedger(path,'resume',legacy.options);
    ledger.migrateSynthetic(consultBindingDigest(source),refs(),{[legacy.id]:sha('legacy-distinct')});
    assert.deepEqual(ledger.snapshot().migration.source,source);
  }finally{ledger?.close();legacy.ledger.close();cleanup(path);}
});

test('migration rejects contradictory history, forged references, replay and insufficient remaining capacity',async()=>{
  const x=fixture(),path=root(),legacy=legacyState(path,1);let runtime:SyntheticConsultSession|undefined;
  try{
    const before=legacy.ledger.snapshot(),expected=consultBindingDigest(before),dist={[legacy.id]:sha('legacy-distinct')};
    const bad=refs();bad[0].record='changed';assert.throws(()=>legacy.ledger.migrateSynthetic(expected,bad,dist),/denied/);
    legacy.ledger.close();let db:DatabaseSync,ledger:ConsultLedger,payload:string;
    for(const contradiction of ['missing-observation','observation-before-launch','not-consumed','missing-close','contradictory-exit','negative-exit',
      'unknown-release','release-before-success','cancel-before-launch','orphan-event','release-record-only','unsupported-success'] as const){
      db=new DatabaseSync(join(path,'consult.sqlite'));const corrupt=structuredClone(before);
      if(contradiction==='missing-observation')corrupt.events=corrupt.events.filter((e:any)=>e.type!=='observation');
      if(contradiction==='observation-before-launch')[corrupt.events[1],corrupt.events[2]]=[corrupt.events[2],corrupt.events[1]];
      if(contradiction==='not-consumed')corrupt.attempts[0].launchConsumed=false;
      if(contradiction==='missing-close')corrupt.attempts[0].processObservation.closeObserved=false;
      if(contradiction==='contradictory-exit')corrupt.attempts[0].processObservation.signal='SIGTERM';
      if(contradiction==='negative-exit')corrupt.attempts[0].processObservation.exitCode=-1;
      if(contradiction==='unknown-release'){
        corrupt.events.push({attempt:legacy.id,type:'release'});corrupt.releases.push({attempt:legacy.id,resultDigest:null,recipient:'inert-host'});
      }
      if(contradiction==='release-before-success'){
        corrupt.attempts[0].outcome='valid';corrupt.attempts[0].resultDigest=sha('synthetic valid');
        corrupt.events.splice(2,0,{attempt:legacy.id,type:'release'});
        corrupt.releases.push({attempt:legacy.id,resultDigest:corrupt.attempts[0].resultDigest,recipient:'inert-host'});
      }
      if(contradiction==='cancel-before-launch')corrupt.events.splice(1,0,{attempt:legacy.id,type:'cancelled'});
      if(contradiction==='orphan-event')corrupt.events.push({attempt:randomUUID(),type:'launch_authorized'});
      if(contradiction==='release-record-only')corrupt.releases.push({attempt:legacy.id,resultDigest:null,recipient:'inert-host'});
      if(contradiction==='unsupported-success'){corrupt.attempts[0].outcome='valid';corrupt.attempts[0].resultDigest=sha('synthetic valid');}
      payload=JSON.stringify(corrupt);db.prepare('UPDATE state SET payload=?, checksum=? WHERE id=1').run(payload,sha(payload));db.close();
      ledger=new ConsultLedger(path,'resume',legacy.options);
      assert.throws(()=>ledger.migrateSynthetic(consultBindingDigest(ledger.snapshot()),refs(),dist),/denied/);ledger.close();
    }
    db=new DatabaseSync(join(path,'consult.sqlite'));payload=JSON.stringify(before);db.prepare('UPDATE state SET payload=?, checksum=? WHERE id=1').run(payload,sha(payload));db.close();
    ledger=new ConsultLedger(path,'resume',legacy.options);ledger.migrateSynthetic(expected,refs(),dist);
    assert.throws(()=>ledger.migrateSynthetic(expected,refs(),dist),/capability required/);ledger.close();
    x.grant.capacity=1;x.grant.retained=[{attempt:legacy.id,allocation:1}];
    const entries={...x.entries,legacy:{packetDigest:'0'.repeat(64),input:legacy.input,distinctness:'legacy-distinct'}};
    runtime=new SyntheticConsultSession(path,'resume',x.grant,x.evidence,entries);
    await assert.rejects(()=>runtime!.consult(x.one),/capacity unavailable/);
  }finally{runtime?.close();legacy.ledger.close();cleanup(path);}
});

test('failed migration commit rolls back; modified synthetic evidence record fails integrity',()=>{
  const path=root(),options={rootBinding:sha('synthetic-session-root'),capacity:2,authorize:()=>true};
  let ledger=new ConsultLedger(path,'create',options),db=new DatabaseSync(join(path,'consult.sqlite'));
  try{
    const before=ledger.snapshot(),expected=consultBindingDigest(before);
    db.exec("CREATE TRIGGER fail_migration BEFORE UPDATE ON state BEGIN SELECT RAISE(ABORT,'synthetic failure'); END");
    assert.throws(()=>ledger.migrateSynthetic(expected,refs()));assert.equal(ledger.snapshot().version,1);
    db.exec('DROP TRIGGER fail_migration');db.close();ledger.close();
    ledger=new ConsultLedger(path,'resume',options);ledger.migrateSynthetic(expected,refs());ledger.close();
    db=new DatabaseSync(join(path,'consult.sqlite'));const row=db.prepare('SELECT payload FROM state WHERE id=1').get() as any;
    const corrupt=JSON.parse(row.payload);corrupt.migration.references[0].record='tampered';const payload=JSON.stringify(corrupt);
    db.prepare('UPDATE state SET payload=?, checksum=? WHERE id=1').run(payload,sha(payload));db.close();
    assert.throws(()=>new ConsultLedger(path,'resume',options),/migration integrity/);
  }finally{try{db.close();}catch{}ledger.close();cleanup(path);}
});

test('uncertain committed migration is fenced until a verified reopen and new ordinary authority',()=>{
  const path=root(),legacy=legacyState(path),before=legacy.ledger.snapshot(),original=DatabaseSync.prototype.exec;let injected=false;
  try{
    DatabaseSync.prototype.exec=function(sql:string){const value=original.call(this,sql);
      if(sql==='COMMIT'&&!injected){injected=true;throw Error('synthetic uncertain migration');}return value;};
    assert.throws(()=>legacy.ledger.migrateSynthetic(consultBindingDigest(before),refs(),{[legacy.id]:sha('legacy-distinct')}),/uncertain migration/);
    DatabaseSync.prototype.exec=original;
    assert.equal(legacy.ledger.snapshot().version,2);assert.throws(()=>legacy.ledger.begin({...legacy.binding,taskId:'forged'},1));
    legacy.ledger.close();
    const readOnly=new ConsultLedger(path,'resume',legacy.options);
    try{assert.deepEqual(readOnly.snapshot().migration.source,before);assert.throws(()=>readOnly.begin({...legacy.binding,taskId:'forged'},1),/capability required/);}
    finally{readOnly.close();}
    const x=fixture();x.grant.retained=[{attempt:legacy.id,allocation:1}];
    const entries={...x.entries,legacy:{packetDigest:'0'.repeat(64),input:legacy.input,distinctness:'legacy-distinct'}};
    const runtime=new SyntheticConsultSession(path,'resume',x.grant,x.evidence,entries);
    try{assert.equal(runtime.state().version,2);assert.equal(runtime.state().ordinary.authority.grantId,x.grant.id);}
    finally{runtime.close();}
  }finally{DatabaseSync.prototype.exec=original;legacy.ledger.close();cleanup(path);}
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
