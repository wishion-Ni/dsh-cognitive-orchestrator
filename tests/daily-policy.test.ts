import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {canonical,digest} from '../src/contracts.ts';
import {
  DAILY_ATTESTATION_KINDS,buildDailyBundle,dailyPolicyTemplate,validateDailyBundle,validateDailyPolicy,
} from '../src/consult/daily-policy.ts';
import {manualInputDigest} from '../src/consult/operator-evidence.ts';

const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const shaFile=(p:string)=>sha(readFileSync(p));
const now=Date.now();
const resourceDigest=sha('daily-test-resource');

function policy(overrides:any={}){
  const executable=process.execPath;
  return {
    version:1,resourceDigest,nativeRoute:'native_team_subscription',provider:'official-claude-code',
    adapterVersion:'official-cli-2.1.334',executable,executableDigest:shaFile(executable),executableVersion:'2.1.334',
    model:'claude-sonnet-4-6',coordinatorProvider:'deepseek-account',coordinatorModel:'deepseek-flash',
    classification:'public-safe',ownerDomain:'personal',scopes:['read'],baseline:'e4bf60fd5ff8ad93a4b2c02d2c72dce53027ad18',
    maxContextBytes:32768,maxDeadlineMs:60000,maxAttemptsPerSession:3,
    responseCompatibility:{verified:true,resultDigest:sha('response'),observedAt:now-2000,executableDigest:shaFile(executable),
      resourceDigest,state:'current',scope:'ordinary_public_safe_p0'},
    economicEvidence:{kind:'owner_attested_quota_stop',resourceDigest,route:'native_team_subscription',
      assertion:'allowance_exhaustion_stops_without_extra_charge',source:'resource_user',sourceDigest:sha('owner'),
      confirmedAt:now-2000,observedAt:null,scope:'ordinary_public_safe_p0',
      limitations:'Synthetic daily test is not a billing guarantee.',state:'current'},
    attestations:DAILY_ATTESTATION_KINDS.map(kind=>({kind,summary:'Stable daily test attestation for '+kind+' is current for this scope.',
      referenceDigest:sha(kind),observedAt:now-2000})),
    issuedAt:now-1000,expiresAt:now+3590000,...overrides,
  };
}

function context(){
  const session={id:'session-daily-test-1'};
  const selection={provider:'deepseek-account',model:'deepseek-flash'};
  const tools=[{name:'read',description:'Read a file',parameters:{type:'object'}},{name:'glob',description:'Find files',parameters:{}}];
  const providers=[{id:'deepseek-account'}];
  const retention=[['sessionPersistence',true],['sessionQuery',true],['sessionProjections',true],['storage',true],['attachment',false]];
  const expected={selection,tools,providers,retention};
  return {sessionId:session.id,cwd:process.cwd(),selection,tools,providers,retention,expected,config:canonical(expected)};
}

test('daily policy is bounded and stable attestations are retained',()=>{
  const v=validateDailyPolicy(policy(),now);
  assert.match(v.policyDigest,/^[a-f0-9]{64}$/);
  assert.throws(()=>validateDailyPolicy(policy({expiresAt:now-1}),now));
  assert.throws(()=>validateDailyPolicy(policy({issuedAt:now-7200000,expiresAt:now+1000}),now));
  assert.throws(()=>validateDailyPolicy(policy({responseCompatibility:{...policy().responseCompatibility,verified:false}}),now));
  assert.throws(()=>validateDailyPolicy(dailyPolicyTemplate(now),now));
});

test('daily builder derives the exact grant, input, session, route and argv digests',()=>{
  const p=policy(),ctx=context();
  const built=buildDailyBundle(p,{task:'Review retry handling for the public test fixture.',mode:'review',
    toolScope:'read',inputs:{'src/foo.ts':'export const retry = 1;\n'}},ctx,now);
  const bundle=built.bundle;
  assert.equal(bundle.approval.grantDigest,digest(bundle.controllerOptions.grant));
  assert.equal(bundle.approval.inputDigest,manualInputDigest(bundle.controllerOptions,bundle.plannedRequest));
  assert.equal(bundle.approval.sessionDigest,sha(ctx.sessionId));
  assert.equal(bundle.approval.dshConfigDigest,sha(ctx.config));
  assert.equal(bundle.approval.implementationDigest,validateDailyBundle(bundle,p,ctx,now).approval.implementationDigest);
  assert.equal(bundle.controllerOptions.grant.inputHashes['src/foo.ts'],digest('export const retry = 1;\n'));
});

test('daily bundle rejects wrong session, route, input and expired approval',()=>{
  const p=policy(),ctx=context();
  const built=buildDailyBundle(p,{task:'Review retry handling for the public test fixture.',mode:'review',
    toolScope:'read',inputs:{'src/foo.ts':'export const retry = 1;\n'}},ctx,now);
  const bundle=built.bundle;
  assert.doesNotThrow(()=>validateDailyBundle(bundle,p,ctx,now));
  const wrongSession={...ctx,sessionId:'session-daily-test-2'};
  assert.throws(()=>validateDailyBundle(bundle,p,wrongSession,now));
  const wrongRoute=context();wrongRoute.selection={provider:'deepseek-account',model:'other-model'};
  wrongRoute.expected={...wrongRoute.expected,selection:wrongRoute.selection};wrongRoute.config=canonical(wrongRoute.expected);
  assert.throws(()=>validateDailyBundle(bundle,p,wrongRoute,now));
  const changed=structuredClone(bundle);changed.controllerOptions.inputs['src/foo.ts']='changed';
  assert.throws(()=>validateDailyBundle(changed,p,ctx,now));
  assert.throws(()=>validateDailyBundle(bundle,p,ctx,now+70000));
  assert.throws(()=>buildDailyBundle(p,{task:'x',mode:'review',toolScope:'none',inputs:{'a.txt':'x'}},ctx,now));
  assert.throws(()=>buildDailyBundle(p,{task:'x',mode:'review',toolScope:'read',inputs:{'../escape.txt':'x'}},ctx,now));
});
