
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {OfflineController} from '../src/run.ts';
import {digest,validatePacket,validateUsage} from '../src/contracts.ts';
import {syntheticResult,syntheticUsage} from '../src/providers/mock.ts';
import {fixture} from '../fixtures/synthetic.ts';

const make=(scenario='success')=>{const f=fixture(scenario);return {...f,c:new OfflineController(f.options)};};
const control=id=>({override:false,reason:'',retryLogicalId:null,reviewAuthorizationId:id});
const reviewFor=(x,overrides={})=>({revision:x.manifest.revision,logicalId:x.logicalId,attemptId:x.attemptId,artifactId:x.manifest.artifactId,sha256:x.manifest.sha256,reviewer:'independent',criteria:['check result'],verdict:'PASS',...overrides});

test('running success cannot be reconciled early and its caller always settles',async()=>{
  const {c,request}=make();const pending=c.submit(request);
  assert.throws(()=>c.reconcileSynthetic({quiescence:'confirmed',effects:'none'}));
  const result=await Promise.race([pending,new Promise((_,reject)=>setTimeout(()=>reject(Error('caller stranded')),250))]);
  assert.equal(result.status,'completed');assert.equal(c.snapshot().inFlight,false);assert.equal(c.snapshot().reservations,0);
});
test('unknown and stopped reconciliation require settled state and mock quiescence',async()=>{
  const {c,request}=make('ambiguous');const p=c.submit(request);
  assert.throws(()=>c.reconcileSynthetic({quiescence:'confirmed',effects:'none'}));
  assert.equal((await p).status,'unknown_in_flight');
  assert.throws(()=>c.reconcileSynthetic({quiescence:'confirmed',effects:'none',untrusted:'extra'}));
  c.reconcileSynthetic({quiescence:'confirmed',effects:'none'});
  const state=c.snapshot();assert.equal(state.inFlight,false);assert.equal(state.reservations,1);assert.equal(state.unknownUsage,1);
  assert.throws(()=>c.submit(request));assert.equal(state.providerCalls,1);
});
test('a model review label cannot spend a protected host reserve',async()=>{
  const f=fixture();f.options.budget={...f.options.budget,maxAttempts:2,maxDelegations:2,reviewReserve:1};
  const c=new OfflineController(f.options),candidate=await c.submit(f.request);c.integrate(candidate.logicalId);
  const rr={...f.request,mode:'review',objective:'arbitrary review'};
  assert.throws(()=>c.submit(rr));assert.equal(c.snapshot().providerCalls,1);
  assert.throws(()=>c.submit({...rr,reviewAuthorizationId:'forged'}));
  assert.throws(()=>c.submit(rr,control('review-auth-999')));
  const id=c.authorizeRequiredReview(candidate.logicalId,rr);
  assert.throws(()=>c.submit({...rr,objective:'different target'},control(id)));
  const ok=await c.submit(rr,control(id));assert.equal(ok.status,'completed');
  const transferred=c.inspectSyntheticTransfer();
  assert.equal(transferred.reviewTarget.sha256,candidate.manifest.sha256);
  assert.equal(transferred.reviewContent,'synthetic result');assert.equal(digest(transferred.reviewContent),candidate.manifest.sha256);
  assert.throws(()=>validatePacket({...transferred,reviewContent:'wrong candidate'}));
  assert.equal(transferred.reviewTarget.logicalId,candidate.logicalId);
  assert.throws(()=>c.submit(rr,control(id)));assert.equal(c.snapshot().attempts,2);
});
test('protected review can follow discretionary work, without exceeding total cap',async()=>{
  const f=fixture();f.options.budget={...f.options.budget,maxAttempts:3,maxDelegations:3,reviewReserve:1};
  const c=new OfflineController(f.options),candidate=await c.submit(f.request);c.integrate(candidate.logicalId);
  await c.submit({...f.request,objective:'another discretionary task'});
  const rr={...f.request,mode:'review'};const id=c.authorizeRequiredReview(candidate.logicalId,rr);
  assert.equal((await c.submit(rr,control(id))).status,'completed');assert.equal(c.snapshot().attempts,3);
  assert.throws(()=>c.submit({...f.request,objective:'over cap'}));
});
test('review authorization is bound to candidate criteria and cannot target stale candidate',async()=>{
  const {c,request}=make();const x=await c.submit(request);c.integrate(x.logicalId);
  assert.throws(()=>c.authorizeRequiredReview(x.logicalId,{...request,mode:'review',acceptanceCriteria:['unrelated']}));
  const rr={...request,mode:'review'},id=c.authorizeRequiredReview(x.logicalId,rr);
  c.changeBaseline('different-revision');assert.throws(()=>c.submit(rr,control(id)));assert.equal(c.snapshot().providerCalls,1);
});
test('review of output A cannot be replayed onto output B with same baseline and criteria',async()=>{
  const {c,request}=make('manual');const pa=c.submit(request);c.resolveMock(syntheticResult('completed',{text:'candidate A'}));const a=await pa;
  c.integrate(a.logicalId);const aReview=reviewFor(a);c.independentReview(a.logicalId,aReview);
  const pb=c.submit(request,{override:true,reason:'host approved new candidate',retryLogicalId:null});
  c.resolveMock(syntheticResult('completed',{text:'candidate B'}));const b=await pb;c.integrate(b.logicalId);
  assert.throws(()=>c.independentReview(b.logicalId,aReview));
  assert.throws(()=>c.independentReview(b.logicalId,{...aReview,logicalId:b.logicalId,attemptId:b.attemptId}));
  assert.throws(()=>c.independentReview(b.logicalId,{...reviewFor(b),attemptId:a.attemptId}));
  assert.throws(()=>c.acceptByHost(b.logicalId,b.manifest.revision));
  c.independentReview(b.logicalId,reviewFor(b));assert.equal(c.acceptByHost(b.logicalId,b.manifest.revision).accepted,true);
  assert.throws(()=>c.acceptByHost(b.logicalId,b.manifest.revision));
});
test('handoff cannot expose remaining work after revoke, expiry, input change, or revision change',async()=>{
  for(const type of ['revoke','expiry','input','revision','cancel']){
    const {c,request,now}=make('partial');const r=await c.submit(request);
    if(type==='revoke')c.revoke();
    if(type==='expiry')now.value=Date.parse('2027-01-02T00:00:00.000Z');
    if(type==='input')c.changeInput('note','changed');
    if(type==='revision')c.changeBaseline('other');
    if(type==='cancel')c.cancel();
    assert.throws(()=>c.handoff(r.logicalId,'independent reviewer'),type);
  }
});
test('only authorized immutable synthetic content actually crosses the mock boundary',async()=>{
  const f=fixture('manual');f.options.inputs.unselected='must not be transferred';
  const c=new OfflineController(f.options),p=c.submit(f.request),packet=c.inspectSyntheticTransfer();
  assert.deepEqual(packet.inputContents,{note:'synthetic evidence only'});
  assert.equal(packet.inputHashes.note,digest(packet.inputContents.note));assert.equal(Object.hasOwn(packet.inputContents,'unselected'),false);
  assert.throws(()=>validatePacket({...packet,inputContents:{note:'altered'}}));
  c.changeInput('note','changed after transfer');
  assert.equal(c.inspectSyntheticTransfer().inputContents.note,'synthetic evidence only');
  c.resolveMock();assert.equal((await p).status,'quarantined');
});
test('changed content is rejected before reaching the mock',()=>{
  const {c,request}=make();c.changeInput('note','changed');
  assert.throws(()=>c.submit(request));assert.equal(c.snapshot().providerCalls,0);assert.equal(c.inspectSyntheticTransfer(),null);
});
test('complete coverage with missing values is invalid and cannot release reservation',async()=>{
  for(const key of ['inputTokens','outputTokens']){
    const u={...syntheticUsage(),[key]:null};if(key==='outputTokens')u.reasoningTokens=null;
    assert.throws(()=>validateUsage(u));
    const {c,request}=make('manual'),p=c.submit(request);
    c.resolveMock({...syntheticResult(),usage:u});assert.equal((await p).status,'unknown_in_flight');
    assert.equal(c.snapshot().reservations,1);assert.equal(c.snapshot().inFlight,true);
  }
});
test('partial reported or complete estimated usage conservatively keeps reservation',async()=>{
  for(const usage of [
    {...syntheticUsage(),coverage:'partial',inputTokens:null},
    {...syntheticUsage(),source:'estimated',estimatedCost:0.1}
  ]){
    const {c,request}=make('manual'),p=c.submit(request);c.resolveMock({...syntheticResult(),usage});
    assert.equal((await p).status,'completed');assert.equal(c.snapshot().reservations,1);assert.equal(c.snapshot().unknownUsage,1);
    assert.equal(c.snapshot().events.find(e=>e.type==='completed').usageTotal,usage.coverage==='complete'?18:null);
  }
  assert.throws(()=>validateUsage({...syntheticUsage(),inputTokens:1.5}));
});
test('set-like field reorder is a duplicate while facts order stays meaningful',async()=>{
  const f=fixture();f.options.inputs.other='other synthetic';f.options.grant.inputHashes.other=digest(f.options.inputs.other);
  f.options.grant.scopes.push('calc');f.options.capability.scopes.push('calc');
  const c=new OfflineController(f.options);
  const r={...f.request,inputRefs:['note','other'],requestedScope:['read','calc'],acceptanceCriteria:['check result','extra'],facts:['alpha','beta']};
  await c.submit(r);
  assert.throws(()=>c.submit({...r,inputRefs:[...r.inputRefs].reverse(),requestedScope:[...r.requestedScope].reverse(),acceptanceCriteria:[...r.acceptanceCriteria].reverse()}));
  assert.equal((await c.submit({...r,facts:[...r.facts].reverse()})).status,'completed');
});
test('dispatch intent precedes boundary; thrown start is ambiguous and never refunded',async()=>{
  const {c,request}=make('throw_ambiguous');const r=await c.submit(request);
  assert.equal(r.status,'unknown_in_flight');const state=c.snapshot();
  assert.equal(state.inFlight,true);assert.equal(state.reservations,1);assert.equal(state.attempts,1);
  assert.deepEqual(state.events.map(x=>x.type),['reserved','dispatch_intent','unknown_in_flight']);
  assert.throws(()=>c.reconcileSynthetic({quiescence:'confirmed',effects:'none'}));
  assert.throws(()=>c.submit(request));assert.equal(c.snapshot().providerCalls,1);
});
test('proven before-send failure releases counters after recording intent',async()=>{
  const {c,request}=make('before_send');const r=await c.submit(request);
  assert.equal(r.status,'pre_dispatch_failure');
  assert.deepEqual(c.snapshot().events.map(x=>x.type),['reserved','dispatch_intent','pre_dispatch_failure']);
  assert.equal(c.snapshot().attempts,0);assert.equal(c.snapshot().reservations,0);assert.equal(c.inspectSyntheticTransfer(),null);
});
test('standalone hanging mock times out without an artificial keepalive',()=>{
  const code=[
    "import {fixture} from './fixtures/synthetic.ts';",
    "import {OfflineController} from './src/run.ts';",
    "const f=fixture('timeout');const now=Date.now();f.options.clock=()=>Date.now();",
    "f.options.grant.verification.checkedAt=new Date(now-1000).toISOString();",
    "f.options.capability.checkedAt=new Date(now-1000).toISOString();",
    "f.options.budget.deadline=new Date(now+70).toISOString();",
    "const c=new OfflineController(f.options);const r=await c.submit(f.request);",
    "console.log(r.status+'|'+c.snapshot().inFlight+'|'+c.snapshot().reservations);"
  ].join('');
  const child=spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:process.cwd(),encoding:'utf8',timeout:3000});
  assert.equal(child.error,undefined);assert.equal(child.status,0,child.stderr);assert.match(child.stdout,/timeout\|true\|1/);
});

test('reserved review is quarantined when its target input changes during dispatch',async()=>{const {c,request}=make('manual');const pa=c.submit(request);c.resolveMock();const a=await pa;c.integrate(a.logicalId);const rr={...request,mode:'review',inputRefs:[],requestedScope:[]};const id=c.authorizeRequiredReview(a.logicalId,rr);const pr=c.submit(rr,control(id));c.changeInput('note','changed');c.resolveMock();assert.equal((await pr).status,'quarantined');assert.equal(c.snapshot().quarantine.length,1);});

test('reserved review candidate content must fit the host context budget',async()=>{const f=fixture('manual');f.options.budget.maxContextBytes=400;const c=new OfflineController(f.options);const p=c.submit(f.request);c.resolveMock(syntheticResult('completed',{text:'x'.repeat(500)}));const x=await p;c.integrate(x.logicalId);assert.throws(()=>c.authorizeRequiredReview(x.logicalId,{...f.request,mode:'review'}),/context exceeded/);assert.equal(c.snapshot().providerCalls,1);});
