import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {join,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {ConsultLedger} from '../src/consult/ledger.ts';
import {executeFixtureAttempt,executeOfficialAttempt,fixtureBindingData,persistQuarantinedObservation,realLedgerPolicy} from '../src/consult/claude-cli.ts';
import {validateOperatorRecord} from '../src/consult/host-approval.ts';
import {p0Argv,P0_INPUT_SHA256,P0_EXECUTABLE_SHA256,P0_LIMITS} from '../src/consult/p0-manifest.ts';

const h=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const inputHash=(x:string)=>createHash('sha256').update(x).digest('hex');
function cleanup(root:string){const real=realpathSync(root),base=realpathSync(tmpdir());assert.ok(real.toLowerCase().startsWith((base+sep).toLowerCase()));
  assert.match(real.slice(base.length+1),/^dco-continuation-[A-Za-z0-9]+$/);rmSync(real,{recursive:true,force:true});}
function setup(root:string){
  const privateRoot=h('private-root'),resource='inert-resource',rootBinding=h({root:privateRoot,resource});let admitted:string|undefined,launchAllowed=true;
  const authorize=(_b:any,action:string,e:any)=>action==='continuation'?!!admitted&&h(e.decision)===admitted:action==='launch'?launchAllowed:action==='intent';
  const policy={rootBinding,capacity:1,authorize},ledger=new ConsultLedger(root,'create',policy),priorId=randomUUID(),newId=randomUUID();
  const common={inputDigest:inputHash('fixture'),artifactDigest:null,resource,authorityGeneration:1,...fixtureBindingData('normal'),model:'inert-model',
    disclosureDigest:h('disclosure'),recipient:'host',baseline:'baseline',worktree:privateRoot,reviewOf:null};
  const original={taskId:'p0-'+priorId,...common},prior=ledger.begin(original,1,priorId),permit=ledger.authorizeLaunch(prior,original);ledger.consumeLaunch(permit);
  ledger.observe(prior,{localClosure:'observed',outcome:'unknown',resultDigest:null,spawnObserved:true,exitObserved:true,closeObserved:true,exitCode:null,signal:'SIGTERM',reason:'cancelled'});
  const before=ledger.snapshot(),binding={...original,taskId:'p0-'+newId,authorityGeneration:2},now=Date.now();
  const decision={version:1,purpose:'private-p0-linked-continuation',priorAttemptId:priorId,priorAttemptDigest:h(before.attempts[0]),expectedStateDigest:h(before),
    rootBinding,resourceDigest:resource,privateRootDigest:privateRoot,previousCapacity:1,priorAllocation:1,newCapacity:2,newAllocation:1,newAttemptId:newId,
    approvalId:randomUUID(),authorityGeneration:2,inputDigest:binding.inputDigest,argvDigest:binding.argvDigest,limitsDigest:binding.limitsDigest,
    executableDigest:binding.executableDigest,executablePathDigest:h('executable path'),model:binding.model,subscriptionRoute:'subscription',
    configurationDigest:h('configuration'),configurationCoverageDigest:h('coverage'),authorityEvidenceDigest:h('authority'),
    authenticationEvidenceDigest:h('authentication'),clientStorageEvidenceDigest:h('client storage'),riskEvidenceDigest:h('risk'),disclosureDigest:binding.disclosureDigest,
    policyEvidenceDigest:h('policy'),overlapAuthorityEvidenceDigest:h('overlap'),allocationAuthorityEvidenceDigest:h('allocation authority'),localStopEvidenceDigest:h('local stop'),integrityEvidenceDigest:h('integrity'),
    policyDecision:'owner-adopted-r13-b2',overlapDecision:'operator-verified-permitted',allocationDecision:'operator-verified-additional-allocation',localStopDecision:'operator-verified-local-stop',
    integrityDecision:'operator-verified-no-conflict',observedAt:now-10,issuedAt:now-5,expiresAt:now+60000};
  admitted=h(decision);return {ledger,policy,priorId,newId,before,binding,decision,admit:(d:any)=>{admitted=h(d);},setLaunch:(v:boolean)=>{launchAllowed=v;}};
}

test('linked continuation commits cumulative capacity and reservation through the shared inert creator',async()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-continuation-')),x=setup(root);
  try{
    const result=await executeFixtureAttempt(x.ledger,x.binding,'fixture',{},x.decision);assert.ok(result.capture);
    assert.equal(result.capture.evidence.spawnObserved,true);assert.equal(persistQuarantinedObservation(x.ledger,result.attempt,result.capture),true);result.capture.discard();
    const s=x.ledger.snapshot();assert.equal(s.capacity,2);assert.equal(s.attempts.length,2);
    assert.deepEqual(s.attempts[0],x.before.attempts[0]);assert.equal(JSON.stringify(s.attempts[0]),JSON.stringify(x.before.attempts[0]));
    assert.deepEqual(s.events.slice(0,3),x.before.events);
    assert.equal(s.attempts[1].continuation.priorAttemptId,x.priorId);assert.equal(s.attempts[1].allocation,1);
    assert.equal(s.attempts[0].allocation,1);assert.equal(s.attempts[0].remote,'unknown');assert.equal(s.attempts[1].outcome,'unknown');
    assert.deepEqual(s.events.slice(3).map((e:any)=>e.type),['continuation_policy','intent','launch_authorized','observation']);
    assert.throws(()=>x.ledger.beginContinuation(x.binding,x.decision),/prior state|denied/);
    assert.throws(()=>x.ledger.begin({...x.binding,taskId:'third'},1),/denied|overlap|capacity/);
  }finally{x.ledger.close();cleanup(root);}
});

test('changed historical Attempt is rejected even if the synthetic state checksum is recomputed',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-continuation-')),x=setup(root);
  try{
    x.ledger.beginContinuation(x.binding,x.decision);x.ledger.close();const db=new DatabaseSync(join(root,'consult.sqlite'));
    try{const row=db.prepare('SELECT payload FROM state WHERE id=1').get() as any,state=JSON.parse(row.payload);
      state.attempts[0].processObservation.reason='closed';const payload=JSON.stringify(state);
      db.prepare('UPDATE state SET payload=?,checksum=? WHERE id=1').run(payload,createHash('sha256').update(payload).digest('hex'));
    }finally{db.close();}
    assert.throws(()=>new ConsultLedger(root,'resume',x.policy),/binding/);
  }finally{x.ledger.close();cleanup(root);}
});

test('invalid, stale, unbound or unauthorized decisions do not modify prior state',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-continuation-')),x=setup(root);
  try{
    assert.throws(()=>x.ledger.beginContinuation(x.binding,undefined),/denied/);
    const cases=[{overlapDecision:'unknown'},{allocationDecision:'unknown'},{localStopDecision:'unknown'},{integrityDecision:'conflict'},{policyDecision:'unknown'},
      {overlapAuthorityEvidenceDigest:'missing'},{allocationAuthorityEvidenceDigest:'missing'},{localStopEvidenceDigest:'missing'},{integrityEvidenceDigest:'missing'},
      {priorAttemptId:randomUUID()},{priorAttemptDigest:h('wrong')},{expectedStateDigest:h('wrong')},{rootBinding:h('wrong')},
      {resourceDigest:h('other')},{privateRootDigest:h('other')},{newAttemptId:randomUUID()},{newCapacity:3},{priorAllocation:0},
      {authorityGeneration:1},{model:'different-model'},{expiresAt:Date.now()-1},{observedAt:Date.now()-3600001},{riskEvidenceDigest:'unknown'}];
    for(const change of cases){const d={...x.decision,...change};x.admit(d);assert.throws(()=>x.ledger.beginContinuation(x.binding,d),/denied/);assert.deepEqual(x.ledger.snapshot(),x.before);}
    x.admit({other:true});assert.throws(()=>x.ledger.beginContinuation(x.binding,x.decision),/denied/);
    assert.throws(()=>x.ledger.begin(x.binding,1),/overlap|capacity|denied/);
    assert.throws(()=>x.ledger.beginContinuation({...x.binding,taskId:'disguised'},x.decision),/denied/);assert.deepEqual(x.ledger.snapshot(),x.before);
  }finally{x.ledger.close();cleanup(root);}
});

test('missing local closure, conflicting effects and integrity suspensions deny a continuation',()=>{
  for(const mode of ['closure','effects','suspension'] as const){
    const root=mkdtempSync(join(tmpdir(),'dco-continuation-')),x=setup(root);
    try{
      if(mode==='suspension')x.ledger.suspend('ledger',null,'inert conflict');
      else{
        x.ledger.close();const db=new DatabaseSync(join(root,'consult.sqlite'));try{const row=db.prepare('SELECT payload FROM state WHERE id=1').get() as any;
          const state=JSON.parse(row.payload);if(mode==='closure'){state.attempts[0].localClosure='unknown';state.attempts[0].processObservation.closeObserved=false;}
          else state.attempts[0].effects='observed-conflict';
          const payload=JSON.stringify(state);db.prepare('UPDATE state SET payload=?,checksum=? WHERE id=1').run(payload,createHash('sha256').update(payload).digest('hex'));
        }finally{db.close();}x.ledger=new ConsultLedger(root,'resume',x.policy);
      }
      const before=x.ledger.snapshot(),d={...x.decision,expectedStateDigest:h(before),priorAttemptDigest:h(before.attempts[0])};x.admit(d);
      assert.throws(()=>x.ledger.beginContinuation(x.binding,d),/denied/);assert.deepEqual(x.ledger.snapshot(),before);
    }finally{x.ledger.close();cleanup(root);}
  }
});

test('lost launch authority after the atomic reservation retains both allocations without a permit',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-continuation-')),x=setup(root);
  try{
    x.ledger.beginContinuation(x.binding,x.decision);x.setLaunch(false);
    assert.throws(()=>x.ledger.authorizeLaunch(x.newId,x.binding),/denied/);
    const state=x.ledger.snapshot();assert.deepEqual(state.attempts[0],x.before.attempts[0]);
    assert.equal(state.attempts[1].phase,'intent');assert.equal(state.attempts[1].launchConsumed,false);
    assert.equal(state.attempts[0].allocation+state.attempts[1].allocation,2);
  }finally{x.ledger.close();cleanup(root);}
});

test('failed atomic transition leaves no extra capacity; restart after commit preserves the bound reservation',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-continuation-')),x=setup(root),db=new DatabaseSync(join(root,'consult.sqlite'));
  try{
    db.exec("CREATE TRIGGER fail_continuation BEFORE UPDATE ON state BEGIN SELECT RAISE(ABORT,'inert failure'); END");
    assert.throws(()=>x.ledger.beginContinuation(x.binding,x.decision),/failure/);assert.deepEqual(x.ledger.snapshot(),x.before);
    db.exec('DROP TRIGGER fail_continuation');assert.throws(()=>x.ledger.beginContinuation(x.binding,x.decision),/failed/);x.ledger.close();
    let resumed=new ConsultLedger(root,'resume',x.policy);assert.deepEqual(resumed.snapshot(),x.before);
    resumed.beginContinuation(x.binding,x.decision);const committed=resumed.snapshot();assert.equal(committed.capacity,2);assert.equal(committed.attempts[1].phase,'intent');resumed.close();
    resumed=new ConsultLedger(root,'resume',x.policy);try{
      const state=resumed.snapshot();assert.deepEqual(state.attempts[0],x.before.attempts[0]);assert.equal(state.attempts[1].allocation,1);
      assert.throws(()=>resumed.beginContinuation(x.binding,x.decision),/prior state|denied/);
      const ticket=resumed.authorizeLaunch(x.newId,x.binding);resumed.consumeLaunch(ticket);assert.throws(()=>resumed.consumeLaunch(ticket),/unavailable/);
    }finally{resumed.close();}
    resumed=new ConsultLedger(root,'resume',x.policy);try{const state=resumed.snapshot();assert.equal(state.attempts[1].phase,'unknown');
      assert.deepEqual(state.attempts[0],x.before.attempts[0]);assert.equal(state.attempts[0].allocation+state.attempts[1].allocation,2);
      assert.throws(()=>resumed.begin({...x.binding,taskId:'third'},1),/denied|unresolved|overlap|capacity/);
    }finally{resumed.close();}
  }finally{db.close();x.ledger.close();cleanup(root);}
});

test('abrupt process exit after continuation intent or launch authorization preserves the exact reservations',()=>{
  const script=`import {readFileSync} from 'node:fs';
import {ConsultLedger} from './src/consult/ledger.ts';
const p=JSON.parse(readFileSync(0,'utf8'));
const authorize=(_b,action,e)=>action==='continuation'?JSON.stringify(e.decision)===JSON.stringify(p.decision):['intent','launch'].includes(action);
const ledger=new ConsultLedger(p.root,'resume',{rootBinding:p.rootBinding,capacity:1,authorize});
ledger.beginContinuation(p.binding,p.decision);
if(p.mode==='authorized')ledger.authorizeLaunch(p.decision.newAttemptId,p.binding);
process.exit(73);`;
  for(const mode of ['intent','authorized']){
    const root=mkdtempSync(join(tmpdir(),'dco-continuation-')),x=setup(root);x.ledger.close();
    try{
      const child=spawnSync(process.execPath,['--no-warnings','--input-type=module','-e',script],{encoding:'utf8',timeout:10000,
        input:JSON.stringify({root,rootBinding:x.policy.rootBinding,binding:x.binding,decision:x.decision,mode})});
      assert.equal(child.status,73,child.stderr);const resumed=new ConsultLedger(root,'resume',x.policy);
      try{const state=resumed.snapshot();assert.deepEqual(state.attempts[0],x.before.attempts[0]);assert.equal(state.capacity,2);
        assert.equal(state.attempts[0].allocation,1);assert.equal(state.attempts[1].allocation,1);
        assert.equal(state.attempts[1].phase,mode==='authorized'?'unknown':'intent');
        assert.throws(()=>resumed.beginContinuation(x.binding,x.decision),/prior state|denied/);
        assert.throws(()=>resumed.begin({...x.binding,taskId:'third'},1),/denied|unresolved|overlap|capacity/);
      }finally{resumed.close();}
    }finally{cleanup(root);}
  }
});

test('ordinary callers cannot manufacture a real continuation capability',async()=>{
  for(const value of [{},{continuation:true},{resource:'real',attemptId:randomUUID()}]){
    assert.throws(()=>realLedgerPolicy(value,'C:\\fixture'),/denied/);await assert.rejects(()=>executeOfficialAttempt(value),/denied/);
  }
});

test('host continuation record binds fresh policy, economic controls, manifest and exact attempt',async()=>{
  const now=Date.now(),model='claude-sonnet-5-5',executablePath='C:\\fixture\\claude.exe',attemptId=randomUUID(),approvalId=randomUUID();
  const base={version:1,purpose:'private-p0',attemptId,approvalId,authorityGeneration:2,resourceDigest:h('resource'),authorityEvidenceDigest:h('authority'),
    authenticationEvidenceDigest:h('authentication'),clientStorageEvidenceDigest:h('storage'),configurationDigest:h('config'),configurationCoverageDigest:h('coverage'),
    executablePath,executablePathDigest:h(executablePath),executableDigest:P0_EXECUTABLE_SHA256,privateRootDigest:h('root'),disclosureDigest:h('disclosure'),
    inputDigest:P0_INPUT_SHA256,argvDigest:h(p0Argv(model)),limitsDigest:h(P0_LIMITS),model,subscriptionRoute:'subscription',authorityDecision:'operator-verified',
    riskDecision:'operator-verified-credits-disabled',authenticationDecision:'operator-verified-child-route',configurationDecision:'operator-verified',
    storageDecision:'operator-verified-private-nonsync',clientStorageDecision:'operator-verified-private',executionApproval:'approved',ledgerLifecycle:'resume',
    issuedAt:now-5,expiresAt:now+60000};
  const economicControl={version:1,purpose:base.purpose,attemptId,approvalId,resourceDigest:base.resourceDigest,authorityEvidenceDigest:base.authorityEvidenceDigest,
    authenticationEvidenceDigest:base.authenticationEvidenceDigest,authorityGeneration:base.authorityGeneration,configurationDigest:base.configurationDigest,
    configurationCoverageDigest:base.configurationCoverageDigest,disclosureDigest:base.disclosureDigest,privateRootDigest:base.privateRootDigest,
    executablePathDigest:base.executablePathDigest,model,inputDigest:base.inputDigest,argvDigest:base.argvDigest,limitsDigest:base.limitsDigest,
    executableDigest:base.executableDigest,subscriptionRoute:'subscription',usageCredits:'operator-attested-disabled',paidFallback:'prohibited',
    resourceAuthority:'operator-attested-control-reliance',observedAt:now-10,expiresAt:base.expiresAt};
  const riskEvidenceDigest=h(economicControl),continuation={version:1,purpose:'private-p0-linked-continuation',priorAttemptId:randomUUID(),
    priorAttemptDigest:h('prior'),expectedStateDigest:h('state'),rootBinding:h({root:base.privateRootDigest,resource:base.resourceDigest}),
    resourceDigest:base.resourceDigest,privateRootDigest:base.privateRootDigest,previousCapacity:1,priorAllocation:1,newCapacity:2,newAllocation:1,
    newAttemptId:attemptId,approvalId,authorityGeneration:base.authorityGeneration,inputDigest:base.inputDigest,argvDigest:base.argvDigest,
    limitsDigest:base.limitsDigest,executableDigest:base.executableDigest,executablePathDigest:base.executablePathDigest,model:base.model,subscriptionRoute:base.subscriptionRoute,
    configurationDigest:base.configurationDigest,configurationCoverageDigest:base.configurationCoverageDigest,authorityEvidenceDigest:base.authorityEvidenceDigest,
    authenticationEvidenceDigest:base.authenticationEvidenceDigest,clientStorageEvidenceDigest:base.clientStorageEvidenceDigest,riskEvidenceDigest,disclosureDigest:base.disclosureDigest,
    policyEvidenceDigest:h('policy'),overlapAuthorityEvidenceDigest:h('overlap'),allocationAuthorityEvidenceDigest:h('allocation authority'),localStopEvidenceDigest:h('stop'),integrityEvidenceDigest:h('integrity'),
    policyDecision:'owner-adopted-r13-b2',overlapDecision:'operator-verified-permitted',allocationDecision:'operator-verified-additional-allocation',localStopDecision:'operator-verified-local-stop',
    integrityDecision:'operator-verified-no-conflict',observedAt:now-10,issuedAt:now-5,expiresAt:base.expiresAt};
  const record={...base,riskEvidenceDigest,economicControl,continuation},valid=validateOperatorRecord(record,now);
  await assert.rejects(()=>executeOfficialAttempt(valid),/denied/);
  for(const change of [{overlapDecision:'unknown'},{allocationDecision:'unknown'},{localStopDecision:'unknown'},{integrityDecision:'unknown'},
    {expectedStateDigest:'missing'},{resourceDigest:h('other')},{newAttemptId:randomUUID()},{approvalId:randomUUID()},
    {rootBinding:h('other')},{observedAt:now-3600001},{expiresAt:now}])
    assert.throws(()=>validateOperatorRecord({...record,continuation:{...continuation,...change}},now),/denied/);
  const badControl={...economicControl,paidFallback:'allowed'};
  assert.throws(()=>validateOperatorRecord({...record,economicControl:badControl,riskEvidenceDigest:h(badControl)},now),/denied/);
  assert.throws(()=>validateOperatorRecord({...record,ledgerLifecycle:'create',executionApproval:'not-authorized'},now),/denied/);
});
