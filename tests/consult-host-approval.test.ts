import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validateOperatorRecord,parseCanonicalPrivateJson} from '../src/consult/host-approval.ts';
import {p0Argv,P0_EXECUTABLE_SHA256,P0_INPUT_SHA256,P0_LIMITS} from '../src/consult/p0-manifest.ts';
import {executeOfficialAttempt} from '../src/consult/claude-cli.ts';
const h=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const now=10000000;
function record(){return {version:1,purpose:'private-p0',attemptId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',approvalId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',authorityGeneration:1,
  resourceDigest:h('resource'),authorityEvidenceDigest:h('authority'),riskEvidenceDigest:h('risk'),authenticationEvidenceDigest:h('auth'),clientStorageEvidenceDigest:h('storage'),
  configurationDigest:h('configuration'),configurationCoverageDigest:h('coverage'),executablePath:'C:\\fixture\\claude.exe',executablePathDigest:h('C:\\fixture\\claude.exe'),executableDigest:P0_EXECUTABLE_SHA256,privateRootDigest:h('root'),
  disclosureDigest:h('disclosure'),inputDigest:P0_INPUT_SHA256,argvDigest:h(p0Argv('fixture-model')),limitsDigest:h(P0_LIMITS),model:'fixture-model',
  subscriptionRoute:'subscription',authorityDecision:'operator-verified',riskDecision:'operator-accepted',authenticationDecision:'operator-verified-child-route',configurationDecision:'operator-verified',
  storageDecision:'operator-verified-private-nonsync',clientStorageDecision:'operator-verified-private',executionApproval:'approved',ledgerLifecycle:'resume',issuedAt:now-1,expiresAt:now+1000};}
test('record validation is not a real execution capability',async()=>{
  const approved=validateOperatorRecord(record(),now);assert.ok(Object.isFrozen(approved));
  await assert.rejects(()=>executeOfficialAttempt(approved),/denied/);
  assert.equal(validateOperatorRecord({...record(),ledgerLifecycle:'create',executionApproval:'not-authorized'},now).ledgerLifecycle,'create');
  assert.throws(()=>validateOperatorRecord({...record(),ledgerLifecycle:'create'},now),/denied/);
});
test('record must bind attempt, authority evidence, manifest and current approval',()=>{
  for(const bad of [{attemptId:'bad'}, {authorityEvidenceDigest:'missing'}, {inputDigest:h('different')}, {model:'other-model'},
    {argvDigest:h('other')},{limitsDigest:h('other')},{executableDigest:h('other')},{executablePath:'C:\\fixture\\other.exe'},{subscriptionRoute:'api-key'},
    {authenticationDecision:'unknown'},{clientStorageDecision:'unknown'},{executionApproval:'approved-by-caller'}, {issuedAt:now+1}, {expiresAt:now}, {expiresAt:now+3600001}, {extra:true}])
    assert.throws(()=>validateOperatorRecord({...record(),...bad},now),/denied/);
});
test('canonical private records reject duplicate and ambiguous JSON',()=>{
  assert.deepEqual(parseCanonicalPrivateJson(Buffer.from('{"a":1}')),{a:1});
  for(const input of ['{"a":1,"a":1}','{"a":1,"\\u0061":1}','{"a": 1}','{"a":1}\n'])
    assert.throws(()=>parseCanonicalPrivateJson(Buffer.from(input)),/denied/);
  assert.throws(()=>parseCanonicalPrivateJson(Buffer.from([0xff,0xff])),/denied/);
});

test('provider-control policy binds current evidence and does not mint an execution capability',async()=>{
  const base={...record(),riskDecision:'operator-verified-credits-disabled',model:'claude-sonnet-5-5',argvDigest:h(p0Argv('claude-sonnet-5-5'))};
  const economicControl={version:1,purpose:base.purpose,attemptId:base.attemptId,approvalId:base.approvalId,resourceDigest:base.resourceDigest,
    authorityEvidenceDigest:base.authorityEvidenceDigest,authenticationEvidenceDigest:base.authenticationEvidenceDigest,authorityGeneration:base.authorityGeneration,
    configurationDigest:base.configurationDigest,configurationCoverageDigest:base.configurationCoverageDigest,disclosureDigest:base.disclosureDigest,
    privateRootDigest:base.privateRootDigest,executablePathDigest:base.executablePathDigest,model:base.model,
    inputDigest:base.inputDigest,argvDigest:base.argvDigest,limitsDigest:base.limitsDigest,executableDigest:base.executableDigest,
    subscriptionRoute:'subscription',usageCredits:'operator-attested-disabled',paidFallback:'prohibited',resourceAuthority:'operator-attested-control-reliance',
    observedAt:now-10,expiresAt:now+1000};
  const approved={...base,economicControl,riskEvidenceDigest:h(economicControl)};
  const validated=validateOperatorRecord(approved,now);assert.equal(validated.riskDecision,'operator-verified-credits-disabled');
  await assert.rejects(()=>executeOfficialAttempt(validated),/denied/);
  const preparation={...approved,ledgerLifecycle:'create',executionApproval:'not-authorized'};
  await assert.rejects(()=>executeOfficialAttempt(validateOperatorRecord(preparation,now)),/denied/);
  for(const bad of [{subscriptionRoute:'api-key'}, {resourceDigest:'missing'}, {riskEvidenceDigest:'missing'},
    {expiresAt:now}, {ledgerLifecycle:'create'}, {economicControl:undefined}, {attemptId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'}])
    assert.throws(()=>validateOperatorRecord({...approved,...bad},now),/denied/);
  for(const change of [{usageCredits:'unknown'}, {paidFallback:'allowed'}, {resourceAuthority:'unknown'}, {subscriptionRoute:'api-key'},
    {resourceDigest:h('other')}, {observedAt:now+1}, {observedAt:now-3600001}, {expiresAt:now}, {expiresAt:now+999}, {expiresAt:now+1001}, {approvalId:'bad'}]){
    const evidence={...economicControl,...change};
    assert.throws(()=>validateOperatorRecord({...approved,economicControl:evidence,riskEvidenceDigest:h(evidence)},now),/denied/);
  }
  assert.throws(()=>validateOperatorRecord(approved,now+1000),/denied/);
  assert.equal(validateOperatorRecord(record(),now).riskDecision,'operator-accepted');
});
