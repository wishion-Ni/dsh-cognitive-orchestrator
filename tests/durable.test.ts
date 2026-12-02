import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,realpathSync,lstatSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {DurableOfflineCoordinator} from '../src/durable.ts';
import {fixture} from '../fixtures/synthetic.ts';
import {syntheticResult} from '../src/providers/mock.ts';
const root=()=>mkdtempSync(join(tmpdir(),'dco007-synthetic-'));
const clean=p=>{assert.equal(lstatSync(p).isSymbolicLink(),false);const actual=realpathSync(p),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco007-synthetic-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});};
const child=(mode,p)=>spawnSync(process.execPath,['--no-warnings','tests/durable-child.cjs',mode,p],{encoding:'utf8',timeout:10000});

test('intent commits before synthetic dispatch; known settlement and duplicates persist',async()=>{
 const p=root();try{const f=fixture('manual'),d=new DurableOfflineCoordinator(p,f.options),promise=d.submit(f.request),s=d.snapshot();
 assert.equal(s.reservations,1);assert.equal(s.items[0].phase,'intent');assert.equal(s.items[0].coreLogicalId,'logical-1');assert.equal(s.items[0].coreAttemptId,'attempt-1');assert.ok(!JSON.stringify(s).includes(f.request.objective));assert.ok(!JSON.stringify(s).includes(f.options.inputs.note));d.resolveMock();assert.equal((await promise).status,'completed');
 assert.equal(d.snapshot().reservations,0);assert.equal(d.snapshot().items[0].usage,'reported');assert.equal(d.snapshot().items[0].usageTokens,18);d.close();
 const next=new DurableOfflineCoordinator(p,f.options);assert.throws(()=>next.submit(f.request),/duplicate/);next.close();}finally{clean(p);}
});
test('ledger write lock failure causes zero mock dispatch',()=>{
 const p=root();try{const f=fixture(),d=new DurableOfflineCoordinator(p,f.options),db=new DatabaseSync(join(p,'ledger.sqlite'),{timeout:0});
 db.exec('BEGIN EXCLUSIVE');try{assert.throws(()=>d.submit(f.request),/busy|locked/i);assert.equal(d.mockCalls(),0);}finally{db.exec('ROLLBACK');db.close();}d.close();}finally{clean(p);}
});
for(const [mode,code] of [['crash-before',73],['crash-after',74]])test(mode+' remains unknown and blocks repeat after restart',()=>{
 const p=root();try{const run=child(mode,p),observed=run.status;assert.equal(observed,code);assert.equal(run.stdout.includes('MOCK_DISPATCHED'),mode==='crash-after');const f=fixture('manual');let expectedId;const d=new DurableOfflineCoordinator(p,f.options,null,({attemptId,evidence})=>attemptId===expectedId&&evidence?.exit===observed&&evidence?.source==='observed-synthetic-child'),s=d.snapshot();expectedId=s.items[0].attemptId;
 assert.equal(s.items[0].phase,'unknown_in_flight');assert.equal(s.reservations,1);assert.throws(()=>d.submit(f.request),/unresolved/);
 assert.equal(s.items[0].coreLogicalId,'logical-1');assert.equal(s.items[0].coreAttemptId,'attempt-1');
 const evidence={exit:observed,source:'observed-synthetic-child'};
 assert.throws(()=>d.reconcile({attemptId:'attempt-00000000-0000-0000-0000-000000000000',quiescence:'confirmed',effects:'none',evidence}));
 assert.throws(()=>d.reconcile({attemptId:s.items[0].attemptId,quiescence:'unknown',effects:'none',evidence}));
 d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence});
 assert.equal(d.snapshot().reservations,1);assert.equal(d.snapshot().unknownUsage,1);assert.throws(()=>d.submit(f.request),/duplicate/);d.close();}finally{clean(p);}
});
test('writer ownership excludes another process, then releases on exit',async()=>{
 const p=root();try{const cp=spawn(process.execPath,['--no-warnings','tests/durable-child.cjs','lock',p],{stdio:['pipe','pipe','pipe']});
 await new Promise((res,rej)=>{cp.stdout.once('data',res);cp.once('error',rej);cp.once('exit',c=>rej(Error('premature exit '+c)));});
 const f=fixture();assert.throws(()=>new DurableOfflineCoordinator(p,f.options),/locked|busy/i);
 cp.stdin.write('release\n');await new Promise(res=>cp.once('exit',res));const d=new DurableOfflineCoordinator(p,f.options);d.close();}finally{clean(p);}
});
test('cancel keeps reservation and refuses reconciliation until mock is quiescent',async()=>{
 const p=root();try{const f=fixture('manual'),d=new DurableOfflineCoordinator(p,f.options,null,({evidence})=>evidence==='synthetic-observation'),q=d.submit(f.request),id=d.snapshot().items[0].attemptId;
 d.cancel();assert.equal((await q).status,'cancelled');assert.equal(d.snapshot().reservations,1);assert.throws(()=>d.close(),/quiescence/);
 const evidence={attemptId:id,quiescence:'confirmed',effects:'none',evidence:'synthetic-observation'};
 assert.throws(()=>d.reconcile(evidence),/quiescence/);d.resolveMock();await new Promise(r=>setImmediate(r));
 d.reconcile(evidence);assert.equal(d.snapshot().reservations,1);assert.equal(d.snapshot().items[0].phase,'reconciled');
 const q2=d.submit({...f.request,objective:'distinct synthetic task'}),before=d.snapshot();assert.throws(()=>d.reconcile(evidence),/not reconcilable/);
 assert.deepEqual(d.snapshot(),before);d.resolveMock();assert.equal((await q2).status,'completed');assert.equal(d.snapshot().reservations,1);assert.equal(d.mockCalls(),2);d.close();}finally{clean(p);}
});
test('no verifier means no recovery from an uncertain attempt',()=>{
 const p=root();try{assert.equal(child('crash-after',p).status,74);const f=fixture('manual'),d=new DurableOfflineCoordinator(p,f.options),id=d.snapshot().items[0].attemptId;
 assert.throws(()=>d.reconcile({attemptId:id,quiescence:'confirmed',effects:'none',evidence:{}}),/evidence/);assert.equal(d.snapshot().items[0].phase,'unknown_in_flight');d.close();}finally{clean(p);}
});
test('cancel before process exit survives restart and blocks dispatch',()=>{
 const p=root();try{assert.equal(child('crash-after-cancel',p).status,76);const f=fixture('manual'),d=new DurableOfflineCoordinator(p,f.options);
 assert.equal(d.snapshot().items[0].phase,'cancelled');assert.equal(d.snapshot().reservations,1);assert.throws(()=>d.submit(f.request),/unresolved/);d.close();}finally{clean(p);}
});
test('missing usage remains unknown and reserved after completion',async()=>{
 const p=root();try{const f=fixture('manual'),d=new DurableOfflineCoordinator(p,f.options),q=d.submit(f.request);d.resolveMock(syntheticResult('completed',{usage:'unknown'}));await q;
 assert.equal(d.snapshot().reservations,1);assert.equal(d.snapshot().unknownUsage,1);assert.equal(d.snapshot().items[0].usage,'unknown');assert.equal(d.snapshot().items[0].usageTokens,null);d.close();}finally{clean(p);}
});
test('different task, revision, grant or resource cannot reuse ledger',()=>{
 const p=root();try{const f=fixture(),d=new DurableOfflineCoordinator(p,f.options);d.close();for(const path of ['taskId','baseline','resourceId']){const v={...f.options,host:{...f.options.host,[path]:f.options.host[path]+'-other'}};assert.throws(()=>new DurableOfflineCoordinator(p,v),/binding/);}const v={...f.options,grant:{...f.options.grant,id:'different'}};assert.throws(()=>new DurableOfflineCoordinator(p,v),/binding/);}finally{clean(p);}
});
for(const mutation of ['delete','checksum','truncate','missing-file','missing-marker'])test('corrupt or missing ledger fails closed: '+mutation,()=>{
 const p=root();try{const f=fixture(),d=new DurableOfflineCoordinator(p,f.options);d.close();const file=join(p,'ledger.sqlite');
 if(mutation==='truncate')writeFileSync(file,'bad');else if(mutation==='missing-file')unlinkSync(file);else if(mutation==='missing-marker')unlinkSync(join(p,'initialized'));else {const db=new DatabaseSync(file);db.exec(mutation==='delete'?'DELETE FROM ledger':'UPDATE ledger SET checksum=\'bad\'');db.close();}
 assert.throws(()=>new DurableOfflineCoordinator(p,f.options));}finally{clean(p);}
});
