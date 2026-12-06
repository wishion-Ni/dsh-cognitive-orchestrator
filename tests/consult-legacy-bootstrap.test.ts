import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {writeFileSync,readFileSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {ConsultLedger,inspectBootstrapSnapshot} from '../src/consult/ledger.ts';
import {inspectBootstrapFixtureReadOnly} from '../src/consult/bootstrap-inspection.ts';
import {fixtureBindingData,executeBootstrapFixture,executeOfficialAttempt,executeOfficialBootstrap,runBootstrapFixtureHost,runStandaloneBootstrap} from '../src/consult/claude-cli.ts';
import {createLegacyBootstrapFixture,planLegacyBootstrap} from '../src/consult/legacy-bootstrap.ts';
import {validateHostBootstrapEvidence,validateBootstrapConfigurationDeadline,REAL_BOOTSTRAP_ENABLED} from '../src/consult/bootstrap-host.ts';
import {BOOTSTRAP_CANDIDATE,BOOTSTRAP_INPUT,BOOTSTRAP_INPUT_SHA256} from '../src/consult/bootstrap-manifest.ts';
import {validateUsage} from '../src/contracts.ts';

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
    attempt:id,resource:f.resourceDigest,root:f.rootDigest,executableDigest:binding.executableDigest,executablePathDigest:digest('fictional-executable'),executableVersion:'fictional-fixture-version',model:binding.model,argvDigest:binding.argvDigest,inputDigest:binding.inputDigest,
    configurationDigest:binding.configurationDigest,limitsDigest:binding.limitsDigest,cwdDigest:digest('fixture-cwd'),tempDigest:digest('fixture-temp'),environmentDigest:digest('fixture-env'),baseline:binding.baseline};
  const refs=['incident','human-observation'].map(kind=>({kind,fileDigest:sha('fictional '+kind),resourceDigest:f.resourceDigest,provenance:'reviewed-corroboration',scope:'verified-resource',
    attemptAssociation:kind==='incident'?'external-not-ledger-attempt':'unknown',attemptId:null,corroborationDigest:sha('fictional authority '+kind),limitations:'Fictional fixture; actual attribution unverified.'}));
  const decisions=Object.fromEntries(['owner','resource','migration','allocation','execution','economic','authentication','configuration','safety','localStop','overlap','responsibility','manifestReview','distinctWork'].map(k=>[k,
    {status:'verified',source:'fictional-source',provenance:'fixture-only',evidenceDigest:sha('fictional '+k),resourceDigest:f.resourceDigest,manifestDigest:digest(manifest),observedAt:now-1000,expiresAt:now+60000}]));
  const decision={purpose:'private-response-schema-bootstrap',rootDigest:f.rootDigest,resourceDigest:f.resourceDigest,sourceDigest:digest(source),priorAttempt:prior,newAttempt:id,executionApprovalId:randomUUID(),
    bindingDigest:digest(binding),manifestDigest:digest(manifest),referencesDigest:digest(refs),previousCapacity:1,newCapacity:2,newAllocation:1,decisions,observedAt:now-1000,expiresAt:now+60000};
  const db=new DatabaseSync(join(f.root,'consult.sqlite'));db.exec('CREATE TABLE state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, checksum TEXT NOT NULL) STRICT');
  const payload=JSON.stringify(source);db.prepare('INSERT INTO state VALUES(1,?,?)').run(payload,sha(payload));db.close();
  new DatabaseSync(join(f.root,'writer.sqlite')).close();writeFileSync(join(f.root,'consult.initialized'),'DCO-CONSULT-1\n',{flag:'wx'});
  return {f,source,binding,manifest,refs,decision,input,id};
}
function cap(x:any){return x.f.issue(x.source,x.binding,x.manifest,x.refs,x.decision);}
function open(x:any,c:any){return new ConsultLedger(x.f.root,'resume',{rootBinding:x.f.rootBinding,capacity:2,bootstrapFixtureCapability:c});}
function cleanup(x:any){const parent=realpathSync(tmpdir());assert.equal(x.f.root.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(x.f.root.slice(parent.length+1),/^dco-b1-fixture-[A-Za-z0-9]+$/);rmSync(x.f.root,{recursive:true,force:true});}
function writeHostRecords(x:any){
  writeFileSync(join(x.f.root,'fixture-incident.md'),'fictional incident',{flag:'wx'});
  writeFileSync(join(x.f.root,'fixture-observation.md'),'fictional human-observation',{flag:'wx'});
  writeFileSync(join(x.f.root,'bootstrap-fixture.json'),JSON.stringify({source:x.source,binding:x.binding,manifest:x.manifest,refs:x.refs,decision:x.decision,input:x.input}),{flag:'wx'});
}
async function spawns<T>(fn:(n:()=>number)=>Promise<T>){let count=0;const old=childProcess.spawn;try{(childProcess as any).spawn=(...a:any[])=>{count++;return (old as any)(...a);};syncBuiltinESMExports();return await fn(()=>count);}finally{(childProcess as any).spawn=old;syncBuiltinESMExports();}}

test('nested configuration observations cannot expire before the execution decision without any filesystem event',()=>{
  const now=Date.now(),coverage=sha('fictional coverage'),decision={observedAt:now-1000,expiresAt:now+60000};
  for(const kind of ['windows-registry','server-managed']){
    const configuration={externalSources:['windows-registry','server-managed'].map(k=>({kind:k,assertion:'operator-attested',evidenceDigest:coverage,
      observedAt:k===kind?decision.expiresAt-3600001:decision.observedAt}))};
    const deadline=configuration.externalSources.find(x=>x.kind===kind)!.observedAt+3600000;
    assert.ok(deadline>now&&deadline<decision.expiresAt);assert.throws(()=>validateBootstrapConfigurationDeadline(configuration,decision,coverage),/deadline denied/);
    assert.doesNotThrow(()=>validateBootstrapConfigurationDeadline(configuration,{...decision,expiresAt:deadline},coverage));
  }
});

test('fixed-record fixture host composes loading, migration, one launch, private capture and cleanup',async()=>{
  const x=setup();try{writeHostRecords(x);await spawns(async count=>{
    const out=await runBootstrapFixtureHost(x.f);assert.equal(out.durability,'recorded');assert.ok(out.stdoutBytes>0&&out.stdoutBytes<=65536);assert.ok(out.stderrBytes>0&&out.stderrBytes<=16384);
    assert.equal('stdout' in out,false);assert.equal(count(),1);const l=open(x,cap(x));try{const s=l.snapshot();assert.deepEqual(s.bootstrap.source,x.source);assert.equal(s.releases.length,0);}finally{l.close();}
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);assert.equal(count(),1);
  });}finally{cleanup(x);}
});

test('exact public candidate and operator evidence are structurally bound but real activation stays disabled',async()=>{
  const x=setup();try{
    assert.equal(sha(BOOTSTRAP_INPUT),BOOTSTRAP_INPUT_SHA256);assert.equal(Buffer.byteLength(BOOTSTRAP_INPUT),630);
    const usage={source:'unknown',unit:'tokens',observedAt:'2026-01-01T00:00:00.000Z',coverage:'unknown',inputTokens:null,outputTokens:null,reasoningTokens:null,estimatedCost:null,actualBilling:0};
    assert.throws(()=>validateUsage(usage),/billing is not actual/);assert.doesNotThrow(()=>validateUsage({...usage,actualBilling:null}));
    const coverage=sha('coverage'),configuration={version:1,entries:['fictional metadata'],externalSources:['windows-registry','server-managed'].map(kind=>({kind,assertion:'operator-attested',evidenceDigest:coverage,observedAt:x.decision.observedAt}))},binding={...x.binding,inputDigest:BOOTSTRAP_INPUT_SHA256,model:BOOTSTRAP_CANDIDATE.model,
      executableDigest:BOOTSTRAP_CANDIDATE.executableDigest,argvDigest:digest(BOOTSTRAP_CANDIDATE.argv),limitsDigest:digest(BOOTSTRAP_CANDIDATE.limits),
      configurationDigest:digest(configuration),baseline:BOOTSTRAP_CANDIDATE.sourceCommit};
    const context={cwd:'fixture-cwd',temp:'fixture-temp',env:{TEMP:'fixture-temp',TMP:'fixture-temp'}};
    const manifest={...x.manifest,inputDigest:binding.inputDigest,model:binding.model,executableDigest:binding.executableDigest,executablePathDigest:digest('fictional-only'),executableVersion:BOOTSTRAP_CANDIDATE.executableVersion,
      argvDigest:binding.argvDigest,limitsDigest:binding.limitsDigest,configurationDigest:binding.configurationDigest,cwdDigest:digest(context.cwd),tempDigest:digest(context.temp),environmentDigest:digest(context.env),baseline:binding.baseline};
    const assertions:any={owner:'operator-approved',resource:'operator-attested-authorized',migration:'operator-approved-migration',allocation:'operator-approved-cumulative-allocation',
      execution:'operator-approved-single-execution',economic:'operator-attested-official-credits-disabled-no-paid-fallback',authentication:'operator-attested-native-subscription',
      configuration:'operator-attested-effective-configuration',safety:'operator-attested-no-tool-safety',localStop:'operator-attested-historical-local-stop',
      overlap:'operator-attested-overlap-authority',responsibility:'operator-attested-monetary-responsibility',manifestReview:'operator-attested-independent-manifest-review',distinctWork:'operator-attested-distinct-work'};
    const provenances:any={owner:'operator-approved',resource:'operator-attested-authority',migration:'operator-approved',allocation:'operator-approved',execution:'operator-approved',
      economic:'operator-attested-official',authentication:'operator-attested-technical',configuration:'operator-attested-technical',safety:'operator-attested-technical',
      localStop:'operator-attested-technical',overlap:'operator-attested-authority',responsibility:'operator-attested-authority',manifestReview:'operator-attested-independent-review',distinctWork:'operator-attested-independent-review'};
    const refs=structuredClone(x.refs),association:any={version:1};for(const ref of refs){const {corroborationDigest,...rest}=ref;
      association[ref.kind]={...rest,basis:'Operator reviewed supporting resource scope.',corroboration:'Operator-held supporting reference.'};ref.corroborationDigest=digest(association[ref.kind]);}
    const evidence:any={},decisions:any={};for(const [kind,assertion] of Object.entries(assertions)){
      const observerBindingDigest=sha('fictional approved observer');
      const scope={sourceDigest:x.decision.sourceDigest,referencesDigest:digest(refs),previousCapacity:1,newCapacity:2,newAllocation:1,attemptId:x.id,
        authorityGeneration:binding.authorityGeneration,approvalId:x.decision.executionApprovalId,observer:manifest.observer,observerBindingDigest};
      const extra:any={resource:{scope:'public-non-sensitive-no-tools-native-subscription'},
        economic:{control:'official-disabled-credits',paidFallback:'prohibited'},responsibility:{responsibleRole:'authorized operator',riskScope:'residual-service-uncertainty'},
        manifestReview:{reviewReference:'operator-held review record'},distinctWork:{basis:'Different source and independently checkable accounting question.'},
        safety:{processing:'operator-attested-authorized',hostStorage:'private-nonsynchronized',clientRetention:'operator-attested-approved',clientRetentionDetails:'Operator reviewed applicable client retention.',
          observer:'private-human-console',observerBindingDigest,disclosureScope:'private-observation-only',residualRiskDetails:'Operator reviewed residual client and host processing risks.',riskAuthorityReference:'Operator-held applicable authority.'}};
      const e={kind,assertion,source:'operator-private-record',provenance:provenances[kind],resourceDigest:x.f.resourceDigest,manifestDigest:digest(manifest),observedAt:x.decision.observedAt,expiresAt:x.decision.expiresAt,
        ...(['owner','migration','allocation','execution'].includes(kind)?scope:{}),...(extra[kind]??{})};
      evidence[kind]=e;decisions[kind]={status:'verified',source:e.source,provenance:e.provenance,evidenceDigest:digest(e),resourceDigest:e.resourceDigest,manifestDigest:e.manifestDigest,observedAt:e.observedAt,expiresAt:e.expiresAt};
    }
    const decision={...x.decision,bindingDigest:digest(binding),manifestDigest:digest(manifest),referencesDigest:digest(refs),decisions};
    const record={source:x.source,binding,manifest,refs,decision,evidence,executablePath:'fictional-only',configurationDigest:digest(configuration),configurationCoverageDigest:coverage,
      referenceFiles:{incident:'incident.md','human-observation':'observation.md'}};
    assert.equal(validateHostBootstrapEvidence(record,configuration,association,x.f.root,context),true);
    const bad=structuredClone(record);bad.evidence.economic.assertion='unknown';bad.decision.decisions.economic.evidenceDigest=digest(bad.evidence.economic);
    assert.throws(()=>validateHostBootstrapEvidence(bad,configuration,association,x.f.root,context));
    const fake=structuredClone(record);fake.evidence.economic.source='synthetic-source';fake.decision.decisions.economic.source='synthetic-source';
    fake.decision.decisions.economic.evidenceDigest=digest(fake.evidence.economic);assert.throws(()=>validateHostBootstrapEvidence(fake,configuration,association,x.f.root,context));
    assert.throws(()=>validateHostBootstrapEvidence(record,configuration,{...association,incident:{...association.incident,basis:'changed basis'}},x.f.root,context));
    assert.throws(()=>validateHostBootstrapEvidence(record,configuration,association,x.f.root,{...context,temp:'different'}));
    assert.throws(()=>validateHostBootstrapEvidence({...record,executablePath:'different'},configuration,association,x.f.root,context));
    const mismatches:any={sourceDigest:sha('other source'),referencesDigest:sha('other references'),previousCapacity:2,newCapacity:3,newAllocation:2,
      attemptId:randomUUID(),authorityGeneration:binding.authorityGeneration+1,approvalId:randomUUID(),observer:'other-observer',observerBindingDigest:sha('other observer')};
    for(const kind of ['owner','migration','allocation','execution'])for(const [field,value] of Object.entries(mismatches)){
      const wrong=structuredClone(record);wrong.evidence[kind][field]=value;wrong.decision.decisions[kind].evidenceDigest=digest(wrong.evidence[kind]);
      assert.throws(()=>validateHostBootstrapEvidence(wrong,configuration,association,x.f.root,context),/authorization scope/);
    }
    for(const field of ['processing','hostStorage','clientRetention','clientRetentionDetails','observer','observerBindingDigest','disclosureScope','residualRiskDetails','riskAuthorityReference']){
      const missing=structuredClone(record);delete missing.evidence.safety[field];missing.decision.decisions.safety.evidenceDigest=digest(missing.evidence.safety);
      assert.throws(()=>validateHostBootstrapEvidence(missing,configuration,association,x.f.root,context));
    }
    for(const kind of ['windows-registry','server-managed']){
      const cfg=structuredClone(configuration),early=cfg.externalSources.find(s=>s.kind===kind)!;early.observedAt=decision.expiresAt-3600000-1;
      assert.ok(early.observedAt+3600000>Date.now());
      const revised=structuredClone(record);revised.configurationDigest=digest(cfg);revised.binding.configurationDigest=revised.configurationDigest;
      revised.manifest.configurationDigest=revised.configurationDigest;revised.decision.bindingDigest=digest(revised.binding);revised.decision.manifestDigest=digest(revised.manifest);
      for(const k of Object.keys(revised.evidence)){revised.evidence[k].manifestDigest=revised.decision.manifestDigest;revised.decision.decisions[k].manifestDigest=revised.decision.manifestDigest;
        revised.decision.decisions[k].evidenceDigest=digest(revised.evidence[k]);}
      assert.throws(()=>validateHostBootstrapEvidence(revised,cfg,association,x.f.root,context),/configuration deadline/);
    }
    assert.equal(REAL_BOOTSTRAP_ENABLED,false);await spawns(async count=>{assert.equal((await runStandaloneBootstrap()).status,'blocked');assert.equal(count(),0);});
  }finally{cleanup(x);}
});

test('composed host rejects old approval after a rolled-back migration and reopen',async()=>{
  const x=setup(),db=new DatabaseSync(join(x.f.root,'consult.sqlite'));try{writeHostRecords(x);await spawns(async count=>{
    db.exec("CREATE TRIGGER reject_bootstrap BEFORE UPDATE ON state WHEN NEW.payload LIKE '%bootstrap_migration%' BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);db.exec('DROP TRIGGER reject_bootstrap');
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);assert.equal(count(),0);
    const path=join(x.f.root,'bootstrap-fixture.json'),record=JSON.parse(readFileSync(path,'utf8'));record.decision.decisions.execution.evidenceDigest=sha('fictional relabel of old approval');writeFileSync(path,JSON.stringify(record));
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);assert.equal(count(),0);
    const l=open(x,cap(x));try{assert.equal(l.snapshot().version,1);assert.deepEqual(l.snapshot(),x.source);}finally{l.close();}
  });}finally{db.close();cleanup(x);}
});

test('a separately replaced fixture approval can proceed after a fenced rollback',async()=>{
  const x=setup(),db=new DatabaseSync(join(x.f.root,'consult.sqlite'));try{writeHostRecords(x);await spawns(async count=>{
    db.exec("CREATE TRIGGER reject_bootstrap BEFORE UPDATE ON state WHEN NEW.payload LIKE '%bootstrap_migration%' BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);db.exec('DROP TRIGGER reject_bootstrap');assert.equal(count(),0);
    const path=join(x.f.root,'bootstrap-fixture.json'),r=JSON.parse(readFileSync(path,'utf8'));r.decision.executionApprovalId=randomUUID();
    r.decision.decisions.execution.evidenceDigest=sha('explicit new fictional authorization');writeFileSync(path,JSON.stringify(r));
    const result=await runBootstrapFixtureHost(x.f);assert.equal(result.durability,'recorded');assert.equal(count(),1);
  });}finally{db.close();cleanup(x);}
});

test('fixed-record fixture loader rejects a changed historical reference before dispatch',async()=>{
  const x=setup();try{writeHostRecords(x);writeFileSync(join(x.f.root,'fixture-incident.md'),'changed');await spawns(async count=>{
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);assert.equal(count(),0);
  });}finally{cleanup(x);}
});

for(const point of ['migration','authorization'] as const)test(`composed host fences ambiguous ${point} commit across reopen`,async()=>{
  const x=setup(),old=DatabaseSync.prototype.exec;try{writeHostRecords(x);await spawns(async count=>{
    let commits=0;DatabaseSync.prototype.exec=function(sql:string){const result=old.call(this,sql);if(sql==='COMMIT'&&++commits===(point==='migration'?2:3))throw Error('fictional ambiguous commit');return result;};
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);DatabaseSync.prototype.exec=old;assert.equal(count(),0);
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);assert.equal(count(),0);
    const l=open(x,cap(x));try{const state=l.snapshot();assert.deepEqual(state.attempts[0],x.source.attempts[0]);assert.equal(state.capacity,2);
      assert.equal(state.attempts[1].phase,point==='migration'?'intent':'authorized');}finally{l.close();}
  });}finally{DatabaseSync.prototype.exec=old;cleanup(x);}
});

test('ambiguous approval-fence commit never reaches migration and blocks the original approval',async()=>{
  const x=setup(),old=DatabaseSync.prototype.exec;try{writeHostRecords(x);await spawns(async count=>{
    let injected=false;DatabaseSync.prototype.exec=function(sql:string){const result=old.call(this,sql);if(sql==='COMMIT'&&!injected){injected=true;throw Error('fictional uncertain fence');}return result;};
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);DatabaseSync.prototype.exec=old;assert.equal(injected,true);assert.equal(count(),0);
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);const l=open(x,cap(x));try{assert.deepEqual(l.snapshot(),x.source);}finally{l.close();}
    const inspected=inspectBootstrapFixtureReadOnly(x.f,x.decision.executionApprovalId);assert.equal(inspected.version,1);assert.equal(inspected.sourceConsistent,true);
    assert.equal(inspected.fencePresent,true);assert.equal(inspected.spentApprovalMatch,true);assert.equal(JSON.stringify(inspected).includes(x.decision.executionApprovalId),false);
  });}finally{DatabaseSync.prototype.exec=old;cleanup(x);}
});

test('an initial fence failure before commit is unresolved and does not claim a persisted consumption',async()=>{
  const x=setup(),old=DatabaseSync.prototype.exec;try{writeHostRecords(x);await spawns(async count=>{
    let injected=false;DatabaseSync.prototype.exec=function(sql:string){if(sql==='COMMIT'&&!injected){injected=true;throw Error('fictional precommit failure');}return old.call(this,sql);};
    await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);DatabaseSync.prototype.exec=old;assert.equal(injected,true);assert.equal(count(),0);
    const checked=inspectBootstrapFixtureReadOnly(x.f,x.decision.executionApprovalId);assert.equal(checked.version,1);assert.equal(checked.fencePresent,false);
    assert.equal(checked.spentApprovalMatch,false);assert.equal(checked.dispatchEligible,false);
    // Recovery is an explicit new trusted decision; absence alone is not a retry.
    const path=join(x.f.root,'bootstrap-fixture.json'),r=JSON.parse(readFileSync(path,'utf8'));r.decision.executionApprovalId=randomUUID();
    r.decision.decisions.execution.evidenceDigest=sha('new fictional recovery authorization');writeFileSync(path,JSON.stringify(r));
    const out=await runBootstrapFixtureHost(x.f);assert.equal(out.durability,'recorded');assert.equal(count(),1);
  });}finally{DatabaseSync.prototype.exec=old;cleanup(x);}
});

test('approval fenced before interruption cannot be reused after reopen',async()=>{
  const x=setup(),c=cap(x);let l=open(x,c);try{await spawns(async count=>{
    l.prepareBootstrapApproval();assert.deepEqual(l.snapshot(),x.source);l.close();l=open(x,c);
    assert.throws(()=>l.migrateBootstrapFixture());await assert.rejects(()=>executeBootstrapFixture(l,x.binding,x.input,x.id));assert.equal(count(),0);
  });}finally{l.close();cleanup(x);}
});

test('composed host denies a changed exact source before any subprocess',async()=>{
  const x=setup();try{writeHostRecords(x);const path=join(x.f.root,'bootstrap-fixture.json'),r=JSON.parse(readFileSync(path,'utf8'));
    r.source.attempts[0].binding.baseline='different';r.source.attempts[0].bindingDigest=digest(r.source.attempts[0].binding);r.decision.sourceDigest=digest(r.source);writeFileSync(path,JSON.stringify(r));
    await spawns(async count=>{await assert.rejects(()=>runBootstrapFixtureHost(x.f),/denied/);assert.equal(count(),0);});
  }finally{cleanup(x);}
});

test('composed host invalidation aborts the inert process and does not disclose bytes',async()=>{
  const x=setup(),old=childProcess.spawn;let calls=0,timer:ReturnType<typeof setTimeout>|undefined;try{writeHostRecords(x);
    (childProcess as any).spawn=(...args:any[])=>{calls++;const p=(old as any)(...args);timer=setTimeout(()=>writeFileSync(join(x.f.root,'fixture-incident.md'),'changed during fixture'),10);return p;};syncBuiltinESMExports();
    let value:any;try{value=await runBootstrapFixtureHost(x.f);}catch{value={status:'denied'};}
    assert.equal(calls,1);assert.notEqual(value.durability,'recorded');assert.equal('stdout' in value,false);assert.equal('stderr' in value,false);
  }finally{if(timer)clearTimeout(timer);(childProcess as any).spawn=old;syncBuiltinESMExports();cleanup(x);}
});

test('locked read-only recovery interprets an unobserved authorized attempt without current approval',()=>{
  const x=setup(),c=cap(x),l=open(x,c);const old=Date.now;try{
    l.migrateBootstrapFixture();l.authorizeLaunch(x.id,x.binding);const state=l.snapshot();
    assert.throws(()=>inspectBootstrapFixtureReadOnly(x.f),/inspection denied/);l.close();
    const files=['consult.sqlite','writer.sqlite','consult.initialized'].map(n=>join(x.f.root,n)),before=files.map(p=>sha(readFileSync(p).toString('hex')));
    Date.now=()=>x.decision.expiresAt+1;assert.equal(inspectBootstrapSnapshot(state,x.f.rootDigest).unresolved,true);
    const result=inspectBootstrapFixtureReadOnly(x.f);assert.equal(result.version,3);assert.equal(result.phase,'authorized');assert.equal(result.unresolved,true);assert.equal(result.dispatchEligible,false);
    assert.equal(result.sourceConsistent,true);assert.equal(result.fencePresent,true);assert.equal(result.fenceConsistent,true);assert.equal(result.spentApprovalMatch,true);
    assert.deepEqual(files.map(p=>sha(readFileSync(p).toString('hex'))),before);
  }finally{Date.now=old;l.close();cleanup(x);}
});

test('read-only recovery flags a missing V3 approval fence without exposing identifiers',()=>{
  const x=setup(),c=cap(x),l=open(x,c);try{
    l.migrateBootstrapFixture();l.authorizeLaunch(x.id,x.binding);l.close();
    const db=new DatabaseSync(join(x.f.root,'consult.sqlite'));try{db.exec('DROP TABLE bootstrap_approval_fence');}finally{db.close();}
    const result=inspectBootstrapFixtureReadOnly(x.f);assert.equal(result.version,3);assert.equal(result.sourceConsistent,true);
    assert.equal(result.fencePresent,false);assert.equal(result.fenceConsistent,false);assert.equal(result.spentApprovalMatch,false);assert.equal(result.dispatchEligible,false);
    assert.equal(JSON.stringify(result).includes(x.decision.executionApprovalId),false);
  }finally{l.close();cleanup(x);}
});

test('read-only recovery denies malformed persisted approval-fence identities',()=>{
  const x=setup(),db=new DatabaseSync(join(x.f.root,'consult.sqlite'));try{
    db.exec('CREATE TABLE bootstrap_approval_fence (id TEXT PRIMARY KEY CHECK(length(id)=64)) STRICT');
    db.prepare('INSERT INTO bootstrap_approval_fence(id) VALUES(?)').run('g'.repeat(64));db.close();
    assert.throws(()=>inspectBootstrapFixtureReadOnly(x.f,x.decision.executionApprovalId),/inspection denied/);
  }finally{try{db.close();}catch{}cleanup(x);}
});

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
      (y:any)=>{y.binding.authorityGeneration=y.source.attempts[0].binding.authorityGeneration;y.decision.bindingDigest=digest(y.binding);},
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

test('exit observed with known absent spawn is rejected without a private result',async()=>{
  const x=setup(),c=cap(x),l=open(x,c);try{
    l.migrateBootstrapFixture();l.authorizeLaunch(x.id,x.binding);
    assert.throws(()=>l.observe(x.id,{localClosure:'unknown',outcome:'unknown',resultDigest:null,spawnObserved:false,exitObserved:true,closeObserved:false,exitCode:0,signal:null,reason:'unknown'}),/integrity/);
    assert.equal(l.snapshot().attempts[1].phase,'authorized');
  }finally{l.close();cleanup(x);}
});

test('legitimate incomplete process evidence stays unknown and cannot be dispatched after restart',()=>{
  const x=setup(),c=cap(x);let l=open(x,c);try{
    l.migrateBootstrapFixture();l.authorizeLaunch(x.id,x.binding);
    l.observe(x.id,{localClosure:'unknown',outcome:'unknown',resultDigest:null,spawnObserved:true,exitObserved:false,closeObserved:false,exitCode:null,signal:null,reason:'unknown'});
    assert.equal(l.snapshot().attempts[1].phase,'unknown');l.close();l=open(x,c);assert.equal(l.snapshot().attempts[1].outcome,'unknown');
    assert.throws(()=>l.authorizeLaunch(x.id,x.binding),/recovery denied/);
  }finally{l.close();cleanup(x);}
});

for(const failure of ['rollback','ambiguous'] as const)test(`${failure} migration commit does not authorize a fixture launch`,async()=>{
  const x=setup(),c=cap(x);let l=open(x,c),db:DatabaseSync|undefined;const old=DatabaseSync.prototype.exec;
  try{await spawns(async count=>{
    if(failure==='rollback'){db=new DatabaseSync(join(x.f.root,'consult.sqlite'));db.exec("CREATE TRIGGER reject_bootstrap BEFORE UPDATE ON state WHEN NEW.payload LIKE '%bootstrap_migration%' BEGIN SELECT RAISE(ABORT,'fixture failure'); END");}
    else {let commits=0;DatabaseSync.prototype.exec=function(sql:string){const result=old.call(this,sql);if(sql==='COMMIT'&&++commits===2)throw Error('fixture uncertain commit');return result;};}
    assert.throws(()=>l.migrateBootstrapFixture());DatabaseSync.prototype.exec=old;
    await assert.rejects(()=>executeBootstrapFixture(l,x.binding,x.input,x.id));assert.equal(count(),0);if(db){db.exec('DROP TRIGGER reject_bootstrap');db.close();db=undefined;}l.close();
    l=open(x,c);const s=l.snapshot();assert.deepEqual(s.attempts[0],x.source.attempts[0]);assert.equal(s.capacity,failure==='rollback'?1:2);
    assert.throws(()=>l.migrateBootstrapFixture());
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
