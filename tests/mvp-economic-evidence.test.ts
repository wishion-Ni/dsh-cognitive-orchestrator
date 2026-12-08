import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {operatorScopeDigest,validateOperatorBundle} from '../src/consult/operator-evidence.ts';

const now=1800000000000,sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const claims=['policyAdopted','resourceAuthorized','nativeRoute','configurationReviewed','noTools','retentionApproved',
 'noMaterialConflict','residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized'];
function makeBundle(patch:any={},approvalPatch:any={}){
 const config={version:1,entries:[{synthetic:true}],externalSources:['windows-registry','server-managed'].map(kind=>({
  kind,assertion:'operator-attested',evidenceDigest:'e'.repeat(64),observedAt:now-2000}))};
 const economic={kind:'owner_attested_quota_stop',resourceDigest:'a'.repeat(64),route:'native_team_subscription',
  assertion:'allowance_exhaustion_stops_without_extra_charge',source:'resource_user',sourceDigest:'9'.repeat(64),
  confirmedAt:now-7200000,observedAt:null,scope:'ordinary_public_safe_p0',
  limitations:'Synthetic owner assertion is not a billing guarantee.',state:'current',...patch};
 const a:any={version:1,mode:'observation',resourceDigest:'a'.repeat(64),grantDigest:'b'.repeat(64),inputDigest:'c'.repeat(64),
  allocationDigest:'d'.repeat(64),configurationDigest:sha(JSON.stringify(config)),coverageDigest:'e'.repeat(64),
  implementationDigest:'7'.repeat(64),argvDigest:'1'.repeat(64),sessionDigest:'2'.repeat(64),dshConfigDigest:'3'.repeat(64),executableDigest:'4'.repeat(64),
  grantId:'grant',taskId:'task',coordinatorProvider:'route',coordinatorModel:'model',executable:'synthetic',executableVersion:'1',model:'sonnet',
  dshExecutable:null,dshExecutableDigest:null,dshExecutableVersion:null,dshAsarDigest:null,dshProfileDigest:null,
  issuedAt:now-1000,expiresAt:now+1000,responseCompatibilityVerified:false,responseEvidenceDigest:null,economicEvidence:economic};
 for(const k of claims)a[k]=true;Object.assign(a,approvalPatch);
 const scopeDigest=operatorScopeDigest(a),attestations=claims.map(kind=>({kind,summary:'Synthetic reviewed evidence description.',
  referenceDigest:'f'.repeat(64),scopeDigest,observedAt:now-2000}));
 return {approval:a,configuration:config,attestations};
}
test('owner economic confirmation remains distinct and can outlive one hour',()=>{
 const b=makeBundle();assert.equal(validateOperatorBundle(b,now).verifiedExternally,false);
 assert.equal(b.approval.economicEvidence.observedAt,null);
 assert.equal(Object.hasOwn(b.approval,'creditsDisabled'),false);
 assert.throws(()=>validateOperatorBundle(makeBundle({}, {creditsDisabled:true}),now));
});
test('official control evidence has its own source, assertion and freshness',()=>{
 const official={kind:'official_control_verified',source:'official_control_evidence',assertion:'official_credits_disabled',
  confirmedAt:now-1000,observedAt:now-2000};
 assert.doesNotThrow(()=>validateOperatorBundle(makeBundle(official),now));
 assert.throws(()=>validateOperatorBundle(makeBundle({...official,source:'resource_user'}),now));
 assert.throws(()=>validateOperatorBundle(makeBundle({...official,observedAt:null}),now));
 assert.throws(()=>validateOperatorBundle(makeBundle({...official,confirmedAt:now-7200000,observedAt:now-7200000}),now));
 assert.throws(()=>validateOperatorBundle(makeBundle({source:'official_control_evidence'}),now));
 assert.throws(()=>validateOperatorBundle(makeBundle({assertion:'official_credits_disabled'}),now));
});
test('resource, subscription route, scope and known invalidation are fail closed',()=>{
 for(const patch of [{resourceDigest:'0'.repeat(64)},{route:'api_key'}, {scope:'unrelated'},
  {state:'revoked'},{state:'contradicted'},{state:'changed'},{state:'unknown'},{sourceDigest:''},
  {confirmedAt:now+1},{observedAt:now-1000},{limitations:''}]){
  assert.throws(()=>validateOperatorBundle(makeBundle(patch),now),JSON.stringify(patch));
 }
});
test('economic evidence never replaces execution, allocation or other current gates',()=>{
 for(const flag of ['manualApproved','allocationAuthorized','resourceAuthorized','nativeRoute','noTools']){
  assert.throws(()=>validateOperatorBundle(makeBundle({}, {[flag]:false}),now),flag);
 }
 const b=makeBundle();b.attestations[0].observedAt=now-3600001;
 assert.throws(()=>validateOperatorBundle(b,now));
 const expired=makeBundle({}, {issuedAt:now-7200000,expiresAt:now-3600000});
 assert.throws(()=>validateOperatorBundle(expired,now));
});

test('operator templates default to unknown economic evidence and no authority',()=>{
 for(const mode of ['observation','manual']){
  const r=spawnSync(process.execPath,['--no-warnings','src/consult/operator.ts','template',mode],{encoding:'utf8',shell:false,timeout:5000});
  assert.equal(r.status,0);const template=JSON.parse(r.stdout);
  assert.equal(template.approval.economicEvidence.kind,'');assert.equal(template.approval.economicEvidence.state,'unknown');
  assert.equal(template.approval.manualApproved,false);assert.equal(template.approval.allocationAuthorized,false);
  assert.equal(Object.hasOwn(template.approval,'creditsDisabled'),false);
  if(mode==='manual'){
   const source=template.configuration.externalSources.find((v:any)=>v.kind==='server-managed');
   assert.equal(source.assertion,'official_client_observed');assert.equal(source.state,'unknown');
   assert.equal(source.hookCoverage,'unknown');assert.equal(source.destinationCoverage,'unknown');
   assert.equal(source.observedAt,null);assert.equal(source.applicableAt,null);assert.equal(template.approval.environmentDigest,'');assert.equal(template.approval.attestationsDigest,'');
   const stable=template.attestations.find((v:any)=>v.kind==='implementationReviewed');
   assert.equal(stable.observedAt,null);assert.equal(stable.applicableAt,null);assert.equal(stable.state,'unknown');
  }
 }
});
test('economic source and state are bound to the approved scope',()=>{
 const bundle=makeBundle();assert.doesNotThrow(()=>validateOperatorBundle(bundle,now));
 bundle.approval.economicEvidence.sourceDigest='0'.repeat(64);
 assert.throws(()=>validateOperatorBundle(bundle,now));
});
