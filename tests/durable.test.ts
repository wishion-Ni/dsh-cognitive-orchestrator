import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,realpathSync,lstatSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {DurableOfflineCoordinator,validateDurablePacket} from '../src/durable.ts';
import {fixture} from '../fixtures/synthetic.ts';
import {syntheticResult} from '../src/providers/mock.ts';
import {canonical,digest} from '../src/contracts.ts';
const root=()=>mkdtempSync(join(tmpdir(),'dco007-synthetic-'));
const open=(p,o,f=null,v=null,mode='create')=>new DurableOfflineCoordinator(p,o,f,v,mode);
const taskdir=(p,f)=>join(p,'task-'+digest({taskId:f.options.host.taskId}).slice(0,24));
const ledger=(p,f)=>join(taskdir(p,f),'ledger.sqlite');
const clean=p=>{assert.equal(lstatSync(p).isSymbolicLink(),false);const actual=realpathSync(p),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco007-synthetic-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});};
const child=(mode,p)=>spawnSync(process.execPath,['--no-warnings','tests/durable-child.cjs',mode,p],{encoding:'utf8',timeout:10000});

test('intent commits before synthetic dispatch; known settlement and duplicates persist',async()=>{
 const p=root();try{const f=fixture('manual'),d=open(p,f.options),promise=d.submit(f.request),s=d.snapshot();
 assert.equal(s.reservations,1);assert.equal(s.items[0].phase,'intent');assert.equal(s.items[0].coreLogicalId,'logical-1');assert.equal(s.items[0].coreAttemptId,'attempt-1');assert.ok(!JSON.stringify(s).includes(f.request.objective));assert.ok(!JSON.stringify(s).includes(f.options.inputs.note));d.resolveMock();assert.equal((await promise).status,'completed');
 assert.equal(d.snapshot().reservations,0);assert.equal(d.snapshot().items[0].usage,'reported');assert.equal(d.snapshot().items[0].usageTokens,18);d.close();
 const next=open(p,f.options,null,null,'resume');assert.throws(()=>next.submit(f.request),/duplicate/);next.close();}finally{clean(p);}
});
test('ledger write lock failure causes zero mock dispatch',()=>{
 const p=root();try{const f=fixture(),d=open(p,f.options),db=new DatabaseSync(ledger(p,f),{timeout:0});
 db.exec('BEGIN EXCLUSIVE');try{assert.throws(()=>d.submit(f.request),/busy|locked/i);assert.equal(d.mockCalls(),0);}finally{db.exec('ROLLBACK');db.close();}d.close();}finally{clean(p);}
});
for(const [mode,code] of [['crash-before',73],['crash-after',74]])test(mode+' remains unknown and blocks repeat after restart',()=>{
 const p=root();try{const run=child(mode,p),observed=run.status;assert.equal(observed,code);assert.equal(run.stdout.includes('MOCK_DISPATCHED'),mode==='crash-after');const f=fixture('manual');let expectedId;const d=open(p,f.options,null,({attemptId,evidence})=>attemptId===expectedId&&evidence?.exit===observed&&evidence?.source==='observed-synthetic-child','resume'),s=d.snapshot();expectedId=s.items[0].attemptId;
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
 const f=fixture();assert.throws(()=>open(p,f.options,null,null,'resume'),/locked|busy/i);
 cp.stdin.write('release\n');await new Promise(res=>cp.once('exit',res));const d=open(p,f.options,null,null,'resume');d.close();}finally{clean(p);}
});
test('cancel keeps reservation and refuses reconciliation until mock is quiescent',async()=>{
 const p=root();try{const f=fixture('manual'),d=open(p,f.options,null,({evidence})=>evidence==='synthetic-observation'),q=d.submit(f.request),id=d.snapshot().items[0].attemptId;
 d.cancel();assert.equal((await q).status,'cancelled');assert.equal(d.snapshot().reservations,1);assert.throws(()=>d.close(),/quiescence/);
 const evidence={attemptId:id,quiescence:'confirmed',effects:'none',evidence:'synthetic-observation'};
 assert.throws(()=>d.reconcile(evidence),/quiescence/);d.resolveMock();await new Promise(r=>setImmediate(r));
 d.reconcile(evidence);assert.equal(d.snapshot().reservations,1);assert.equal(d.snapshot().items[0].phase,'reconciled');
 const q2=d.submit({...f.request,objective:'distinct synthetic task'}),before=d.snapshot();assert.throws(()=>d.reconcile(evidence),/not reconcilable/);
 assert.deepEqual(d.snapshot(),before);d.resolveMock();assert.equal((await q2).status,'completed');assert.equal(d.snapshot().reservations,1);assert.equal(d.mockCalls(),2);d.close();}finally{clean(p);}
});
test('no verifier means no recovery from an uncertain attempt',()=>{
 const p=root();try{assert.equal(child('crash-after',p).status,74);const f=fixture('manual'),d=open(p,f.options,null,null,'resume'),id=d.snapshot().items[0].attemptId;
 assert.throws(()=>d.reconcile({attemptId:id,quiescence:'confirmed',effects:'none',evidence:{}}),/evidence/);assert.equal(d.snapshot().items[0].phase,'unknown_in_flight');d.close();}finally{clean(p);}
});
test('cancel before process exit survives restart and blocks dispatch',()=>{
 const p=root();try{assert.equal(child('crash-after-cancel',p).status,76);const f=fixture('manual'),d=open(p,f.options,null,null,'resume');
 assert.equal(d.snapshot().items[0].phase,'cancelled');assert.equal(d.snapshot().reservations,1);assert.throws(()=>d.submit(f.request),/unresolved/);d.close();}finally{clean(p);}
});
test('missing usage remains unknown and reserved after completion',async()=>{
 const p=root();try{const f=fixture('manual'),d=open(p,f.options),q=d.submit(f.request);d.resolveMock(syntheticResult('completed',{usage:'unknown'}));await q;
 assert.equal(d.snapshot().reservations,1);assert.equal(d.snapshot().unknownUsage,1);assert.equal(d.snapshot().items[0].usage,'unknown');assert.equal(d.snapshot().items[0].usageTokens,null);d.close();}finally{clean(p);}
});
test('different task, revision, grant or resource cannot reuse ledger',()=>{
 const p=root();try{const f=fixture(),d=open(p,f.options);d.close();for(const path of ['taskId','baseline','resourceId']){const v={...f.options,host:{...f.options.host,[path]:f.options.host[path]+'-other'}};assert.throws(()=>open(p,v,null,null,'resume'),/binding|missing/);}const v={...f.options,grant:{...f.options.grant,id:'different'}};assert.throws(()=>open(p,v,null,null,'resume'),/binding/);}finally{clean(p);}
});
for(const mutation of ['delete','checksum','truncate','missing-file','missing-marker'])test('corrupt or missing ledger fails closed: '+mutation,()=>{
 const p=root();try{const f=fixture(),d=open(p,f.options);d.close();const file=ledger(p,f);
 if(mutation==='truncate')writeFileSync(file,'bad');else if(mutation==='missing-file')unlinkSync(file);else if(mutation==='missing-marker')unlinkSync(join(taskdir(p,f),'initialized'));else {const db=new DatabaseSync(file);db.exec(mutation==='delete'?'DELETE FROM ledger':'UPDATE ledger SET checksum=\'bad\'');db.close();}
 assert.throws(()=>open(p,f.options,null,null,'resume'));}finally{clean(p);}
});
test('explicit create cannot reset existing task and resume refuses missing state',()=>{
 const p=root();try{const f=fixture(),d=open(p,f.options);d.close();assert.throws(()=>open(p,f.options),/already exists/);
 const dir=taskdir(p,f);unlinkSync(join(dir,'ledger.sqlite'));unlinkSync(join(dir,'initialized'));
 assert.throws(()=>open(p,f.options,null,null,'resume'),/missing/);assert.throws(()=>open(p,f.options),/already exists/);
 }finally{clean(p);}
});
test('an unresolved attempt cannot be bypassed by creating a different task or resource',()=>{
 const p=root();try{assert.equal(child('crash-after',p).status,74);const f=fixture('manual'),changed={...f.options,host:{...f.options.host,taskId:'other-task',resourceId:'other-resource'}};
 assert.throws(()=>open(p,changed),/already exists/);const renewed={...f.options,grant:{...f.options.grant,id:'renewed'}};assert.throws(()=>open(p,renewed,null,null,'resume'),/binding/);const d=open(p,f.options,null,null,'resume');assert.equal(d.snapshot().reservations,1);d.close();}finally{clean(p);}
});
test('expected recovery refuses a different empty trusted root',()=>{const p=root();try{const f=fixture();assert.throws(()=>open(p,f.options,null,null,'resume'),/catalog missing/);}finally{clean(p);}});
test('valid checksum cannot hide inconsistent durable counters',()=>{
 const p=root();try{assert.equal(child('crash-after',p).status,74);const f=fixture('manual'),db=new DatabaseSync(ledger(p,f));const row=db.prepare('SELECT payload FROM ledger').get(),state=JSON.parse(row.payload);state.reservations=0;const payload=canonical(state);db.prepare('UPDATE ledger SET payload=?,checksum=?').run(payload,digest(payload));db.close();
 assert.throws(()=>open(p,f.options,null,null,'resume'),/counters/);}finally{clean(p);}
});
test('budget and duplicate history persist across restart',async()=>{
 const p=root();try{const f=fixture(),a=open(p,f.options);await a.submit(f.request);a.close();const b=open(p,f.options,null,null,'resume');
 assert.throws(()=>b.submit(f.request),/duplicate/);await b.submit({...f.request,objective:'second'});b.close();
 const c=open(p,f.options,null,null,'resume');assert.throws(()=>c.submit({...f.request,objective:'third'}),/budget/);c.close();}finally{clean(p);}
});
test('pre-dispatch denial reserves nothing; proven not sent refunds; ambiguous start does not',async()=>{
 {const p=root();try{const f=fixture('before_send'),d=open(p,f.options),r=await d.submit(f.request),s=d.snapshot();assert.equal(r.status,'pre_dispatch_failure');assert.equal(s.reservations,0);assert.equal(s.items[0].phase,'not_sent');d.close();}finally{clean(p);}}
 {const p=root();try{assert.equal(child('ambiguous',p).status,77);const f=fixture('throw_ambiguous'),d=open(p,f.options,null,null,'resume'),s=d.snapshot();assert.equal(s.reservations,1);assert.equal(s.items[0].phase,'unknown_in_flight');assert.throws(()=>d.submit({...f.request,objective:'other'}),/unresolved/);d.close();}finally{clean(p);}}
 const p=root();try{const f=fixture(),opts={...f.options,grant:{...f.options.grant,revoked:true}},d=open(p,opts);assert.throws(()=>d.submit(f.request),/revoked/);assert.equal(d.snapshot().items.length,0);assert.equal(d.mockCalls(),0);d.close();}finally{clean(p);}
});
test('durable settlement failure fences candidate and retains exact unresolved attempt',async()=>{
 const p=root();try{const f=fixture(),d=open(p,f.options,'settle_fail',()=>true),r=await d.submit(f.request),s=d.snapshot();
 assert.equal(r.status,'unknown_in_flight');assert.equal(s.reservations,1);assert.equal(s.items[0].phase,'intent');
 assert.throws(()=>d.controller().integrate(s.items[0].coreLogicalId));assert.throws(()=>d.controller().acceptByHost(s.items[0].coreLogicalId,'revision-1'));
 assert.throws(()=>d.submit({...f.request,objective:'other'}),/in-flight|unresolved/);
 d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'synthetic'});d.close();}finally{clean(p);}
});
test('failure to persist proven-not-sent status keeps reservation',async()=>{
 const p=root();try{const f=fixture('before_send'),d=open(p,f.options,'not_sent_fail',()=>true),r=await d.submit(f.request),s=d.snapshot();assert.equal(r.status,'unknown_in_flight');assert.equal(s.reservations,1);assert.equal(s.items[0].phase,'intent');
 d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'synthetic'});assert.equal(d.snapshot().reservations,1);d.close();}finally{clean(p);}
});
test('failed cancellation persistence never releases a late candidate or reservation',async()=>{
 const p=root();try{const f=fixture('manual'),d=open(p,f.options,'cancel_fail',()=>true),q=d.submit(f.request),id=d.snapshot().items[0].attemptId;d.cancel();assert.equal((await q).status,'cancelled');
 d.resolveMock();await new Promise(r=>setImmediate(r));const s=d.snapshot();assert.equal(s.reservations,1);assert.equal(s.items[0].phase,'unknown_in_flight');assert.throws(()=>d.controller().integrate(s.items[0].coreLogicalId));
 d.reconcile({attemptId:id,quiescence:'confirmed',effects:'none',evidence:'synthetic'});d.close();}finally{clean(p);}
});
test('journal validates each pinned packet identity, deadline, scope and input hash',()=>{
 const f=fixture(),h=f.options.host,g=f.options.grant,b=f.options.budget;
 const pin={taskId:h.taskId,resourceId:h.resourceId,provider:h.provider,adapterVersion:h.adapterVersion,grantId:g.id,baseline:h.baseline,deadline:b.deadline,grantScopes:g.scopes,capabilityScopes:f.options.capability.scopes,inputHashes:g.inputHashes};
 const p={taskId:h.taskId,resourceId:h.resourceId,provider:h.provider,adapterVersion:h.adapterVersion,grantId:g.id,baseline:h.baseline,deadline:b.deadline,effectiveScope:['read'],inputHashes:{...g.inputHashes},request:structuredClone(f.request)};
 assert.equal(validateDurablePacket(p,pin),true);
 for(const k of ['taskId','resourceId','provider','adapterVersion','grantId','baseline','deadline'])assert.throws(()=>validateDurablePacket({...p,[k]:p[k]+'-different'},pin),/binding mismatch/);
 assert.throws(()=>validateDurablePacket({...p,effectiveScope:['write']},pin),/scope/);
 assert.throws(()=>validateDurablePacket({...p,inputHashes:{note:'wrong'}},pin),/hash/);
 assert.throws(()=>validateDurablePacket({...p,inputHashes:{}},pin),/refs/);
});
test('changed core baseline is denied before durable intent and mock dispatch',()=>{
 const p=root();try{const f=fixture(),d=open(p,f.options);d.controller().changeBaseline('revision-2');assert.throws(()=>d.submit({...f.request,objective:'changed revision'}),/binding mismatch/);
 assert.equal(d.mockCalls(),0);assert.equal(d.snapshot().items.length,0);assert.equal(d.snapshot().reservations,0);d.close();}finally{clean(p);}
});
for(const fault of [null,'not_sent_fail'])test('expiry after committed intent has no dispatch '+String(fault),async()=>{
 const p=root();try{const f=fixture(),initial=f.now.value;let calls=0;const options={...f.options,clock:()=>++calls===1?initial:Date.parse('2027-01-01T00:00:00.000Z')};const d=open(p,options,fault,()=>true),r=await d.submit(f.request),s=d.snapshot();
 assert.equal(d.mockCalls(),0);assert.equal(s.items.length,1);assert.throws(()=>d.controller().integrate(s.items[0].coreLogicalId));
 if(fault){assert.equal(r.status,'unknown_in_flight');assert.equal(s.items[0].phase,'intent');assert.equal(s.reservations,1);d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'synthetic'});}
 else{assert.equal(r.status,'pre_dispatch_failure');assert.equal(s.items[0].phase,'not_sent');assert.equal(s.reservations,0);}
 d.close();}finally{clean(p);}
});
test('reconciliation write failure preserves reservation and restart enables exact recovery',async()=>{
 const p=root();try{const f=fixture('manual'),verify=()=>true,d=open(p,f.options,'reconcile_fail',verify),q=d.submit(f.request),id=d.snapshot().items[0].attemptId;
 d.resolveMock(syntheticResult('unknown',{usage:'unknown',effects:'unknown',quiescence:'unknown'}));assert.equal((await q).status,'unknown_in_flight');
 const evidence={attemptId:id,quiescence:'confirmed',effects:'none',evidence:'synthetic'};assert.throws(()=>d.reconcile(evidence),/write failure/);
 assert.equal(d.controller().snapshot().inFlight,false);assert.equal(d.snapshot().items[0].phase,'intent');assert.equal(d.budget().reservations,1);
 assert.throws(()=>d.submit({...f.request,objective:'new task'}),/unresolved/);assert.equal(d.mockCalls(),1);d.close();
 const d2=open(p,f.options,null,verify,'resume');assert.equal(d2.snapshot().items[0].phase,'unknown_in_flight');assert.equal(d2.budget().reservations,1);
 d2.reconcile(evidence);const q2=d2.submit({...f.request,objective:'new task'}),before=d2.snapshot();assert.throws(()=>d2.reconcile(evidence),/not reconcilable/);assert.deepEqual(d2.snapshot(),before);
 d2.resolveMock();assert.equal((await q2).status,'completed');assert.equal(d2.budget().reservations,1);d2.close();}finally{clean(p);}
});
test('durable budget is authoritative after restart and unsupported review and handoff are denied',async()=>{
 const p=root();try{const f=fixture(),d=open(p,f.options);await d.submit(f.request);assert.equal(d.budget().remainingAttempts,1);d.close();
 const d2=open(p,f.options,null,null,'resume');assert.equal(d2.controller().snapshot().attempts,0);assert.equal(d2.budget().attempts,1);assert.equal(d2.budget().remainingAttempts,1);
 assert.throws(()=>d2.controller().handoff('logical-1','x'),/unsupported/);assert.throws(()=>d2.controller().independentReview('logical-1',{}),/unsupported/);assert.throws(()=>d2.controller().acceptByHost('logical-1','revision-1'),/unsupported/);d2.close();}finally{clean(p);}
});
