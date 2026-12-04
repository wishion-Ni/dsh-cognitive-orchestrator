import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validateOperatorRecord} from '../src/consult/host-approval.ts';
import {p0Argv,P0_EXECUTABLE_SHA256,P0_INPUT_SHA256,P0_LIMITS} from '../src/consult/p0-manifest.ts';
import {executeOfficialAttempt} from '../src/consult/claude-cli.ts';
const h=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const now=10000000;
function record(){return {version:1,purpose:'private-p0',attemptId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',approvalId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  resourceDigest:h('resource'),authorityEvidenceDigest:h('authority'),riskEvidenceDigest:h('risk'),authenticationEvidenceDigest:h('auth'),
  configurationDigest:h('configuration'),executablePath:'C:\\fixture\\claude.exe',executablePathDigest:h('C:\\fixture\\claude.exe'),executableDigest:P0_EXECUTABLE_SHA256,privateRootDigest:h('root'),
  disclosureDigest:h('disclosure'),inputDigest:P0_INPUT_SHA256,argvDigest:h(p0Argv('fixture-model')),limitsDigest:h(P0_LIMITS),model:'fixture-model',
  subscriptionRoute:'subscription',executionApproval:'approved',issuedAt:now-1,expiresAt:now+1000};}
test('record validation is not a real execution capability',async()=>{
  const approved=validateOperatorRecord(record(),now);assert.ok(Object.isFrozen(approved));
  await assert.rejects(()=>executeOfficialAttempt(approved),/denied/);
});
test('record must bind attempt, authority evidence, manifest and current approval',()=>{
  for(const bad of [{attemptId:'bad'}, {authorityEvidenceDigest:'missing'}, {inputDigest:h('different')}, {model:'other-model'},
    {argvDigest:h('other')},{limitsDigest:h('other')},{executableDigest:h('other')},{executablePath:'C:\\fixture\\other.exe'},{subscriptionRoute:'api-key'},
    {executionApproval:'approved-by-caller'}, {issuedAt:now+1}, {expiresAt:now}, {expiresAt:now+3600001}, {extra:true}])
    assert.throws(()=>validateOperatorRecord({...record(),...bad},now),/denied/);
});
