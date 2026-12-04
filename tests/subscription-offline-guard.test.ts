import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,realpathSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import {digest} from '../src/contracts.ts';
import {SyntheticSubscriptionGuard,evaluateSyntheticEvidence,classifySyntheticSignal,createSyntheticDiagnostic,assessRealSubscriptionAdmission} from '../src/providers/subscription-offline-guard.ts';

function fixture(){
  const pin={resource:'r84-fixture-resource',executable:'fixture-node',version:'fixture-v1',integrity:'f'.repeat(64),configuration:'fixture-config-a',authorizationGeneration:1,billingGeneration:1,policyGeneration:1,isolationGeneration:1};
  const budget={maxDelegations:2,maxInputBytes:8192,maxOutputBytes:65536,maxDurationMs:2000,minIntervalMs:1000};
  const claims={identity:'fixture-executable',authentication:'fixture-subscription',billing:'fixture-precharge-stop',organization:'fixture-purpose',isolation:'fixture-isolation'};
  const evidence=Object.entries(claims).map(([kind,claim])=>({kind,claim,source:'synthetic-independent-fixture',resource:pin.resource,binding:digest(pin),checkedAt:10,validUntil:10000,limitations:'synthetic-only'}));
  const availability={source:'synthetic-independent-fixture',resource:pin.resource,binding:digest(pin),checkedAt:10,validUntil:10000,claim:'fixture-available'};
  return {pin,budget,evidence,availability};
}
function memoryJournal(){let state:any=null;return {load:()=>structuredClone(state),save:(s:any)=>{state=structuredClone(s);}};}
function open(){const f=fixture(),j=memoryJournal(),g=new SyntheticSubscriptionGuard(f.pin,f.budget,j,'create');return {...f,j,g};}
function sqliteJournal(db:any){return {load:()=>{const row=db.prepare('SELECT payload FROM state WHERE id=1').get() as any;return row?JSON.parse(row.payload):null;},save:(s:any)=>db.prepare('INSERT INTO state VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(JSON.stringify(s))};}

test('real-resource admission stays blocked independently of fixture evidence',()=>{
  assert.deepEqual(assessRealSubscriptionAdmission(),{eligible:false,state:'blocked',reason:'real-resource-boundary-unavailable'});
  assert.equal((assessRealSubscriptionAdmission as any)(fixture().evidence,true,'override').eligible,false);
});
test('missing, stale, conflicting and foreign economic evidence deny',()=>{
  const {pin,evidence}=fixture();
  assert.equal(evaluateSyntheticEvidence(pin,evidence.filter(e=>e.kind!=='billing'),20),false);
  assert.equal(evaluateSyntheticEvidence(pin,evidence.map(e=>e.kind==='billing'?{...e,validUntil:20}:e),20),false);
  assert.equal(evaluateSyntheticEvidence(pin,[...evidence,evidence[2]],20),false);
  assert.equal(evaluateSyntheticEvidence(pin,evidence.map(e=>e.kind==='billing'?{...e,resource:'other'}:e),20),false);
});
test('estimated budget, hidden command and self-asserted flag are not economic proof',()=>{
  const {pin,evidence}=fixture();for(const claim of ['estimated-budget','disabled-purchase-command','dco-flag'])
    assert.equal(evaluateSyntheticEvidence(pin,evidence.map(e=>e.kind==='billing'?{...e,claim}:e),20),false);
});
test('alternative authentication and non-fixture resources deny',()=>{
  const {pin,evidence}=fixture();assert.equal(evaluateSyntheticEvidence(pin,evidence.map(e=>e.kind==='authentication'?{...e,claim:'api-key'}:e),20),false);
  assert.equal(evaluateSyntheticEvidence({...pin,resource:'real-resource'},evidence,20),false);
  assert.throws(()=>new SyntheticSubscriptionGuard({...pin,executable:'claude.exe'},fixture().budget,memoryJournal(),'create'));
});
test('unknown organization or isolation evidence denies even with telemetry',()=>{
  const {g,evidence}=open();assert.equal(g.enable(evidence.filter(e=>e.kind!=='organization'),20,'available'),'blocked');
  const f=open();assert.equal(f.g.enable(f.evidence.filter(e=>e.kind!=='isolation'),20,'available'),'blocked');
});
test('optional telemetry permits only hypothetical fixture evidence',()=>{
  const {g,evidence}=open();assert.equal(g.enable(evidence,20),'eligible');assert.equal(g.snapshot().telemetry,'unknown');
  assert.equal(evaluateSyntheticEvidence(fixture().pin,evidence,20),true);
});
test('telemetry cannot rescue failed billing, nor represent unknown as available',()=>{
  const {g,evidence}=open();assert.equal(g.enable(evidence.map(e=>e.kind==='billing'?{...e,claim:'estimate'}:e),20,'available'),'blocked');
  assert.throws(()=>g.enable(evidence,20,'invalid' as any));
});
test('configuration and identity changes after committed intent fence launch',()=>{
  for(const patch of [{configuration:'fixture-config-b'},{billingGeneration:2},{authorizationGeneration:2},{policyGeneration:2},{isolationGeneration:2},{version:'other'}]){
    const {g,evidence,pin}=open();g.enable(evidence,20);const id=g.begin({},evidence,pin,21);
    assert.throws(()=>g.consumeLaunch(id,evidence,{...pin,...patch},22));assert.equal(g.snapshot().state,'unknown_in_flight');assert.equal(g.snapshot().reservation,true);
  }
});
test('one launch is consumed once and unresolved blocks subsequent attempts',()=>{
  const {g,evidence,pin}=open();g.enable(evidence,20);const id=g.begin({},evidence,pin,21);g.consumeLaunch(id,evidence,pin,22);
  assert.throws(()=>g.consumeLaunch(id,evidence,pin,22));assert.throws(()=>g.begin({},evidence,pin,23));assert.equal(g.snapshot().attempt.launched,true);
});
test('exhaustion suspends, retains in-flight reservation and never retries',()=>{
  const {g,evidence,pin,availability}=open();g.enable(evidence,20);const id=g.begin({},evidence,pin,21);g.consumeLaunch(id,evidence,pin,22);g.exhaustion();
  assert.equal(g.snapshot().state,'suspended_exhaustion');assert.equal(g.snapshot().reservation,true);
  assert.throws(()=>g.begin({},evidence,pin,5000));assert.throws(()=>g.recover(evidence,availability,5000));
});
test('recovery requires fresh independent synthetic availability and no unresolved attempt',()=>{
  const {g,evidence,availability}=open();g.enable(evidence,20);g.exhaustion();
  assert.throws(()=>g.recover(evidence,{...availability,validUntil:25},100));assert.equal(g.snapshot().state,'suspended_exhaustion');
  g.recover(evidence,availability,100);assert.equal(g.snapshot().state,'eligible');
});
test('corrupt resumed state cannot relabel exhaustion or drop its reservation',()=>{
  const {g,j,evidence,pin,budget}=open();g.enable(evidence,20);const id=g.begin({},evidence,pin,21);g.consumeLaunch(id,evidence,pin,22);g.exhaustion();
  const saved=j.load();j.save({...saved,state:'eligible'});assert.throws(()=>new SyntheticSubscriptionGuard(pin,budget,j,'resume'),/contradictory/);
  j.save({...saved,reservation:false});assert.throws(()=>new SyntheticSubscriptionGuard(pin,budget,j,'resume'),/contradictory/);
});
test('unknown and malformed signals never become exhaustion or success',()=>{
  for(const x of [null,{},'429','limit reached','fixture-exhausted ','fixture-terminal-success '])assert.equal(classifySyntheticSignal(x),'unknown');
  assert.equal(classifySyntheticSignal('fixture-exhausted'),'exhausted');assert.equal(classifySyntheticSignal('fixture-terminal-success'),'terminal_success');
});
test('trusted journal commits intent and launch before fixed synthetic subprocess',async()=>{
  const {g,j,evidence,pin}=open();g.enable(evidence,20);let observed:any;const d=createSyntheticDiagnostic(g);
  const result=await d.run({},evidence,pin,21,()=>{observed=j.load();});
  assert.equal(observed.state,'in_flight');assert.equal(observed.attempt.launched,true);assert.equal(observed.reservation,true);
  assert.equal(d.launches,1);assert.equal(result.logical,'synthetic_terminal_success');assert.equal(result.remoteQuiescence,'unknown');
  assert.equal(g.snapshot().state,'unknown_in_flight');assert.equal(g.snapshot().reservation,true);
});
test('in-flight invalidation fences late synthetic result and all subsequent launches',async()=>{
  const {g,evidence,pin}=open();g.enable(evidence,20);const d=createSyntheticDiagnostic(g,'hang');
  const result=await d.run({},evidence,pin,21,()=>assert.equal(g.revalidate(evidence.map(e=>e.kind==='billing'?{...e,claim:'fixture-paid-observed'}:e),pin,22),false));assert.equal(result.logical,'unknown');assert.equal(result.ordinaryRelease,false);
  assert.equal(g.snapshot().state,'unknown_in_flight');assert.equal(g.snapshot().reservation,true);await assert.rejects(()=>d.run({},evidence,pin,30));assert.equal(d.launches,1);
});
test('cancellation requests fixture termination and retains unknown attempt',async()=>{
  const {g,evidence,pin}=open();g.enable(evidence,20);const d=createSyntheticDiagnostic(g,'hang');
  const result=await d.run({},evidence,pin,21,()=>assert.equal(d.cancel(),true));
  assert.equal(result.logical,'unknown');assert.equal(result.remoteQuiescence,'unknown');assert.equal(g.snapshot().state,'unknown_in_flight');assert.equal(g.snapshot().reservation,true);assert.equal(d.cancel(),false);
});
test('diagnostic result contains no candidate or DSH/history publication handle',async()=>{
  const {g,evidence,pin}=open();g.enable(evidence,20);const result=await createSyntheticDiagnostic(g).run({},evidence,pin,21);
  assert.deepEqual(Object.keys(result).sort(),['attempt','localClosed','logical','ordinaryRelease','remoteEffects','remoteQuiescence','usage'].sort());
  assert.equal(JSON.stringify(result).includes('R8.4 diagnostic synthetic input'),false);assert.equal(result.ordinaryRelease,false);
});
test('fixture output over the trusted local cap is not classified as success',async()=>{
  const f=fixture(),j=memoryJournal(),g=new SyntheticSubscriptionGuard(f.pin,{...f.budget,maxOutputBytes:10},j,'create');g.enable(f.evidence,20);
  const result=await createSyntheticDiagnostic(g).run({},f.evidence,f.pin,21);assert.equal(result.logical,'unknown');assert.equal(g.snapshot().reservation,true);
});
test('model-shaped fields cannot change prompt, resource, arguments or executable',async()=>{
  for(const bad of [{text:'other'},{resource:'real'},{executable:'claude.exe'},{args:['-p']},{environment:{}}]){
    const {g,evidence,pin}=open();g.enable(evidence,20);const d=createSyntheticDiagnostic(g);await assert.rejects(()=>d.run(bad,evidence,pin,21));assert.equal(d.launches,0);assert.equal(g.snapshot().attempt,null);
  }
});
test('journal failure prevents fixture dispatch',async()=>{
  const {pin,budget,evidence}=fixture();let count=0,state:any=null;const j={load:()=>state,save:(s:any)=>{if(++count===3)throw Error('disk failure');state=structuredClone(s);}};
  const g=new SyntheticSubscriptionGuard(pin,budget,j,'create');g.enable(evidence,20);const d=createSyntheticDiagnostic(g);
  await assert.rejects(()=>d.run({},evidence,pin,21));assert.equal(d.launches,0);assert.equal(state.state,'eligible');
});
test('input, delegation and frequency budgets fail closed',()=>{
  const f=fixture(),j=memoryJournal(),small={...f.budget,maxInputBytes:1};const g=new SyntheticSubscriptionGuard(f.pin,small,j,'create');g.enable(f.evidence,20);assert.throws(()=>g.begin({},f.evidence,f.pin,21),/budget/);
  const f2=fixture(),j2=memoryJournal(),g2=new SyntheticSubscriptionGuard(f2.pin,f2.budget,j2,'create');g2.enable(f2.evidence,20);
  const saved=j2.load();j2.save({...saved,delegations:1,lastLaunch:100});const resumed=new SyntheticSubscriptionGuard(f2.pin,f2.budget,j2,'resume');
  assert.throws(()=>resumed.begin({},f2.evidence,f2.pin,101),/budget/);
  const saved2=j2.load();j2.save({...saved2,delegations:2});const spent=new SyntheticSubscriptionGuard(f2.pin,f2.budget,j2,'resume');assert.throws(()=>spent.begin({},f2.evidence,f2.pin,2000),/budget/);
});
test('unclosed intent becomes unknown on process restart',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-r84-'));try{
    const file=join(root,'guard.sqlite');const child=spawnSync(process.execPath,['--no-warnings','tests/r84-guard-child.cjs',file,'inflight'],{encoding:'utf8',timeout:10000});assert.equal(child.status,0,child.stderr);
    const db=new DatabaseSync(file),f=fixture(),g=new SyntheticSubscriptionGuard(f.pin,f.budget,sqliteJournal(db),'resume');assert.equal(g.snapshot().state,'unknown_in_flight');assert.equal(g.snapshot().reservation,true);db.close();
  }finally{assert.equal(lstatSync(root).isSymbolicLink(),false);const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-r84-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});}
});
test('actual process restart preserves suspended unresolved attempt in injected SQLite journal',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-r84-'));try{
    const file=join(root,'guard.sqlite');const child=spawnSync(process.execPath,['--no-warnings','tests/r84-guard-child.cjs',file],{encoding:'utf8',timeout:10000});
    assert.equal(child.status,0,child.stderr);const db=new DatabaseSync(file);const f=fixture(),g=new SyntheticSubscriptionGuard(f.pin,f.budget,sqliteJournal(db),'resume');
    assert.equal(g.snapshot().state,'suspended_exhaustion');assert.equal(g.snapshot().attempt.id,'fixture-attempt-1');assert.equal(g.snapshot().reservation,true);
    assert.throws(()=>g.recover(f.evidence,f.availability,50));assert.throws(()=>g.begin({},f.evidence,f.pin,50));db.close();
  }finally{assert.equal(lstatSync(root).isSymbolicLink(),false);const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-r84-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});}
});
