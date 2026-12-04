import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync,lstatSync} from 'node:fs';
import {join,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {ConsultLedger} from '../src/consult/ledger.ts';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';

const h=(s:string)=>createHash('sha256').update(s).digest('hex');
const binding=(taskId:string,extra:any={})=>({taskId,inputDigest:h('input'),artifactDigest:null,resource:'inert-resource',authorityGeneration:1,
  executableDigest:h('fixture'),model:'inert-model',argvDigest:h('argv'),configurationDigest:h('config'),limitsDigest:h('limits'),
  disclosureDigest:h('disclosure'),recipient:'fixture-recipient',baseline:'fixture-baseline',worktree:'fixture-worktree',reviewOf:null,...extra});
const options=(authorize:(b:any,action:string,evidence?:unknown)=>boolean=()=>true)=>({rootBinding:h('fixture-root'),capacity:3,authorize});
const success=(resultDigest:string)=>({localClosure:'observed' as const,outcome:'valid' as const,resultDigest,spawnObserved:true,exitObserved:true,closeObserved:true,exitCode:0,signal:null,reason:'closed',parserValid:true,cancelled:false,conflicting:false});
function withRoot(fn:(root:string)=>void){const root=mkdtempSync(join(tmpdir(),'dco-consult-'));try{fn(root);}finally{
  assert.equal(lstatSync(root).isSymbolicLink(),false);const real=realpathSync(root),base=realpathSync(tmpdir());
  assert.equal(real.slice(0,base.length+1).toLowerCase(),(base+sep).toLowerCase());assert.match(real.slice(base.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(real,{recursive:true,force:true});}}

test('intent, one-shot launch, exact release and retained unknown allocation',()=>withRoot(root=>{
  const ledger=new ConsultLedger(root,'create',options());try{
    assert.throws(()=>ledger.begin(binding('real',{resource:'real-team',model:'real-model'}),1),/denied/);
    const b=binding('task-a'),id=ledger.begin(b,1);assert.equal(ledger.snapshot().events[0].type,'intent');
    assert.throws(()=>ledger.begin(b,1),/duplicate/);const ticket=ledger.authorizeLaunch(id,b);
    assert.equal(ledger.snapshot().events[1].type,'launch_authorized');assert.equal(ledger.consumeLaunch(ticket),id);assert.throws(()=>ledger.consumeLaunch(ticket),/unavailable/);
    const result=Buffer.from('fixture result'),resultDigest=h('fixture result');assert.throws(()=>ledger.observe(id,{localClosure:'observed',outcome:'valid',resultDigest}),/invalid observation/);ledger.observe(id,success(resultDigest));
    assert.throws(()=>ledger.release(id,{...b,recipient:'other'},result),/denied/);assert.throws(()=>ledger.release(id,b,Buffer.from('other')),/denied/);
    assert.deepEqual(ledger.release(id,b,result),{attempt:id,resultDigest,recipient:'fixture-recipient'});assert.throws(()=>ledger.release(id,b,result),/denied/);
    const saved=ledger.snapshot().attempts[0];assert.equal(saved.remote,'unknown');assert.equal(saved.usage,'unknown');assert.equal(saved.billing,'unknown');assert.equal(saved.allocation,1);
    assert.deepEqual(saved.processObservation,{spawnObserved:true,exitObserved:true,closeObserved:true,exitCode:0,signal:null,reason:'closed'});
    const review=binding('review',{reviewOf:'task-a',artifactDigest:resultDigest}),reviewId=ledger.begin(review,1);
    assert.throws(()=>ledger.accept(id,b,reviewId),/unavailable/);
    const reviewTicket=ledger.authorizeLaunch(reviewId,review);ledger.consumeLaunch(reviewTicket);ledger.observe(reviewId,success(h('review result')));
    assert.throws(()=>ledger.accept(id,b,reviewId),/unavailable/);
    assert.equal(ledger.snapshot().acceptances.length,0);
  }finally{ledger.close();}
}));

test('crash after launch authorization fences replay and capacity',()=>withRoot(root=>{
  const first=new ConsultLedger(root,'create',options());const b=binding('task-a'),id=first.begin(b,2);first.authorizeLaunch(id,b);first.close();
  const resumed=new ConsultLedger(root,'resume',options());try{
    assert.equal(resumed.snapshot().attempts[0].phase,'unknown');assert.equal(resumed.snapshot().attempts[0].allocation,2);
    assert.throws(()=>resumed.authorizeLaunch(id,b),/mismatch/);assert.throws(()=>resumed.begin(binding('new'),1),/unresolved local/);
    assert.throws(()=>resumed.consumeLaunch({attempt:id}),/unavailable/);
  }finally{resumed.close();}
}));

test('actual process exit after authorization resumes unknown without replay',()=>withRoot(root=>{
  const child=spawnSync(process.execPath,['--no-warnings','tests/consult-crash-child.cjs',root],{encoding:'utf8',timeout:10000});
  assert.equal(child.status,73,child.stderr);
  const resumed=new ConsultLedger(root,'resume',options());try{
    const saved=resumed.snapshot().attempts[0];assert.equal(saved.phase,'unknown');assert.equal(saved.launchConsumed,true);assert.equal(saved.allocation,1);
    assert.throws(()=>resumed.authorizeLaunch(saved.id,saved.binding),/mismatch/);assert.throws(()=>resumed.begin(binding('new'),1),/unresolved local/);
  }finally{resumed.close();}
}));

test('single writer and exact launch revalidation',()=>withRoot(root=>{
  let current=true;const ledger=new ConsultLedger(root,'create',options((_b,action)=>action!=='launch'||current));
  try{
    assert.throws(()=>new ConsultLedger(root,'resume',options()),/locked|busy/i);
    const b=binding('one'),id=ledger.begin(b,1);assert.throws(()=>ledger.authorizeLaunch(id,{...b,configurationDigest:h('changed')}),/mismatch/);
    const ticket=ledger.authorizeLaunch(id,b);current=false;assert.throws(()=>ledger.consumeLaunch(ticket),/revalidation/);assert.throws(()=>ledger.consumeLaunch(ticket),/unavailable/);
  }finally{ledger.close();}
}));

test('distinct tasks require overlap authority and retained capacity; review links exact result',()=>withRoot(root=>{
  let overlap=false;const ledger=new ConsultLedger(root,'create',options((_b,action)=>action!=='overlap'||overlap));try{
    const a=binding('one'),id=ledger.begin(a,2),ticket=ledger.authorizeLaunch(id,a);ledger.consumeLaunch(ticket);
    const result=h('one-result');ledger.observe(id,success(result));
    assert.throws(()=>ledger.begin(binding('two'),1),/overlap/);overlap=true;
    assert.throws(()=>ledger.begin(binding('review',{reviewOf:'one',artifactDigest:h('wrong')}),1),/review/);
    assert.throws(()=>ledger.begin(binding('two'),2),/capacity/);assert.ok(ledger.begin(binding('two'),1));
  }finally{ledger.close();}
}));

test('write failure fences intent and launch; no launch permit is issued',()=>withRoot(root=>{
  const ledger=new ConsultLedger(root,'create',options()),db=new DatabaseSync(join(root,'consult.sqlite'));
  try{
    db.exec("CREATE TRIGGER injected BEFORE UPDATE ON state BEGIN SELECT RAISE(ABORT,'write failure'); END");
    assert.throws(()=>ledger.begin(binding('one'),1),/write failure/);assert.equal(ledger.snapshot().attempts.length,0);
    db.exec('DROP TRIGGER injected');assert.throws(()=>ledger.begin(binding('two'),1),/ledger failed/);
  }finally{db.close();ledger.close();}
}));

test('launch authorization write failure retains intent and yields no permit',()=>withRoot(root=>{
  const ledger=new ConsultLedger(root,'create',options()),b=binding('one'),id=ledger.begin(b,1),db=new DatabaseSync(join(root,'consult.sqlite'));
  try{
    db.exec("CREATE TRIGGER injected BEFORE UPDATE ON state BEGIN SELECT RAISE(ABORT,'write failure'); END");
    assert.throws(()=>ledger.authorizeLaunch(id,b),/write failure/);assert.equal(ledger.snapshot().attempts[0].phase,'intent');
    assert.throws(()=>ledger.consumeLaunch({attempt:id}),/unavailable/);
  }finally{db.close();ledger.close();}
}));

test('resource recovery requires explicit host evidence and unresolved local process prevents recovery',()=>withRoot(root=>{
  let valid=false;const ledger=new ConsultLedger(root,'create',options((_b,action)=>action!=='recover'||valid));
  try{
    const b=binding('one');ledger.suspend('resource',b.resource,'exhaustion');
    assert.throws(()=>ledger.recoverResource(b,{available:true}),/denied/);valid=true;ledger.recoverResource(b,{available:true});
    const id=ledger.begin(b,1);ledger.authorizeLaunch(id,b);ledger.close();
    const resumed=new ConsultLedger(root,'resume',options());try{
      resumed.suspend('resource',b.resource,'exhaustion');assert.throws(()=>resumed.recoverResource(b,{available:true}),/unresolved/);
    }finally{resumed.close();}
  }finally{ledger.close();}
}));

test('request and worktree suspensions are scoped; cancellation fences launch',()=>withRoot(root=>{
  const ledger=new ConsultLedger(root,'create',options());try{
    ledger.suspend('request','blocked-task','cancelled');assert.throws(()=>ledger.begin(binding('blocked-task'),1),/suspended/);
    ledger.suspend('worktree','blocked-tree','effect');assert.throws(()=>ledger.begin(binding('other',{worktree:'blocked-tree'}),1),/suspended/);
    const b=binding('safe'),id=ledger.begin(b,1),ticket=ledger.authorizeLaunch(id,b);ledger.cancel(id);
    assert.throws(()=>ledger.consumeLaunch(ticket),/revalidation/);assert.equal(ledger.snapshot().attempts[0].phase,'unknown');
  }finally{ledger.close();}
}));

test('cancellation after local completion fences an unreleased result',()=>withRoot(root=>{
  const ledger=new ConsultLedger(root,'create',options());try{
    const b=binding('one'),id=ledger.begin(b,1),ticket=ledger.authorizeLaunch(id,b);ledger.consumeLaunch(ticket);
    const body=Buffer.from('fixture result');ledger.observe(id,success(h('fixture result')));ledger.cancel(id);
    assert.throws(()=>ledger.release(id,b,body),/denied/);assert.equal(ledger.snapshot().attempts[0].allocation,1);
  }finally{ledger.close();}
}));

test('an unobserved close cannot be recorded as local closure',()=>withRoot(root=>{
  const ledger=new ConsultLedger(root,'create',options());try{
    const b=binding('one'),id=ledger.begin(b,1),ticket=ledger.authorizeLaunch(id,b);ledger.consumeLaunch(ticket);
    assert.throws(()=>ledger.observe(id,{localClosure:'observed',outcome:'unknown',resultDigest:null,closeObserved:false}),/invalid observation/);
    assert.equal(ledger.snapshot().attempts[0].phase,'authorized');
  }finally{ledger.close();}
}));

test('successful linked review cannot establish independence or approving conclusion',()=>withRoot(root=>{
  let allowed=true;const ledger=new ConsultLedger(root,'create',options((_b,action)=>action!=='accept'||allowed));try{
    const b=binding('one'),id=ledger.begin(b,1),ticket=ledger.authorizeLaunch(id,b);ledger.consumeLaunch(ticket);
    const result=h('fixture result');ledger.observe(id,success(result));
    const review=binding('review',{reviewOf:'one',artifactDigest:result}),rid=ledger.begin(review,1),reviewTicket=ledger.authorizeLaunch(rid,review);
    ledger.consumeLaunch(reviewTicket);ledger.observe(rid,success(h('review text without approval')));
    for(const [subject,check,reviewId] of [[id,b,rid],[id,{...b,recipient:'other'},rid],[id,b,'wrong-review']]){
      assert.throws(()=>ledger.accept(subject as string,check as any,reviewId as string),/unavailable/);
    }
    allowed=false;assert.throws(()=>ledger.accept(id,b,rid),/unavailable/);
    assert.equal(ledger.snapshot().acceptances.length,0);
    assert.equal(ledger.snapshot().events.some((x:any)=>x.type==='independent_acceptance'),false);
  }finally{ledger.close();}
}));

test('a host-pinned attempt identifier is exact and cannot be reused',()=>withRoot(root=>{
  const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',seen:any[]=[];
  const ledger=new ConsultLedger(root,'create',options((_b,action,evidence)=>{if(action==='intent'||action==='launch')seen.push([action,evidence]);return true;}));try{
    assert.throws(()=>ledger.begin(binding('bad'),1,'not-a-uuid'),/denied/);
    assert.equal(ledger.begin(binding('first'),1,id),id);
    const permit=ledger.authorizeLaunch(id,binding('first'));ledger.consumeLaunch(permit);ledger.observe(id,success(h('result')));
    assert.deepEqual(seen.slice(0,3),[['intent',{attemptId:id,allocation:1}],['launch',{attemptId:id}],['launch',{attemptId:id}]]);
    assert.throws(()=>ledger.begin(binding('different',{inputDigest:h('different')}),1,id),/duplicate attempt/);
    assert.equal(ledger.snapshot().attempts.length,1);
  }finally{ledger.close();}
}));

test('fixture authority and forged capabilities cannot construct a real ledger',()=>withRoot(root=>{
  const fake={};
  assert.throws(()=>new ConsultLedger(root,'create',{...options(),realCapability:fake}),/real ledger denied/);
  assert.throws(()=>new ConsultLedger(root,'resume',{...options(),realCapability:fake}),/real ledger denied/);
  const ledger=new ConsultLedger(root,'create',options());try{
    assert.throws(()=>ledger.begin(binding('actual',{resource:'real-resource',model:'host-model'}),1),/denied/);
  }finally{ledger.close();}
}));
