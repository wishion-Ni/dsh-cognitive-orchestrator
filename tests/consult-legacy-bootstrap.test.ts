import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {writeFileSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {ConsultLedger} from '../src/consult/ledger.ts';
import {fixtureBindingData,executeBootstrapFixture,executeOfficialAttempt,executeOfficialBootstrap} from '../src/consult/claude-cli.ts';
import {createLegacyBootstrapFixture,planLegacyBootstrap} from '../src/consult/legacy-bootstrap.ts';

const sha=(s:string)=>createHash('sha256').update(s).digest('hex'),digest=(v:any)=>sha(JSON.stringify(v));
function setup(){
  const f=createLegacyBootstrapFixture(),prior=randomUUID(),id=randomUUID(),now=Date.now(),input='independently authored public fixture input';
  const old={taskId:'historical',inputDigest:sha('old independent input'),artifactDigest:null,resource:f.resourceDigest,authorityGeneration:1,
    ...fixtureBindingData('normal'),model:'fictional-model',disclosureDigest:sha('old disclosure'),recipient:'private-host',baseline:'old',worktree:f.rootDigest,reviewOf:null};
  const a={id:prior,binding:old,bindingDigest:digest(old),allocation:1,phase:'closed',launchConsumed:true,localClosure:'observed',remote:'unknown',effects:'unknown',
    usage:'unknown',billing:'unknown',outcome:'unknown',resultDigest:null,processObservation:{spawnObserved:true,exitObserved:true,closeObserved:true,exitCode:null,signal:'SIGTERM',reason:'cancelled'}};
  const source={version:1,rootBinding:f.rootBinding,capacity:1,attempts:[a],events:['intent','launch_authorized','observation'].map(type=>({attempt:prior,type})),suspensions:[],releases:[],acceptances:[]};
  const binding={taskId:'bootstrap-'+id,inputDigest:sha(input),artifactDigest:null,resource:f.resourceDigest,authorityGeneration:2,
    ...fixtureBindingData('stderr'),model:'fictional-model',disclosureDigest:sha('fixture disclosure'),recipient:'private-host',baseline:'new',worktree:f.rootDigest,reviewOf:null};
  const manifest={purpose:'private-response-schema-bootstrap',classification:'public-non-sensitive',scope:'pure-text-no-tools',route:'official-native-subscription',observer:'private-host',
    attempt:id,resource:f.resourceDigest,root:f.rootDigest,executableDigest:binding.executableDigest,executableVersion:'fictional-fixture-version',model:binding.model,argvDigest:binding.argvDigest,inputDigest:binding.inputDigest,
    configurationDigest:binding.configurationDigest,limitsDigest:binding.limitsDigest,baseline:binding.baseline};
  const refs=['incident','human-observation'].map(kind=>({kind,fileDigest:sha('fictional '+kind),resourceDigest:f.resourceDigest,provenance:'reviewed-corroboration',scope:'verified-resource',
    attemptAssociation:kind==='incident'?'external-not-ledger-attempt':'unknown',attemptId:null,corroborationDigest:sha('fictional authority '+kind),limitations:'Fictional fixture; actual attribution unverified.'}));
  const decisions=Object.fromEntries(['owner','resource','migration','allocation','execution','economic','authentication','configuration','safety','localStop','overlap','responsibility','manifestReview','distinctWork'].map(k=>[k,
    {status:'verified',source:'fictional-source',provenance:'fixture-only',evidenceDigest:sha('fictional '+k),resourceDigest:f.resourceDigest,manifestDigest:digest(manifest),observedAt:now-1000,expiresAt:now+60000}]));
  const decision={purpose:'private-response-schema-bootstrap',rootDigest:f.rootDigest,resourceDigest:f.resourceDigest,sourceDigest:digest(source),priorAttempt:prior,newAttempt:id,
    bindingDigest:digest(binding),manifestDigest:digest(manifest),referencesDigest:digest(refs),previousCapacity:1,newCapacity:2,newAllocation:1,decisions,observedAt:now-1000,expiresAt:now+60000};
  const db=new DatabaseSync(join(f.root,'consult.sqlite'));db.exec('CREATE TABLE state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, checksum TEXT NOT NULL) STRICT');
  const payload=JSON.stringify(source);db.prepare('INSERT INTO state VALUES(1,?,?)').run(payload,sha(payload));db.close();
  new DatabaseSync(join(f.root,'writer.sqlite')).close();writeFileSync(join(f.root,'consult.initialized'),'DCO-CONSULT-1\n',{flag:'wx'});
  return {f,source,binding,manifest,refs,decision,input,id};
}
function cap(x:any){return x.f.issue(x.source,x.binding,x.manifest,x.refs,x.decision);}
function open(x:any,c:any){return new ConsultLedger(x.f.root,'resume',{rootBinding:x.f.rootBinding,capacity:2,bootstrapFixtureCapability:c});}
function cleanup(x:any){const parent=realpathSync(tmpdir());assert.equal(x.f.root.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(x.f.root.slice(parent.length+1),/^dco-b1-fixture-[A-Za-z0-9]+$/);rmSync(x.f.root,{recursive:true,force:true});}
async function spawns<T>(fn:(n:()=>number)=>Promise<T>){let count=0;const old=childProcess.spawn;try{(childProcess as any).spawn=(...a:any[])=>{count++;return (old as any)(...a);};syncBuiltinESMExports();return await fn(()=>count);}finally{(childProcess as any).spawn=old;syncBuiltinESMExports();}}

test('atomic fictional migration preserves the capacity-one source and one private fixture observation',async()=>{
  const x=setup(),c=cap(x);let l=open(x,c);try{await spawns(async count=>{
    assert.equal(l.migrateBootstrapFixture(),x.id);const migrated=l.snapshot();assert.equal(migrated.capacity,2);assert.equal(migrated.bootstrap.source.capacity,1);
    assert.deepEqual(migrated.bootstrap.source,x.source);assert.deepEqual(migrated.attempts[0],x.source.attempts[0]);assert.deepEqual(migrated.events.slice(0,3),x.source.events);
    assert.equal(migrated.attempts[1].allocation,1);assert.throws(()=>l.migrateBootstrapFixture());
    const out=await executeBootstrapFixture(l,x.binding,x.input,x.id);assert.equal(count(),1);assert.equal(out.durability,'recorded');
    const bytes=out.inspect();assert.ok(bytes.stdout.length>0&&bytes.stdout.length<=65536);assert.ok(bytes.stderr.length>0&&bytes.stderr.length<=16384);bytes.stdout.fill(0);bytes.stderr.fill(0);
    assert.throws(()=>out.inspect());const after=l.snapshot();assert.equal(after.releases.length,0);for(const a of after.attempts)for(const k of ['remote','effects','usage','billing','outcome'])assert.equal(a[k],'unknown');
    assert.throws(()=>l.release(x.id,x.binding,Buffer.from('x')));await assert.rejects(()=>executeBootstrapFixture(l,x.binding,x.input,x.id));assert.equal(count(),1);
    l.close();l=open(x,c);await assert.rejects(()=>executeBootstrapFixture(l,x.binding,x.input,x.id));assert.equal(count(),1);
  });}finally{l.close();cleanup(x);}
});

test('fixture plan rejects unresolved references and missing or mismatched decisions, manifest and identity',()=>{
  const x=setup();try{
    const plan=planLegacyBootstrap(x.source,x.binding,x.manifest,x.refs,x.decision);assert.equal(plan.source.capacity,1);assert.equal(plan.capacity,2);
    const cases=[(y:any)=>y.refs[0].scope='unresolved',(y:any)=>y.refs[1].resourceDigest=sha('other'),(y:any)=>y.refs[0].attemptAssociation='same-attempt',
      (y:any)=>y.decision.decisions.allocation='missing',(y:any)=>y.decision.decisions.migration='missing',(y:any)=>y.decision.expiresAt=Date.now()-1,
      (y:any)=>y.decision.decisions.economic.expiresAt=Date.now()-1,(y:any)=>y.decision.decisions.authentication.resourceDigest=sha('other'),
      (y:any)=>y.decision.decisions.economic.observedAt=y.decision.observedAt+1,
      (y:any)=>y.manifest.inputDigest=sha('changed'),(y:any)=>y.decision.rootDigest=sha('other'),(y:any)=>y.source.events.push({type:'release'}),
      (y:any)=>y.source.attempts[0].billing='none'];
    for(const change of cases){const y=structuredClone({source:x.source,binding:x.binding,manifest:x.manifest,refs:x.refs,decision:x.decision});change(y);
      assert.throws(()=>planLegacyBootstrap(y.source,y.binding,y.manifest,y.refs,y.decision));}
    const unresolved=structuredClone(x.refs);unresolved[0].scope='unresolved';const refDecision={...x.decision,referencesDigest:digest(unresolved)};
    assert.throws(()=>planLegacyBootstrap(x.source,x.binding,x.manifest,unresolved,refDecision),/references denied/);
    const attested=structuredClone(x.refs);attested[1].provenance='first-hand-attestation';attested[1].attemptAssociation='same-attempt';attested[1].attemptId=x.source.attempts[0].id;
    assert.doesNotThrow(()=>planLegacyBootstrap(x.source,x.binding,x.manifest,attested,{...x.decision,referencesDigest:digest(attested)}));
    const forgedManifest={...x.manifest,inputDigest:sha('different')};const changedDecision=structuredClone(x.decision);changedDecision.manifestDigest=digest(forgedManifest);
    for(const evidence of Object.values(changedDecision.decisions))evidence.manifestDigest=changedDecision.manifestDigest;
    assert.throws(()=>planLegacyBootstrap(x.source,x.binding,forgedManifest,x.refs,changedDecision),/manifest denied/);
    const invalidSource=structuredClone(x.source);invalidSource.events.push({attempt:x.source.attempts[0].id,type:'release'});
    const forgedSourceDecision={...x.decision,sourceDigest:digest(invalidSource)};
    assert.throws(()=>planLegacyBootstrap(invalidSource,x.binding,x.manifest,x.refs,forgedSourceDecision),/source denied/);
    const withCancellation=structuredClone(x.source);(withCancellation.attempts[0].processObservation as any).cancellation={source:'unknown',elapsedMs:1,item:'unknown',event:'unknown',origin:'host'};
    assert.doesNotThrow(()=>planLegacyBootstrap(withCancellation,x.binding,x.manifest,x.refs,{...x.decision,sourceDigest:digest(withCancellation)}));
    assert.throws(()=>open(x,{}));
  }finally{cleanup(x);}
});

test('ambiguous committed launch authorization creates zero processes and is not resumed',async()=>{
  const x=setup(),c=cap(x);let l=open(x,c);const old=DatabaseSync.prototype.exec;
  try{await spawns(async count=>{
    l.migrateBootstrapFixture();let injected=false;
    DatabaseSync.prototype.exec=function(sql:string){const result=old.call(this,sql);if(sql==='COMMIT'&&!injected){injected=true;throw Error('fixture uncertain authorization');}return result;};
    await assert.rejects(()=>executeBootstrapFixture(l,x.binding,x.input,x.id));DatabaseSync.prototype.exec=old;assert.equal(injected,true);assert.equal(count(),0);
    assert.equal(l.snapshot().attempts[1].launchConsumed,true);l.close();l=open(x,c);await assert.rejects(()=>executeBootstrapFixture(l,x.binding,x.input,x.id));assert.equal(count(),0);
  });}finally{DatabaseSync.prototype.exec=old;l.close();cleanup(x);}
});

test('failed durable launch authorization retains intent and creates zero processes',async()=>{
  const x=setup(),c=cap(x);let l=open(x,c);const db=new DatabaseSync(join(x.f.root,'consult.sqlite'));
  try{await spawns(async count=>{
    l.migrateBootstrapFixture();db.exec(`CREATE TRIGGER deny_launch BEFORE UPDATE ON state WHEN NEW.payload LIKE '%"attempt":"${x.id}","type":"launch_authorized"%' BEGIN SELECT RAISE(ABORT,'fixture denial'); END`);
    await assert.rejects(()=>executeBootstrapFixture(l,x.binding,x.input,x.id));assert.equal(count(),0);
    const state=l.snapshot();assert.equal(state.attempts[1].phase,'intent');assert.equal(state.attempts[1].launchConsumed,false);assert.equal(state.attempts[1].allocation,1);
    db.exec('DROP TRIGGER deny_launch');l.close();l=open(x,c);await assert.rejects(()=>executeBootstrapFixture(l,x.binding,x.input,x.id));assert.equal(count(),0);
  });}finally{db.close();l.close();cleanup(x);}
});

test('expired authority prevents the private fixture observation',async()=>{
  const x=setup(),c=cap(x),l=open(x,c),old=Date.now;try{
    l.migrateBootstrapFixture();const result=await executeBootstrapFixture(l,x.binding,x.input,x.id);assert.equal(result.durability,'recorded');
    Date.now=()=>x.decision.expiresAt;assert.throws(()=>result.inspect(),/private observation denied/);assert.throws(()=>result.inspect());
  }finally{Date.now=old;l.close();cleanup(x);}
});

test('checksum-correct tampering of a migrated source is denied on read and reopen',()=>{
  const x=setup(),c=cap(x),l=open(x,c),db=new DatabaseSync(join(x.f.root,'consult.sqlite'));try{
    l.migrateBootstrapFixture();const row=db.prepare('SELECT payload FROM state WHERE id=1').get() as any,s=JSON.parse(row.payload);s.bootstrap.source.capacity=2;
    const payload=JSON.stringify(s);db.prepare('UPDATE state SET payload=?,checksum=? WHERE id=1').run(payload,sha(payload));
    assert.throws(()=>l.snapshot(),/integrity/);l.close();assert.throws(()=>open(x,c),/integrity/);
  }finally{db.close();l.close();cleanup(x);}
});

test('checksum-correct contradictory closure observation is denied',async()=>{
  const x=setup(),c=cap(x),l=open(x,c),db=new DatabaseSync(join(x.f.root,'consult.sqlite'));try{
    l.migrateBootstrapFixture();const result=await executeBootstrapFixture(l,x.binding,x.input,x.id);assert.equal(result.durability,'recorded');result.discard();
    const row=db.prepare('SELECT payload FROM state WHERE id=1').get() as any,s=JSON.parse(row.payload);s.attempts[1].processObservation.closeObserved=false;
    const payload=JSON.stringify(s);db.prepare('UPDATE state SET payload=?,checksum=? WHERE id=1').run(payload,sha(payload));assert.throws(()=>l.snapshot(),/integrity/);
  }finally{db.close();l.close();cleanup(x);}
});

for(const failure of ['rollback','ambiguous'] as const)test(`${failure} migration commit does not authorize a fixture launch`,async()=>{
  const x=setup(),c=cap(x);let l=open(x,c),db:DatabaseSync|undefined;const old=DatabaseSync.prototype.exec;
  try{await spawns(async count=>{
    if(failure==='rollback'){db=new DatabaseSync(join(x.f.root,'consult.sqlite'));db.exec("CREATE TRIGGER reject_bootstrap BEFORE UPDATE ON state WHEN NEW.payload LIKE '%bootstrap_migration%' BEGIN SELECT RAISE(ABORT,'fixture failure'); END");}
    else DatabaseSync.prototype.exec=function(sql:string){const result=old.call(this,sql);if(sql==='COMMIT')throw Error('fixture uncertain commit');return result;};
    assert.throws(()=>l.migrateBootstrapFixture());DatabaseSync.prototype.exec=old;
    await assert.rejects(()=>executeBootstrapFixture(l,x.binding,x.input,x.id));assert.equal(count(),0);db?.close();db=undefined;l.close();
    l=open(x,c);const s=l.snapshot();assert.deepEqual(s.attempts[0],x.source.attempts[0]);assert.equal(s.capacity,failure==='rollback'?1:2);
    await assert.rejects(()=>executeBootstrapFixture(l,x.binding,x.input,x.id));assert.equal(count(),0);
  });}finally{DatabaseSync.prototype.exec=old;db?.close();l.close();cleanup(x);}
});

test('legacy, synthetic and forged capabilities cannot activate real bootstrap',async()=>{
  const x=setup();try{assert.throws(()=>new ConsultLedger(x.f.root,'resume',{rootBinding:x.f.rootBinding,capacity:2,bootstrapFixtureCapability:{}}));
    assert.throws(()=>new ConsultLedger(x.f.root,'resume',{rootBinding:x.f.rootBinding,capacity:1,realCapability:{}}));
    assert.throws(()=>new ConsultLedger(x.f.root,'resume',{rootBinding:x.f.rootBinding,capacity:2,bootstrapRealCapability:{}}));
    assert.throws(()=>new ConsultLedger(x.f.root,'resume',{rootBinding:x.f.rootBinding,capacity:2,ordinaryCapability:{}}));
    await assert.rejects(()=>executeOfficialAttempt({}));assert.equal((await executeOfficialBootstrap({})).status,'blocked');
    assert.equal((await executeOfficialBootstrap(cap(x))).status,'blocked');
  }finally{cleanup(x);}
});
