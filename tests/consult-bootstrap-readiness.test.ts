import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {digest} from '../src/contracts.ts';
import {ConsultLedger,consultBindingDigest} from '../src/consult/ledger.ts';
import {fixtureBindingData,executeOfficialAttempt} from '../src/consult/claude-cli.ts';
import {SyntheticConsultSession,syntheticPacketDigest} from '../src/consult/synthetic-session.ts';
import {bootstrapEvidence,syntheticBootstrapManifest} from '../src/consult/bootstrap-readiness.ts';

const sha=(x:string)=>createHash('sha256').update(x).digest('hex');
function setup(){
  const now=Date.now(),root=realpathSync(mkdtempSync(join(tmpdir(),'dco-r16-'))),rootBinding=sha('synthetic-session-root');
  const ledger=new ConsultLedger(root,'create',{rootBinding,capacity:2,authorize:()=>true});
  const priorId=randomUUID(),oldInput='historical synthetic input';
  const oldBinding={taskId:'legacy',inputDigest:sha(oldInput),artifactDigest:null,resource:'inert-resource',authorityGeneration:1,
    ...fixtureBindingData('normal'),model:'inert-model',disclosureDigest:sha('prior synthetic authority'),recipient:'inert-host',baseline:'legacy',worktree:'inert-worktree',reviewOf:null};
  ledger.begin(oldBinding,1,priorId);ledger.consumeLaunch(ledger.authorizeLaunch(priorId,oldBinding));
  ledger.observe(priorId,{localClosure:'observed',outcome:'unknown',resultDigest:null,spawnObserved:true,exitObserved:true,closeObserved:true,exitCode:null,signal:'SIGTERM',reason:'cancelled'});
  const source=ledger.snapshot(),refs=['incident','observation'].map(x=>({id:'synthetic:'+x,record:'synthetic '+x,digest:sha('synthetic '+x)}));
  ledger.migrateSynthetic(consultBindingDigest(source),refs,{[priorId]:sha('legacy-distinct')});ledger.close();
  const grant:any={id:'fixture-grant',resource:'inert-resource',authority:'synthetic-authority',purpose:'offline-test',classification:'public-synthetic',scope:'P0-no-tools',
    recipient:'synthetic-coordinator',agent:'synthetic-agent',session:'synthetic-session',envelope:'synthetic-echo-only',generation:1,expiresAt:now+90000,revoked:false,
    capacity:2,maxTasks:2,overlap:true,bootstrapManifestDigest:null,retained:[{attempt:priorId,allocation:1}],allowedTargets:['coordinator','result-observer','session-history']};
  const evidence=['authority','configuration','economic','route','disclosure'].map(kind=>({kind,source:'fixture-source',provenance:'hand-authored',
    resource:'inert-resource',purpose:'offline-test',observedAt:now-1000,expiresAt:now+90000,status:'current',complete:true,invalidated:false}));
  const input='synthetic bootstrap input';
  const packet:any={taskId:'bootstrap-one',baseline:'fixture-base',logicalId:'synthetic-logical',attemptId:randomUUID(),resourceId:'inert-resource',provider:'synthetic-process',
    adapterVersion:'synthetic-v1',grantId:grant.id,inputHashes:{input:digest(input)},inputContents:{input},reviewTarget:null,reviewContent:null,effectiveScope:[],
    deadline:new Date(now+60000).toISOString(),request:{mode:'consult',objective:'synthetic schema',bottleneck:'synthetic',facts:[],inputRefs:['input'],requestedScope:[],acceptanceCriteria:['inspect']}};
  grant.bootstrapManifestDigest=syntheticPacketDigest(packet);
  const next=structuredClone(packet);next.taskId='later';next.logicalId='later-logical';next.attemptId=randomUUID();
  const entries:any={legacy:{packetDigest:'0'.repeat(64),input:oldInput,distinctness:'legacy-distinct'},
    'bootstrap-one':{packetDigest:syntheticPacketDigest(packet),input,distinctness:'bootstrap-distinct',mode:'invalid-utf8'},
    later:{packetDigest:syntheticPacketDigest(next),input,distinctness:'later-distinct'}};
  const runtime=new SyntheticConsultSession(root,'resume',grant,evidence as any,entries);
  const binding={taskId:packet.taskId,inputDigest:sha(input),artifactDigest:null,resource:'inert-resource',authorityGeneration:grant.generation,
    ...fixtureBindingData('invalid-utf8',5000),model:'inert-model',disclosureDigest:digest({grant,evidence,packetDigest:digest(packet)}),recipient:grant.recipient,
    baseline:packet.baseline,worktree:'inert-worktree',reviewOf:null};
  const manifest=syntheticBootstrapManifest(packet,binding,runtime.state(),grant),manifestDigest=digest(manifest);
  const contract={manifest,evidence:Object.entries(bootstrapEvidence).map(([kind,assertion])=>({kind,assertion,manifestDigest,resource:'inert-resource',source:'synthetic-fixture',observedAt:now-1000,expiresAt:now+90000}))};
  return {root,runtime,contract,packet,next,source,priorId,grant,evidence,entries};
}
function cleanup(x:ReturnType<typeof setup>){x.runtime.close();const parent=realpathSync(tmpdir());assert.equal(x.root.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(x.root.slice(parent.length+1),/^dco-r16-[A-Za-z0-9]+$/);rmSync(x.root,{recursive:true,force:true});}
async function countSpawns<T>(action:(count:()=>number)=>Promise<T>){const original=childProcess.spawn;let calls=0;
  try{(childProcess as any).spawn=(...args:any[])=>{calls++;return (original as any)(...args);};syncBuiltinESMExports();return await action(()=>calls);}
  finally{(childProcess as any).spawn=original;syncBuiltinESMExports();}}

test('exact synthetic contract preserves migrated history, quarantines bounded bytes and fences replay',async()=>{
  const x=setup();try{await countSpawns(async count=>{
    const result=await x.runtime.bootstrapReadiness(x.packet,x.contract);assert.equal(count(),1);assert.equal(result.status,'quarantined_synthetic_bootstrap');
    const state=x.runtime.state();assert.deepEqual(state.attempts[0],x.source.attempts[0]);assert.deepEqual(state.events.slice(0,3),x.source.events);
    assert.equal(state.capacity,2);assert.equal(state.attempts[0].allocation,1);assert.equal(state.attempts[1].allocation,1);assert.equal(state.releases.length,0);
    for(const a of state.attempts){assert.equal(a.outcome,'unknown');for(const k of ['remote','effects','usage','billing'])assert.equal(a[k],'unknown');}
    const bytes=x.runtime.inspectSyntheticBootstrap(result.attempt,x.packet);assert.ok(bytes.length>0&&bytes.length<=65536);assert.throws(()=>new TextDecoder('utf-8',{fatal:true}).decode(bytes));bytes.fill(0);
    assert.throws(()=>x.runtime.inspectSyntheticBootstrap(result.attempt,x.packet),/denied/);
    assert.throws(()=>x.runtime.stageToScriptedHost(result.attempt,x.packet,{} as any),/denied/);
    await assert.rejects(()=>x.runtime.bootstrapReadiness(x.packet,x.contract),/bootstrap fences/);await assert.rejects(()=>x.runtime.consult(x.next),/bootstrap fences/);
    x.runtime.close();x.runtime=new SyntheticConsultSession(x.root,'resume',x.grant,x.evidence as any,x.entries);
    await assert.rejects(()=>x.runtime.consult(x.next),/bootstrap fences/);await assert.rejects(()=>x.runtime.bootstrapReadiness(x.packet,x.contract),/bootstrap fences/);assert.equal(count(),1);
  });}finally{cleanup(x);}
});

test('missing, stale, conflicting, wrong identity and legacy authority cannot dispatch',async()=>{
  const x=setup();try{await countSpawns(async count=>{
    const changes=[(c:any)=>c.evidence.pop(),(c:any)=>c.evidence[0].expiresAt=Date.now()-1,(c:any)=>c.evidence[1].assertion='denied',
      (c:any)=>c.evidence[2].manifestDigest='0'.repeat(64),(c:any)=>c.manifest.route='official-cli',
      (c:any)=>c.evidence[3].resource='other', (c:any)=>c.evidence[4].source='legacy-private-p0'];
    for(const change of changes){const c=structuredClone(x.contract);change(c);await assert.rejects(()=>x.runtime.bootstrapReadiness(x.packet,c));}
    for(let i=0;i<x.contract.evidence.length;i++){const c=structuredClone(x.contract);c.evidence[i].assertion='not-authorized';await assert.rejects(()=>x.runtime.bootstrapReadiness(x.packet,c));}
    await assert.rejects(()=>x.runtime.bootstrapReadiness(x.packet,undefined));assert.equal(count(),0);assert.equal(x.runtime.state().attempts.length,1);
    await assert.rejects(()=>executeOfficialAttempt({} as any,{} as any));assert.equal(count(),0);
  });}finally{cleanup(x);}
});

for(const failure of ['rollback','ambiguous'] as const)test(`${failure} launch authorization cannot create a fixture process`,async()=>{
  const x=setup(),db=new DatabaseSync(join(x.root,'consult.sqlite')),original=DatabaseSync.prototype.exec;let commits=0;
  try{await countSpawns(async count=>{
    if(failure==='rollback')db.exec(`CREATE TRIGGER deny_launch BEFORE UPDATE ON state WHEN NEW.payload LIKE '%"attempt":"${x.packet.attemptId}","type":"launch_authorized"%' BEGIN SELECT RAISE(ABORT,'fixture denial'); END`);
    else DatabaseSync.prototype.exec=function(sql:string){const result=original.call(this,sql);if(sql==='COMMIT'&&++commits===2)throw Error('fixture ambiguous commit');return result;};
    await assert.rejects(()=>x.runtime.bootstrapReadiness(x.packet,x.contract));DatabaseSync.prototype.exec=original;
    assert.equal(count(),0);const state=x.runtime.state();assert.deepEqual(state.attempts[0],x.source.attempts[0]);assert.equal(state.releases.length,0);
    assert.equal(state.attempts.length,2);assert.equal(state.attempts[1].launchConsumed,failure==='ambiguous');
    await assert.rejects(()=>x.runtime.bootstrapReadiness(x.packet,x.contract));assert.equal(count(),0);
  });}finally{DatabaseSync.prototype.exec=original;db.close();cleanup(x);}
});
