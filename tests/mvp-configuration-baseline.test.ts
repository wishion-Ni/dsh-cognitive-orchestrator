import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,realpathSync,writeFileSync,lstatSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fixture} from '../fixtures/synthetic.ts';
import {digest} from '../src/contracts.ts';
import {manualArgv} from '../src/consult/manual-manifest.ts';
import {manualInputDigest,operatorScopeDigest,validateOperatorBundle,attestationSetDigest} from '../src/consult/operator-evidence.ts';
import {validateConfigurationSources,verifyConfigurationEvidence,manualExecutionEnvironment,manualEnvironmentDigest,officialClientObservationDigest,officialClientProvenanceDigest} from '../src/consult/config-evidence.ts';

const now=1800000000000,sha=(x:string)=>createHash('sha256').update(x,'utf8').digest('hex'),h=(c:string)=>c.repeat(64);
const kinds=['policyAdopted','resourceAuthorized','nativeRoute','configurationReviewed','noTools','retentionApproved','noMaterialConflict',
 'residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized','responseCompatibilityVerified'];
const stable=new Set(['policyAdopted','resourceAuthorized','nativeRoute','noTools','retentionApproved','implementationReviewed','responseCompatibilityVerified']);
function create(){
 const parent=realpathSync(tmpdir()),root=mkdtempSync(join(parent,'dco-policy-')),file=join(root,'settings.json');
 writeFileSync(file,'{}');const st=lstatSync(file),f=fixture(),{host,grant,capability,budget,inputs}=f.options,o:any=structuredClone({host,grant,capability,budget,inputs});
 const req=structuredClone(f.request);
 Object.assign(o.host,{provider:'official-claude-code',resourceId:h('a'),adapterVersion:'official-cli-2.1.334',classification:'public-safe',audience:'approved'});
 Object.assign(o.grant,{provider:o.host.provider,resourceId:o.host.resourceId,adapterVersion:o.host.adapterVersion,classification:o.host.classification,audience:o.host.audience,ownerDomain:'personal',scopes:[],inputHashes:{}});
 Object.assign(o.capability,{provider:o.host.provider,adapterVersion:o.host.adapterVersion,mockOnly:false,scopes:[]});
 Object.assign(o.budget,{maxDelegations:1,maxAttempts:1,reviewReserve:0});o.inputs={};req.inputRefs=[];req.requestedScope=[];
 const context={selection:{provider:'deepseek-account',model:'deepseek-flash'},tools:[{name:'dco_delegate'}],providers:[{id:'deepseek-account'}],
  forbidden:Array.from({length:7},(_,i)=>['f'+i,false]),retention:Array.from({length:5},(_,i)=>['r'+i,false])};
 const config:any={version:1,entries:[{path:file,exists:true,size:st.size,mtimeMs:st.mtimeMs,ctimeMs:st.ctimeMs}],externalSources:[
  {kind:'windows-registry',assertion:'operator-attested',evidenceDigest:h('e'),observedAt:now-2000},
  {kind:'server-managed',assertion:'official_client_observed',evidenceDigest:h('e'),observedAt:now-23*3600000,applicableAt:now-2000,
   resourceDigest:h('a'),route:'native_team_subscription',executableDigest:h('4'),executableVersion:'2.1.334',environmentDigest:h('1'),
   diagnostic:'claude_doctor',remoteStatus:'reported_none_configured',organizationPolicy:'reported_loaded',reportDigest:h('b'),provenanceDigest:'',
   limitations:'Synthetic diagnostic does not prove complete policy or hooks.',hookCoverage:'unknown',destinationCoverage:'unknown',
   scope:'ordinary_public_safe_p0',state:'current',changeStatus:'no_known_change',compatibility:'no_known_incompatibility',
   inputDigest:'',recipientSessionDigest:'',recipientContextDigest:'',implementationDigest:h('7'),argvDigest:sha(JSON.stringify(manualArgv('sonnet'))),observationDigest:''}]};
 const id='session-policy-test',a:any={version:1,mode:'manual',resourceDigest:h('a'),grantDigest:digest(o.grant),grantId:o.grant.id,taskId:o.host.taskId,
  inputDigest:manualInputDigest(o,req),allocationDigest:h('d'),configurationDigest:sha(JSON.stringify(config)),coverageDigest:h('e'),
  implementationDigest:h('7'),environmentDigest:h('1'),attestationsDigest:'',argvDigest:sha(JSON.stringify(manualArgv('sonnet'))),sessionDigest:sha(id),
  dshConfigDigest:sha(JSON.stringify(context)),executableDigest:h('4'),coordinatorProvider:'deepseek-account',coordinatorModel:'deepseek-flash',
  executable:'C:\\INERT\\claude.exe',executableVersion:'2.1.334',model:'sonnet',
  dshExecutable:'C:\\INERT\\dsh.exe',dshExecutableDigest:h('5'),dshExecutableVersion:'0.2.2-rc.5',dshAsarDigest:h('8'),dshProfileDigest:h('6'),
  responseEvidenceDigest:h('8'),issuedAt:now-1000,expiresAt:now+1000,
  economicEvidence:{kind:'owner_attested_quota_stop',resourceDigest:h('a'),route:'native_team_subscription',assertion:'allowance_exhaustion_stops_without_extra_charge',
   source:'resource_user',sourceDigest:h('9'),confirmedAt:now-72*3600000,observedAt:null,scope:'ordinary_public_safe_p0',
   limitations:'Synthetic assertion is not a billing guarantee.',state:'current'}};
 for(const k of kinds)a[k]=true;
Object.assign(config.externalSources[1],{inputDigest:a.inputDigest,recipientSessionDigest:a.sessionDigest,recipientContextDigest:a.dshConfigDigest});
 config.externalSources[1].provenanceDigest=officialClientProvenanceDigest(config.externalSources[1].reportDigest,config.externalSources[1].observedAt);
 config.externalSources[1].observationDigest=officialClientObservationDigest(config.externalSources[1]);
 const attestations=kinds.map(kind=>stable.has(kind)?
  {kind,summary:'Synthetic reviewed scoped evidence description.',referenceDigest:h('f'),scopeDigest:'',observedAt:now-72*3600000,applicableAt:now-2000,state:'current'}:
  {kind,summary:'Synthetic reviewed scoped evidence description.',referenceDigest:h('f'),scopeDigest:'',observedAt:now-2000});
 const b:any={approval:a,configuration:config,attestations,controllerOptions:o,plannedRequest:req,dshSessionId:id,expectedDshContext:context};
 function seal(){a.configurationDigest=sha(JSON.stringify(config));a.attestationsDigest=attestationSetDigest(attestations);const scope=operatorScopeDigest(a);for(const e of attestations)e.scopeDigest=scope;}
 function hostCheck(){validateOperatorBundle(b,now);return verifyConfigurationEvidence(config,[root],a.configurationDigest,{model:a.model,argvDigest:a.argvDigest,coverageDigest:a.coverageDigest,managedRoot:join(root,'managed'),now,approvalIssuedAt:a.issuedAt,requireExternalSources:true,approval:a});}
 function cleanup(){const actual=realpathSync(root);assert.equal(dirname(actual).toLowerCase(),parent.toLowerCase());rmSync(actual,{recursive:true});}
 seal();return {b,a,config,source:config.externalSources[1],registry:config.externalSources[0],attestations,seal,host:hostCheck,root,file,cleanup};
}
function denied(change:(x:ReturnType<typeof create>)=>void){
 const x=create();try{const oldObserved=x.source.observedAt;change(x);if(x.source.assertion==='official_client_observed'){if(x.source.observedAt!==oldObserved)x.source.provenanceDigest=officialClientProvenanceDigest(x.source.reportDigest,x.source.observedAt);x.source.observationDigest=officialClientObservationDigest(x.source);}x.seal();assert.throws(()=>validateOperatorBundle(x.b,now));assert.throws(()=>x.host());}finally{x.cleanup();}
}

test('official observed source and old stable observations pass with fresh applicability',()=>{
 const x=create();try{
  assert.equal(validateOperatorBundle(x.b,now).verifiedExternally,false);assert.equal(x.host(),true);
  assert.equal(x.source.hookCoverage,'unknown');assert.equal(x.source.destinationCoverage,'unknown');
  assert.equal(x.attestations.find((v:any)=>v.kind==='policyAdopted').observedAt,now-72*3600000);
 }finally{x.cleanup();}
});
test('official diagnostic requires actual bounded observation and fresh applicability',()=>{
 for(const change of [
  (x:any)=>x.source.observedAt=now-86400001,
  (x:any)=>x.source.observedAt=now+1,
  (x:any)=>{x.source.observedAt=now-86400000+500;},
  (x:any)=>x.source.applicableAt=now-3600001,
  (x:any)=>x.source.applicableAt=now+1,
  (x:any)=>{x.source.observedAt=now-1000;x.source.applicableAt=now-2000;},
  (x:any)=>x.registry.observedAt=now-3600001
 ])denied(change);
});
test('source must bind resource, native route, pinned executable and exact environment',()=>{
 for(const patch of [{resourceDigest:h('b')},{route:'api_key'},{executableDigest:h('3')},{executableVersion:'2.1.335'},
  {environmentDigest:h('2')},{diagnostic:'other'},{scope:'other'},{provenanceDigest:''},{reportDigest:h('c')},
  {inputDigest:h('2')},{recipientSessionDigest:h('2')},{recipientContextDigest:h('2')},{implementationDigest:h('2')},{argvDigest:h('2')}])denied((x:any)=>Object.assign(x.source,patch));
 denied((x:any)=>x.a.environmentDigest=h('2'));
 denied((x:any)=>x.a.argvDigest=h('2'));
});
test('replacing task or recipient cannot reuse the old execution binding',()=>{
 denied((x:any)=>{x.b.dshSessionId='session-different';x.a.sessionDigest=sha(x.b.dshSessionId);});
 denied((x:any)=>{x.b.expectedDshContext.tools[0].description='different';x.a.dshConfigDigest=sha(JSON.stringify(x.b.expectedDshContext));});
 denied((x:any)=>{x.b.plannedRequest.objective='different approved task';x.a.inputDigest=manualInputDigest(x.b.controllerOptions,x.b.plannedRequest);});
 denied((x:any)=>{x.a.implementationDigest=h('3');});
});
test('revoked, changed, contradictory or falsely complete source evidence fails closed',()=>{
 for(const patch of [{state:'revoked'},{state:'contradicted'},{state:'changed'},{changeStatus:'changed'},
  {compatibility:'incompatible'},{hookCoverage:'verified'},{destinationCoverage:'verified'},
  {remoteStatus:'not_reported'},{limitations:''}])denied((x:any)=>Object.assign(x.source,patch));
});
test('organization authority, residual acceptance and one-shot authorization remain mandatory',()=>{
 for(const flag of ['resourceAuthorized','residualRiskAuthorized','disclosureAuthorized','noTools','manualApproved','allocationAuthorized'])
  denied((x:any)=>x.a[flag]=false);
 denied((x:any)=>x.a.allocationDigest='');
 denied((x:any)=>{x.a.issuedAt=now-7200000;x.a.expiresAt=now-3600000;});
});
test('stable claims preserve old observation but need current applicability and scope',()=>{
 for(const change of [
  (e:any)=>e.applicableAt=now-3600001,
  (e:any)=>e.applicableAt=now+1,
  (e:any)=>e.applicableAt=e.observedAt-1,
  (e:any)=>e.state='revoked'
 ])denied((x:any)=>change(x.attestations.find((e:any)=>e.kind==='implementationReviewed')));
 denied((x:any)=>{const e=x.attestations.find((v:any)=>v.kind==='implementationReviewed');delete e.applicableAt;delete e.state;});
 denied((x:any)=>{const e=x.attestations.find((v:any)=>v.kind==='manualApproved');e.observedAt=now-3600001;});
});
test('stable observation and applicability cannot be changed inside an approved scope',()=>{
 const x=create();try{
  const e=x.attestations.find((v:any)=>v.kind==='implementationReviewed');
  e.observedAt-=1;assert.throws(()=>validateOperatorBundle(x.b,now));assert.throws(()=>x.host());
  e.observedAt+=1;e.applicableAt+=1;assert.throws(()=>validateOperatorBundle(x.b,now));assert.throws(()=>x.host());
 }finally{x.cleanup();}
});
test('stable observations require a bound attestation digest even with legacy sources',()=>{
 const x=create();try{
  x.config.externalSources[1]={kind:'server-managed',assertion:'operator-attested',evidenceDigest:x.a.coverageDigest,observedAt:now-2000};
  x.a.configurationDigest=sha(JSON.stringify(x.config));delete x.a.attestationsDigest;
  const scope=operatorScopeDigest(x.a);for(const e of x.attestations)e.scopeDigest=scope;
  assert.throws(()=>validateOperatorBundle(x.b,now));assert.throws(()=>x.host());
 }finally{x.cleanup();}
});
test('changing the original observation time without rebinding its evidence is denied',()=>{
 const x=create();try{x.source.observedAt-=1;x.source.observationDigest=officialClientObservationDigest(x.source);x.seal();assert.throws(()=>validateOperatorBundle(x.b,now));assert.throws(()=>x.host());}finally{x.cleanup();}
});
test('legacy evidence is not silently upgraded and local inventory stays checked',()=>{
 const x=create();try{
  x.config.externalSources[1]={kind:'server-managed',assertion:'operator-attested',evidenceDigest:h('e'),observedAt:now-23*3600000};
  x.seal();assert.throws(()=>validateOperatorBundle(x.b,now));assert.throws(()=>x.host());
  x.config.externalSources[1].assertion='official_client_observed';x.seal();assert.throws(()=>validateOperatorBundle(x.b,now));
 }finally{x.cleanup();}
 const y=create();try{writeFileSync(y.file,'different-sized');assert.doesNotThrow(()=>validateOperatorBundle(y.b,now));assert.throws(()=>y.host());}finally{y.cleanup();}
});
test('execution environment digest changes with actual working directory or environment',()=>{
 const f={profile:'C:\\INERT',appData:'C:\\INERT\\Roaming',localAppData:'C:\\INERT\\Local'};
 const x=manualExecutionEnvironment(f),d=manualEnvironmentDigest(x.cwd,x.env);
 assert.notEqual(manualEnvironmentDigest(x.cwd,{...x.env,TEMP:join(f.localAppData,'different')}),d);
 assert.notEqual(manualEnvironmentDigest(join(f.localAppData,'different'),x.env),d);
 assert.throws(()=>manualEnvironmentDigest(x.cwd,{...x.env,untrusted:'value'}));
});

test('existing planner reports environment and observation bindings without granting execution',{skip:process.platform!=='win32'},()=>{
 const x=create();try{
  const file=join(x.root,'planning.dco-evidence.json');writeFileSync(file,JSON.stringify(x.b));
  const r=spawnSync(process.execPath,['--no-warnings','src/consult/operator.ts','plan-bundle',file],
   {encoding:'utf8',shell:false,timeout:10000,maxBuffer:4096,env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32'}});
  assert.equal(r.status,0);const plan=JSON.parse(r.stdout);
  assert.equal(plan.launchAuthorized,false);assert.match(plan.environmentDigest,/^[a-f0-9]{64}$/);
  assert.equal(plan.attestationsDigest,x.a.attestationsDigest);
  assert.equal(plan.officialClientProvenanceDigest,x.source.provenanceDigest);
  assert.equal(plan.officialClientObservationDigest,x.source.observationDigest);
 }finally{x.cleanup();}
});
