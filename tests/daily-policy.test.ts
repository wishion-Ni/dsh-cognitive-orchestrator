import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canonical,digest} from '../src/contracts.ts';
import {DAILY_APPROVAL_WINDOW_MS,DAILY_PROCESS_DEADLINE_MS,buildDailyBundle,dailyPolicyTemplate,validateDailyBundle,validateDailyPolicy} from '../src/consult/daily-policy.ts';
import {manualInputDigest} from '../src/consult/operator-evidence.ts';
import {dailyContext,dailyPolicy,sha,workspace} from './fixtures/daily.ts';

const now=Date.now();

test('daily policy v2 retains old response observation and requires stable evidence',()=>{
  const ws=workspace();try{
    const p=dailyPolicy(ws.folders,now),v=validateDailyPolicy(p,now);
    assert.match(v.policyDigest,/^[a-f0-9]{64}$/);
    assert.ok(now-p.responseCompatibility.observedAt>86400000);
    assert.throws(()=>validateDailyPolicy({...p,implementationDigest:'0'.repeat(64)},now));
    assert.throws(()=>validateDailyPolicy({...p,implementationReviewDigest:'0'.repeat(64)},now));
    assert.throws(()=>validateDailyPolicy({...p,implementationReview:{...p.implementationReview,referenceDigest:'0'.repeat(64)}},now));
    assert.throws(()=>validateDailyPolicy({...p,responseCompatibility:{...p.responseCompatibility,verified:false}},now));
    assert.throws(()=>validateDailyPolicy({...p,recipientScope:'other'},now));
    assert.throws(()=>validateDailyPolicy({...p,scopes:['read']},now));
    assert.throws(()=>validateDailyPolicy({...p,attestations:p.attestations.slice(1)},now));
    const t:any=dailyPolicyTemplate(now);
    assert.equal(t.maxAttemptsPerSession,undefined);assert.equal(t.version,2);
    assert.throws(()=>validateDailyPolicy(t,now));
  }finally{ws.cleanup();}
});

test('daily builder derives exact empty-input scope, session, route and environment bindings',()=>{
  const ws=workspace();try{
    const p=dailyPolicy(ws.folders,now),ctx=dailyContext(process.cwd());
    const built=buildDailyBundle(p,{task:'Review retry handling for the public test fixture.',mode:'review'},ctx,
      {humanAuthorized:true,currentApplicable:true,responseObserved:true,routeMatched:true,implementationReviewed:true,noTools:true},now);
    const b=built.bundle;
    assert.equal(b.approval.grantDigest,digest(b.controllerOptions.grant));
    assert.equal(b.approval.inputDigest,manualInputDigest(b.controllerOptions,b.plannedRequest));
    assert.equal(b.approval.sessionDigest,sha(ctx.sessionId));
    assert.equal(b.approval.dshConfigDigest,sha(ctx.config));
    assert.equal(b.approval.environmentDigest,p.environmentDigest);
    assert.equal(b.approval.policyConfigurationDigest,p.configurationDigest);
    assert.equal(b.approval.expiresAt-b.approval.issuedAt,DAILY_APPROVAL_WINDOW_MS);
    assert.ok(DAILY_PROCESS_DEADLINE_MS<DAILY_APPROVAL_WINDOW_MS);
    assert.equal(b.controllerOptions.budget.deadline,new Date(now+DAILY_APPROVAL_WINDOW_MS).toISOString());
    const official=b.configuration.externalSources.find((s:any)=>s.kind==='server-managed');
    const stableOfficial=p.configuration.externalSources.find((s:any)=>s.kind==='server-managed');
    assert.equal(official.inputDigest,b.approval.inputDigest);
    assert.equal(official.recipientSessionDigest,b.approval.sessionDigest);
    assert.equal(official.recipientContextDigest,b.approval.dshConfigDigest);
    assert.equal(official.observationDigest,stableOfficial.observationDigest);
    assert.equal(official.observedAt,stableOfficial.observedAt);
    assert.deepEqual(b.plannedRequest.inputRefs,[]);assert.deepEqual(b.plannedRequest.requestedScope,[]);
    assert.equal(b.controllerOptions.grant.scopes.length,0);assert.equal(b.controllerOptions.capability.scopes.length,0);
    assert.equal(b.controllerOptions.host.classification,'public-safe');
    assert.doesNotThrow(()=>validateDailyBundle(b,p,ctx,now));
  }finally{ws.cleanup();}
});

test('daily bundle rejects wrong session, route, expired approval and absent evidence',()=>{
  const ws=workspace();try{
    const p=dailyPolicy(ws.folders,now),ctx=dailyContext(process.cwd());
    const e={humanAuthorized:true,currentApplicable:true,responseObserved:true,routeMatched:true,implementationReviewed:true,noTools:true};
    const b=buildDailyBundle(p,{task:'Review retry handling for the public test fixture.',mode:'review'},ctx,e,now).bundle;
    assert.throws(()=>validateDailyBundle(b,p,{...ctx,sessionId:'session-other'},now));
    const wrong=structuredClone(ctx);wrong.selection={provider:'deepseek-account',model:'other'};
    wrong.expected={...wrong.expected,selection:wrong.selection};wrong.config=canonical(wrong.expected);
    assert.throws(()=>validateDailyBundle(b,p,wrong,now));
    assert.throws(()=>validateDailyBundle(b,p,ctx,b.approval.expiresAt+1));
    const changedActual=structuredClone(b);changedActual.approval.inputDigest='0'.repeat(64);
    assert.throws(()=>validateDailyBundle(changedActual,p,ctx,now));
    const changedReview=structuredClone(b);changedReview.approval.implementationReviewDigest='0'.repeat(64);
    assert.throws(()=>validateDailyBundle(changedReview,p,ctx,now));
    assert.throws(()=>buildDailyBundle(p,{task:'Review retry handling.',mode:'review'},ctx,{...e,responseObserved:false},now));
    assert.throws(()=>buildDailyBundle(p,{task:'Review retry handling.',mode:'review'},ctx,{...e,noTools:false},now));
    assert.throws(()=>buildDailyBundle(p,{task:'Review retry handling.',mode:'review'},ctx,{...e,currentApplicable:false},now));
  }finally{ws.cleanup();}
});
