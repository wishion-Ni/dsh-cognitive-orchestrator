import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,realpathSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {fixture} from '../fixtures/synthetic.ts';
import {DurableOfflineCoordinator} from '../src/durable.ts';
import {OfflineController} from '../src/run.ts';
import {createR7SyntheticBackend,r7Identity} from '../src/providers/r7-synthetic.ts';
import {canonical,digest,logicalRequestIdentity} from '../src/contracts.ts';
import {SyntheticReleaseAuthority} from '../src/dsh/release.ts';
import {createDcoProvider} from '../src/dsh/provider.ts';

function setup(mode='normal',observer:any=null){
  const f=fixture();Object.assign(f.options.host,r7Identity);Object.assign(f.options.grant,r7Identity);
  const {mockOnly,...capability}=f.options.capability;f.options.capability={...capability,provider:r7Identity.provider,adapterVersion:r7Identity.adapterVersion,syntheticProcessOnly:true} as any;
  const backend=createR7SyntheticBackend(mode,observer);return {...f,options:{...f.options,syntheticBackend:backend},backend};
}
const root=()=>mkdtempSync(join(tmpdir(),'dco-r7-'));
const clean=(p:string)=>{assert.equal(lstatSync(p).isSymbolicLink(),false);const actual=realpathSync(p),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-r7-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});};
const open=(p:string,o:any,fault:any=null,verify:any=null,mode='create')=>new DurableOfflineCoordinator(p,o,fault,verify,mode);

test('logical request identity retains the preexisting Mock digest',()=>{
  const f=fixture(),h=f.options.host,g=f.options.grant;
  assert.equal(logicalRequestIdentity({taskId:h.taskId,baseline:h.baseline,request:f.request,resourceId:h.resourceId,provider:h.provider,adapterVersion:h.adapterVersion,grantId:g.id,inputHashes:g.inputHashes,reviewTarget:null}),'6b8642e7d3ff6c6c657f6bb96bc4ba8158b7d4650f4930b07d3a2ce8dad0c697');
});
test('R7 identity rejects forged backends and forged journals before launch',()=>{
  const f=setup();const forged={...f.options.syntheticBackend};
  assert.throws(()=>new OfflineController({...f.options,syntheticBackend:forged,journal:{begin(){},notSent(){},settle(){},cancel(){}}}));
  assert.throws(()=>new OfflineController({...f.options,journal:{begin(){},notSent(){},settle(){},cancel(){}}}));
  assert.throws(()=>createR7SyntheticBackend('claude.exe'));assert.throws(()=>createR7SyntheticBackend('boundary'));assert.equal(f.backend.invocations,0);
});
for(const change of ['input','baseline','grant','resource','task','adapter','deadline'])test('R7 changed '+change+' cannot reach the subprocess',()=>{
  const p=root();try{const f=setup();if(change==='grant')f.options.grant.revoked=true;if(change==='resource')f.options.grant.resourceId='forged-resource';if(change==='task')f.options.grant.taskId='forged-task';if(change==='adapter')f.options.grant.adapterVersion='forged-adapter';if(change==='deadline')f.options.clock=()=>Date.parse('2027-01-01T00:00:00.000Z');
    const d=open(p,f.options);if(change==='input')d.controller().changeInput('note','changed');if(change==='baseline')d.controller().changeBaseline('changed');
    assert.throws(()=>d.submit(f.request));assert.equal(f.backend.invocations,0);assert.equal(d.snapshot().items.length,0);d.close();
  }finally{clean(p);}
});
test('R7 changed generation after intent cannot launch',async()=>{
  const p=root();try{const f=setup();let n=0,d:any;f.options.clock=()=>{if(++n===2)d.controller().cancel();return f.now.value;};d=open(p,f.options,null,()=>true);
    const r=await d.submit(f.request),s=d.snapshot();assert.equal(r.status,'cancelled');assert.equal(f.backend.invocations,0);assert.equal(s.reservations,1);assert.equal(s.items[0].phase,'cancelled');
    d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'});d.close();
  }finally{clean(p);}
});
test('R7 reentrant prelaunch invalidation is rechecked before process creation',async()=>{
  const p=root();try{let d:any;const f=setup('normal',()=>d.controller().changeInput('note','changed after commit'));d=open(p,f.options);
    const r=await d.submit(f.request),s=d.snapshot();assert.equal(r.status,'pre_dispatch_failure');assert.equal(f.backend.invocations,0);assert.equal(s.items[0].phase,'not_sent');assert.equal(s.reservations,0);d.close();
  }finally{clean(p);}
});
for(const field of ['inputDigest','generation','identity'])test('R7 changed durable '+field+' prevents launch and refund',async()=>{
  const p=root();try{let original:any,file:string;const f=setup('normal',()=>{
    const db=new DatabaseSync(file),row=db.prepare('SELECT payload FROM ledger WHERE id=1').get() as any,state=JSON.parse(row.payload);
    original=state.items[0][field];state.items[0][field]=field==='generation'?original+1:'0'.repeat(64);
    const payload=canonical(state);db.prepare('UPDATE ledger SET payload=?,checksum=? WHERE id=1').run(payload,digest(payload));db.close();
  });
  const d=open(p,f.options,null,()=>true);file=join(p,'task-'+digest({taskId:f.options.host.taskId}).slice(0,24),'ledger.sqlite');
  const r=await d.submit(f.request),s=d.snapshot();assert.equal(r.status,'unknown_in_flight');assert.equal(f.backend.invocations,0);assert.equal(s.reservations,1);assert.equal(s.items[0].phase,'intent');
  assert.throws(()=>d.controller().projectCandidate(s.items[0].coreLogicalId,s.items[0].coreAttemptId));
  if(field==='identity'){
    const host=f.options.host,grant=f.options.grant,binding={taskId:host.taskId,resourceId:host.resourceId,provider:host.provider,adapterVersion:host.adapterVersion,purpose:host.purpose,audience:host.audience,classification:host.classification,grantId:grant.id,baseline:host.baseline,inputHashes:grant.inputHashes,generation:0};
    const session={id:'synthetic',snapshotEvents:()=>[]},agent={session},signal=new AbortController(),token=Symbol();
    const authority=new SyntheticReleaseAuthority({agent,session,task:host.taskId,route:{provider:'dco-scripted',model:'synthetic'},cwd:'synthetic',config:'synthetic',readCwd:()=>'synthetic',readConfig:()=>'synthetic',now:()=>10,releaseExpires:100,executionExpires:100,classification:'synthetic',expectedBinding:binding,allowedTargets:['session-history','result-observer']});
    authority.admit({agent,session,task:host.taskId,token,signal:signal.signal});authority.claimDispatch({agent,session,token,signal:signal.signal});
    assert.throws(()=>{const json=d.controller().projectCandidateEncoded(s.items[0].coreLogicalId,s.items[0].coreAttemptId).json;authority.stage({token,logicalId:s.items[0].coreLogicalId,attemptId:s.items[0].coreAttemptId,json,binding,validate:()=>binding});});
    assert.equal(authority.receipts().length,0);authority.dispose();
  }
  assert.throws(()=>d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'}),/binding changed/);
  const db=new DatabaseSync(file),row=db.prepare('SELECT payload FROM ledger WHERE id=1').get() as any,state=JSON.parse(row.payload);state.items[0][field]=original;const payload=canonical(state);db.prepare('UPDATE ledger SET payload=?,checksum=? WHERE id=1').run(payload,digest(payload));db.close();
  d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'});d.close();
  if(field==='identity'){const resumed=open(p,f.options,null,()=>true,'resume');assert.throws(()=>resumed.submit(f.request),/duplicate/);assert.equal(resumed.snapshot().reservations,1);resumed.close();}
  }finally{clean(p);}
});
test('R7 altered identity after dispatch fences settlement and reconciliation',async()=>{
  const p=root();try{const f=setup('hang'),d=open(p,f.options,null,()=>true),pending=d.submit(f.request),file=join(p,'task-'+digest({taskId:f.options.host.taskId}).slice(0,24),'ledger.sqlite');
    let db=new DatabaseSync(file),row=db.prepare('SELECT payload FROM ledger WHERE id=1').get() as any,state=JSON.parse(row.payload),original=state.items[0].identity;
    state.items[0].identity='0'.repeat(64);let payload=canonical(state);db.prepare('UPDATE ledger SET payload=?,checksum=? WHERE id=1').run(payload,digest(payload));db.close();
    assert.equal((await pending).status,'unknown_in_flight');const s=d.snapshot();assert.equal(f.backend.invocations,1);assert.equal(f.backend.getProcessEvidence().complete,true);assert.equal(s.items[0].phase,'intent');assert.equal(s.reservations,1);
    assert.throws(()=>d.controller().projectCandidate(s.items[0].coreLogicalId,s.items[0].coreAttemptId));assert.throws(()=>d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'}),/binding changed/);
    db=new DatabaseSync(file);row=db.prepare('SELECT payload FROM ledger WHERE id=1').get() as any;state=JSON.parse(row.payload);state.items[0].identity=original;payload=canonical(state);db.prepare('UPDATE ledger SET payload=?,checksum=? WHERE id=1').run(payload,digest(payload));db.close();
    d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'});d.close();const resumed=open(p,f.options,null,()=>true,'resume');assert.throws(()=>resumed.submit(f.request),/duplicate/);resumed.close();
  }finally{clean(p);}
});
test('R7 altered identity also rejects cancellation settlement without refund',async()=>{
  const p=root();try{const f=setup('hang'),d=open(p,f.options,null,()=>true),pending=d.submit(f.request),file=join(p,'task-'+digest({taskId:f.options.host.taskId}).slice(0,24),'ledger.sqlite');
    let db=new DatabaseSync(file),row=db.prepare('SELECT payload FROM ledger WHERE id=1').get() as any,state=JSON.parse(row.payload),original=state.items[0].identity;
    state.items[0].identity='0'.repeat(64);let payload=canonical(state);db.prepare('UPDATE ledger SET payload=?,checksum=? WHERE id=1').run(payload,digest(payload));db.close();
    d.cancel();assert.equal((await pending).status,'cancelled');for(let i=0;i<40&&!f.backend.isQuiescent();i++)await new Promise(r=>setTimeout(r,50));assert.equal(f.backend.isQuiescent(),true);await new Promise(r=>setImmediate(r));
    const s=d.snapshot();assert.equal(s.items[0].phase,'intent');assert.equal(s.reservations,1);assert.ok(d.controller().snapshot().events.some(e=>e.type==='durable_cancel_failed'));
    assert.throws(()=>d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'}),/binding changed/);
    db=new DatabaseSync(file);row=db.prepare('SELECT payload FROM ledger WHERE id=1').get() as any;state=JSON.parse(row.payload);state.items[0].identity=original;payload=canonical(state);db.prepare('UPDATE ledger SET payload=?,checksum=? WHERE id=1').run(payload,digest(payload));db.close();
    d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'});d.close();
  }finally{clean(p);}
});
test('R7 actual child follows committed attempt and exact input digest',async()=>{
  const p=root();let d:any;try{
    let before:any;const f=setup('normal',(info:any)=>{before=d.snapshot();const item=before.items[0];assert.equal(item.phase,'intent');assert.equal(before.reservations,1);assert.equal(item.coreAttemptId,info.attemptId);assert.equal(item.coreLogicalId,info.logicalId);assert.equal(item.inputDigest,info.inputDigest);assert.equal(info.inputDigest,digest(canonical(f.options.inputs)));});
    d=open(p,f.options);const result=await d.submit(f.request);assert.equal(result.status,'completed');assert.equal(f.backend.invocations,1);
    const s=d.snapshot();assert.equal(s.items[0].phase,'completed');assert.equal(s.reservations,0);assert.equal(s.items[0].usageTokens,10);
    const core=d.controller();const item=s.items[0];assert.equal(core.projectCandidate(item.coreLogicalId,item.coreAttemptId).text,canonical(f.options.inputs));
    assert.throws(()=>core.independentReview(item.coreLogicalId,{}),/unsupported/);assert.throws(()=>core.acceptByHost(item.coreLogicalId,'revision-1'),/unsupported/);d.close();
  }finally{clean(p);}
});
test('R7 host handle identifies the synthetic subprocess rather than Mock',async()=>{
  const p=root();try{const f=setup(),d=open(p,f.options),owned=createDcoProvider(()=>d.controller()),parent={};owned.bindParent(parent);
    const handle=await owned.toolProvider.start({parent,signal:new AbortController().signal,prompt:[{type:'text',text:JSON.stringify(f.request)}]});
    assert.match(handle.id,/^dco-r7-synthetic-/);assert.equal((await handle.result).stopReason,'completed');await handle.dispose();d.close();
  }finally{clean(p);}
});
test('R7 intent failure prevents subprocess boundary',()=>{const p=root();try{const f=setup(),d=open(p,f.options,'begin_fail');assert.throws(()=>d.submit(f.request));assert.equal(f.backend.invocations,0);assert.equal(d.snapshot().items.length,0);d.close();}finally{clean(p);}});
test('R7 durable review request and forged model fields are denied before launch',()=>{
  const p=root();try{const f=setup(),d=open(p,f.options);assert.throws(()=>d.submit({...f.request,mode:'review'}),/unsupported/);
    assert.throws(()=>d.submit({...f.request,provider:'claude'} as any));assert.equal(f.backend.invocations,0);assert.equal(d.snapshot().items.length,0);d.close();
  }finally{clean(p);}
});
for(const fault of [null,'not_sent_fail'])test('R7 post-commit expiry does not launch and settles conservatively '+fault,async()=>{
  const p=root();try{const f=setup();let n=0;f.options.clock=()=>++n===1?f.now.value:Date.parse('2027-01-01T00:00:00.000Z');const d=open(p,f.options,fault,()=>true),r=await d.submit(f.request),s=d.snapshot();
  assert.equal(f.backend.invocations,0);assert.equal(s.items[0].phase,fault?'intent':'not_sent');assert.equal(s.reservations,fault?1:0);assert.equal(r.status,fault?'unknown_in_flight':'pre_dispatch_failure');
  if(fault)d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'synthetic'});d.close();}finally{clean(p);}
});
for(const mode of ['exit-nonzero','invalid-utf8'])test('R7 uncertain '+mode+' keeps reservation and no candidate',async()=>{
  const p=root();try{const f=setup(mode),d=open(p,f.options,null,()=>true),r=await d.submit(f.request),s=d.snapshot();assert.equal(r.status,'unknown_in_flight');assert.equal(f.backend.invocations,1);assert.equal(s.reservations,1);assert.throws(()=>d.controller().projectCandidate(s.items[0].coreLogicalId,s.items[0].coreAttemptId));d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'});d.close();}finally{clean(p);}
});
test('R7 failed settlement fences valid synthetic result',async()=>{const p=root();try{const f=setup(),d=open(p,f.options,'settle_fail',()=>true),r=await d.submit(f.request),s=d.snapshot();assert.equal(r.status,'unknown_in_flight');assert.equal(s.reservations,1);assert.equal(s.items[0].phase,'intent');assert.throws(()=>d.controller().projectCandidate(s.items[0].coreLogicalId,s.items[0].coreAttemptId));d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'});d.close();}finally{clean(p);}});
test('R7 settled candidate still needs exact managed authority and one receipt',async()=>{
  const p=root();try{const f=setup(),d=open(p,f.options);assert.equal((await d.submit(f.request)).status,'completed');
    const item=d.snapshot().items[0],core=d.controller(),logicalId=item.coreLogicalId,attemptId=item.coreAttemptId,binding=core.describeCandidate(logicalId,attemptId);
    const session={id:'synthetic',snapshotEvents:()=>[]},agent={session},signal=new AbortController(),make=()=>new SyntheticReleaseAuthority({agent,session,task:'task-synthetic',route:{provider:'dco-scripted',model:'synthetic'},cwd:'synthetic',config:'synthetic',readCwd:()=>'synthetic',readConfig:()=>'synthetic',now:()=>10,releaseExpires:100,executionExpires:100,classification:'synthetic',expectedBinding:binding,allowedTargets:['session-history','result-observer','coordinator']});
    const stage=(authority:any,token:symbol)=>{authority.admit({agent,session,task:'task-synthetic',token,signal:signal.signal});authority.claimDispatch({agent,session,token,signal:signal.signal});const json=core.projectCandidateEncoded(logicalId,attemptId).json;authority.stage({token,logicalId,attemptId,json,binding,validate:()=>core.describeCandidate(logicalId,attemptId)});return json;};
    const denied=make(),first=Symbol();stage(denied,first);denied.revokeRelease();assert.throws(()=>denied.publish({agent,session,token:first}));assert.equal(denied.receipts().length,0);denied.dispose();
    const allowed=make(),second=Symbol(),json=stage(allowed,second),published=allowed.publish({agent,session,token:second});assert.equal(published.json,json);assert.equal(published.receipt.sha256,digest(json));assert.equal(allowed.receipts().length,1);assert.throws(()=>allowed.publish({agent,session,token:second}));allowed.dispose();
    assert.throws(()=>core.independentReview(logicalId,{}),/unsupported/);assert.throws(()=>core.acceptByHost(logicalId,'revision-1'),/unsupported/);d.close();
  }finally{clean(p);}
});
for(const action of ['cancel','timeout'])test('R7 manual '+action+' fences the candidate and holds reservation',async()=>{
  const p=root();try{const f=setup('hang'),d=open(p,f.options,null,()=>true),pending=d.submit(f.request);d.controller()[action]();assert.equal((await pending).status,action==='cancel'?'cancelled':'timeout');
    for(let i=0;i<40&&!f.backend.isQuiescent();i++)await new Promise(r=>setTimeout(r,50));assert.equal(f.backend.isQuiescent(),true);assert.equal(f.backend.getProcessEvidence().complete,true);await new Promise(r=>setImmediate(r));
    const s=d.snapshot();assert.equal(s.reservations,1);assert.throws(()=>d.controller().projectCandidate(s.items[0].coreLogicalId,s.items[0].coreAttemptId));
    assert.throws(()=>d.submit({...f.request,objective:'new'}),/in-flight|unresolved/);d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'});d.close();
  }finally{clean(p);}
});
test('R7 unresolved attempt survives restart and rejects duplicate or stale evidence',async()=>{
  const p=root();try{const child=spawnSync(process.execPath,['--no-warnings','tests/r7-durable-child.cjs',p],{encoding:'utf8',timeout:10000});assert.equal(child.status,77);assert.match(child.stdout,/synthetic unknown/);
    const changed=setup('normal');assert.throws(()=>open(p,changed.options,null,()=>true,'resume'),/binding/);
    const f=setup('invalid-utf8'),d=open(p,f.options,null,()=>true,'resume'),s=d.snapshot(),item=s.items[0];assert.equal(item.phase,'unknown_in_flight');assert.equal(s.reservations,1);
    assert.throws(()=>d.submit(f.request),/unresolved/);assert.equal(f.backend.invocations,0);
    assert.throws(()=>d.reconcile({attemptId:'attempt-00000000-0000-0000-0000-000000000000',quiescence:'confirmed',effects:'none',evidence:'fixture'}));assert.equal(d.snapshot().reservations,1);
    d.reconcile({attemptId:item.attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'});assert.throws(()=>d.submit(f.request),/duplicate/);
    const next=d.submit({...f.request,objective:'different synthetic objective'}),before=d.snapshot(),newAttempt=before.items[1].attemptId;
    assert.notEqual(newAttempt,item.attemptId);assert.throws(()=>d.reconcile({attemptId:item.attemptId,quiescence:'confirmed',effects:'none',evidence:'fixture'}));assert.deepEqual(d.snapshot(),before);
    assert.equal((await next).status,'unknown_in_flight');d.reconcile({attemptId:newAttempt,quiescence:'confirmed',effects:'none',evidence:'fixture'});d.close();
  }finally{clean(p);}
});
