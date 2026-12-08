import {createHash} from 'node:crypto';
import {manualInputDigest,operatorScopeDigest,validateOperatorBundle,validateRecovery} from '../src/consult/operator-evidence.ts';
import {spawnSync} from 'node:child_process';
import {digestStableFile} from '../src/consult/file-integrity.ts';
import {prepareProfileStorage} from '../src/dsh/profile-storage.ts';
import {manualProfileArtifacts} from '../src/dsh/manual-profile.ts';
import {parseProfileInspection} from '../src/dsh/recipient-guard.ts';
import {nativeContextDigestInput} from '../src/dsh/native-manual-plugin.ts';
import {createManualDshComponents} from '../src/dsh/manual-host.ts';
import {SyntheticReleaseAuthority} from '../src/dsh/release.ts';
import {createDcoProvider} from '../src/dsh/provider.ts';
import {createManagedDcoToolPlugin} from '../src/dsh/managed-tool.ts';
import {loadFixedManualHost} from '../src/consult/manual-host.ts';
import {issueOfficialManualCapability} from '../src/providers/manual-process.ts';
import {createOfficialManualBackend} from '../src/providers/manual-backend.ts';
import {digest} from '../src/contracts.ts';
import {OfflineController} from '../src/run.ts';
import {fixture} from '../fixtures/synthetic.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,realpathSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {runInertManualProcess,runOfficialManualProcess,REAL_MANUAL_ENABLED,MANUAL_PROCESS_DEADLINE_MS,MANUAL_PROCESS_CLEANUP_MS,MANUAL_PUBLICATION_TTL_MS} from '../src/providers/manual-process.ts';
import {ManualAttemptRecord} from '../src/consult/manual-record.ts';
import {parseOfficialManualResponse,inspectResponseFraming,supportsObservedFraming} from '../src/providers/manual-response.ts';

const binding=()=>({taskDigest:'a'.repeat(64),resourceDigest:'b'.repeat(64),grantDigest:'c'.repeat(64),authorizationDigest:'e'.repeat(64),allocationDigest:'1'.repeat(64),purpose:'observation' as const,executableDigest:'9'.repeat(64),attemptId:randomUUID()});
function temporary(){
 const parent=realpathSync(tmpdir()),root=mkdtempSync(join(parent,'dco-mvp-'));
 return {root,cleanup(){const actual=realpathSync(root),inside=relative(parent,actual);
  if(!inside||inside==='..'||inside.startsWith('..'+sep)||isAbsolute(inside)||!inside.startsWith('dco-mvp-'))throw Error('unsafe temporary cleanup');
  rmSync(actual,{recursive:true});}};
}
test('official entry is disabled for forged capability before process creation',async()=>{
 assert.equal(REAL_MANUAL_ENABLED,false);
 await assert.rejects(()=>runOfficialManualProcess({}),/disabled/);
});
test('shared launch performs one fixed inert subprocess with bounded capture',async()=>{
 const r=await runInertManualProcess('fixture text');
 assert.equal(r.evidence.localClosure,'observed');assert.equal(r.evidence.executionExit,'successful');
 assert.equal(r.evidence.remote,'unknown');assert.equal(r.evidence.usage,'unknown');
 const out=r.inspect();assert.match(out.stdout.toString(),/fixture text/);
 assert.throws(()=>r.inspect());out.stdout.fill(0);out.stderr.fill(0);
});
test('shared launch fences timed out and cancelled fixture results',async()=>{
 const timed=await runInertManualProcess('fixture','hang',undefined,200);
 assert.equal(timed.evidence.reason,'timeout');assert.throws(()=>timed.inspect());
 const a=new AbortController();const pending=runInertManualProcess('fixture','hang',a.signal);
 setTimeout(()=>a.abort(),100);const r=await pending;assert.equal(r.evidence.reason,'cancelled');assert.throws(()=>r.inspect());
});
test('committed intent retains the exact attempt and denies redispatch across restart',()=>{
 const t=temporary(),b=binding();try{
  let db=new ManualAttemptRecord(t.root,'create');db.begin(b);db.close();
  const child=spawnSync(process.execPath,['--no-warnings','tests/fixtures/manual-record-restart.cjs',t.root],{shell:false,encoding:'utf8',timeout:5000,env:{SystemRoot:process.env.SystemRoot??'C:\\Windows',WINDIR:process.env.WINDIR??'C:\\Windows'}});
  assert.equal(child.status,0);assert.equal(child.stdout,'DUPLICATE_DENIED');
  db=new ManualAttemptRecord(t.root,'open');const before=db.snapshot();
  assert.equal(before.length,1);assert.equal(before[0].state,'intent');assert.equal(before[0].usage,'unknown');assert.equal(before[0].reservation,'retained');
  assert.throws(()=>db.begin(b));assert.throws(()=>db.begin({...binding(),taskDigest:'d'.repeat(64)}));
  assert.throws(()=>db.observe({...b,grantDigest:'e'.repeat(64)},null));assert.deepEqual(db.snapshot(),before);
  db.observe(b,'f'.repeat(64),'observed','object');assert.equal(db.snapshot()[0].state,'observed');db.close();
  db=new ManualAttemptRecord(t.root,'open');assert.equal(db.snapshot()[0].result_digest,'f'.repeat(64));assert.equal(db.hasObservedFraming(b.resourceDigest,b.executableDigest,'f'.repeat(64)),true);assert.equal(db.hasObservedFraming(b.resourceDigest,'8'.repeat(64),'f'.repeat(64)),false);
  assert.throws(()=>db.begin(binding()));db.close();
 }finally{t.cleanup();}
});
test('invalid binding fails before intent and no subprocess runs',async()=>{
 const t=temporary();try{const db=new ManualAttemptRecord(t.root,'create');let launches=0;
  try{db.begin({...binding(),resourceDigest:'invalid'});launches++;}catch{}
  assert.equal(launches,0);assert.equal(db.snapshot().length,0);db.close();
 }finally{t.cleanup();}
});


test('official result boundary does not require synthetic stop fields or infer billing',()=>{
 const payload=JSON.stringify({type:'result',subtype:'success',is_error:false,result:'public candidate',total_cost_usd:1.25,usage:{input_tokens:4}});
 const parsed=parseOfficialManualResponse(Buffer.from(payload),4096);
 assert.equal(parsed.candidate,'public candidate');assert.equal(parsed.compatibility,'unverified');
 assert.equal(parsed.usage,'unknown');assert.equal(parsed.billing,'unknown');assert.equal(parsed.remote,'unknown');
 for(const text of [
  '{"type":"result","type":"result","subtype":"success","is_error":false,"result":"x"}',
  '{"type":"result","subtype":"error","is_error":false,"result":"x"}',
  '{"type":"result","subtype":"success","is_error":true,"result":"x"}',
  '{"type":"result","subtype":"success","is_error":false,"result":"x","permission_denials":[{}]}',
  '{"type":"result","subtype":"success","is_error":false,"result":"x","error":"bad"}'
 ])assert.throws(()=>parseOfficialManualResponse(Buffer.from(text),4096));
 assert.throws(()=>parseOfficialManualResponse(Buffer.from([0xff]),4096));
});


test('forged real backend and disabled host cannot bypass synthetic core',()=>{
 assert.throws(()=>loadFixedManualHost(),/manual host denied/);
 assert.throws(()=>issueOfficialManualCapability(),/disabled/);
 assert.throws(()=>createOfficialManualBackend(),/disabled/);
 assert.throws(()=>createManualDshComponents({},()=>{}),/disabled/);
 const f=fixture();
 f.options.host={...f.options.host,provider:'official-claude-code',adapterVersion:'official-cli-2.1.334',classification:'public-safe',audience:'approved'};
 f.options.grant={...f.options.grant,provider:'official-claude-code',adapterVersion:'official-cli-2.1.334',ownerDomain:'organization',classification:'public-safe',audience:'approved'};
 f.options.capability={...f.options.capability,provider:'official-claude-code',adapterVersion:'official-cli-2.1.334',mockOnly:false};
 assert.throws(()=>new OfflineController({...f.options,trustedBackend:{start(){throw Error('must never start');}}}),/trusted official capability/);
});

test('missing host authority returns bounded status before any backend dispatch',async()=>{
 let calls=0,tool:any;
 const managed=createManagedDcoToolPlugin({safeFailures:true,startManaged(){calls++;}},(x:any)=>x,()=>undefined);
 managed.apply({tools:{register:(x:any)=>{tool=x;}}});
 const session={},agent={session},exec={agent,signal:new AbortController().signal,token:Symbol('test')};
 assert.deepEqual(await tool.execute({request:'{}'},exec),{ready:false});
 assert.deepEqual(JSON.parse(tool.finalizeContent(exec,{isError:false})[0].text),{status:'unavailable',accepted:false});
 assert.equal(calls,0);managed.dispose();
});

test('distinct authorizations append to one record while conflicts and replay remain fenced',()=>{
 const t=temporary(),a=binding(),b={...binding(),taskDigest:'d'.repeat(64),authorizationDigest:'2'.repeat(64),allocationDigest:'3'.repeat(64)};
 try{let db=new ManualAttemptRecord(t.root,'create');db.begin(a);
  assert.throws(()=>db.begin(b));db.observe(a,null,'observed');
  assert.throws(()=>db.begin({...b,taskDigest:a.taskDigest}));db.close();
  db=new ManualAttemptRecord(t.root,'open');assert.throws(()=>db.begin({...b,authorizationDigest:a.authorizationDigest}));
  assert.throws(()=>db.begin({...b,allocationDigest:a.allocationDigest}));
  assert.throws(()=>db.begin({...b,attemptId:a.attemptId}));
  db.begin(b);db.observe(b,'4'.repeat(64),'observed');db.close();
  db=new ManualAttemptRecord(t.root,'open');const rows=db.snapshot();assert.equal(rows.length,2);
  assert.ok(rows.every(r=>r.usage==='unknown'&&r.remote==='unknown'&&r.effects==='unknown'&&r.billing==='unknown'&&r.reservation==='retained'));assert.equal(rows[0].result_digest,null);
  assert.throws(()=>db.begin({...binding(),authorizationDigest:'5'.repeat(64),allocationDigest:'6'.repeat(64),taskDigest:a.taskDigest}));
  db.close();
 }finally{t.cleanup();}
});

test('observation exposes framing only and never returns candidate bytes',()=>{
 const secret='INERT_PRIVATE_MARKER',bytes=Buffer.from(JSON.stringify({type:'result',subtype:'unknown',is_error:false,result:secret,unexpected:secret}));
 const framing=inspectResponseFraming(bytes);assert.equal(framing.json,'object');assert.equal(framing.typeValue,'result');assert.equal(framing.subtypeValue,'other');assert.equal(framing.errorValue,'false');assert.equal(framing.result,'string');assert.equal(supportsObservedFraming(bytes),false);
 const validBytes=Buffer.from(JSON.stringify({type:'result',subtype:'success',is_error:false,result:secret})),valid=inspectResponseFraming(validBytes);
 assert.equal(supportsObservedFraming(validBytes),true);assert.ok(!JSON.stringify(valid).includes(secret));
 assert.ok(!JSON.stringify(framing).includes(secret));assert.equal(framing.candidate,undefined);
 assert.equal(inspectResponseFraming(Buffer.from('not-json')).json,'invalid_or_unsupported');
 assert.equal(inspectResponseFraming(Buffer.from('{"type":1,"type":2}')).json,'invalid_or_unsupported');
});

test('operator readiness rejects incomplete stale and unbound evidence',()=>{
 const now=Date.now(),sha=(x:string)=>createHash('sha256').update(x).digest('hex'),config={version:1,entries:[{synthetic:true}],externalSources:['windows-registry','server-managed'].map(kind=>({kind,assertion:'operator-attested',evidenceDigest:'e'.repeat(64),observedAt:now-2000}))};
 const a:any={version:1,mode:'observation',resourceDigest:'a'.repeat(64),grantDigest:'b'.repeat(64),inputDigest:'c'.repeat(64),
  allocationDigest:'d'.repeat(64),configurationDigest:sha(JSON.stringify(config)),coverageDigest:'e'.repeat(64),
  implementationDigest:'7'.repeat(64),argvDigest:'1'.repeat(64),sessionDigest:'2'.repeat(64),dshConfigDigest:'3'.repeat(64),executableDigest:'4'.repeat(64),
  grantId:'grant',taskId:'task',coordinatorProvider:'route',coordinatorModel:'model',executable:'synthetic',executableVersion:'1',model:'model',
  dshExecutable:null,dshExecutableDigest:null,dshExecutableVersion:null,dshAsarDigest:null,dshProfileDigest:null,issuedAt:now-1000,expiresAt:now+1000,responseCompatibilityVerified:false,responseEvidenceDigest:null,economicEvidence:{kind:'owner_attested_quota_stop',resourceDigest:'a'.repeat(64),route:'native_team_subscription',assertion:'allowance_exhaustion_stops_without_extra_charge',source:'resource_user',sourceDigest:'9'.repeat(64),confirmedAt:now-7200000,observedAt:null,scope:'ordinary_public_safe_p0',limitations:'Synthetic evidence is not a billing guarantee.',state:'current'}};
 const kinds=['policyAdopted','resourceAuthorized','nativeRoute','configurationReviewed','noTools','retentionApproved',
  'noMaterialConflict','residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized'];
 for(const k of kinds)a[k]=true;
 const scopeDigest=operatorScopeDigest(a);
 const attestations=kinds.map(kind=>({kind,summary:'Synthetic reviewed evidence description.',referenceDigest:'f'.repeat(64),scopeDigest,observedAt:now-2000}));
 const bundle={approval:a,configuration:config,attestations};
 assert.equal(validateOperatorBundle(bundle,now).verifiedExternally,false);
 const previous={local_closure:'observed',resource_digest:a.resourceDigest,authorization_digest:'5'.repeat(64),allocation_digest:'6'.repeat(64),task_digest:'7'.repeat(64),result_digest:null};
 // No committed attempt: the existing allocation has not been consumed by this record.
 assert.equal(validateRecovery(bundle,[],now).priorAllocationsRetained,true);
 assert.equal(validateRecovery(bundle,[previous],now).priorAllocationsRetained,true);
 assert.throws(()=>validateRecovery(bundle,[{...previous,local_closure:'unknown'}],now));
 assert.throws(()=>validateRecovery(bundle,[{...previous,authorization_digest:sha(JSON.stringify(a))}],now));
 assert.throws(()=>validateRecovery(bundle,[{...previous,allocation_digest:a.allocationDigest}],now));
 assert.throws(()=>validateRecovery(bundle,[{...previous,task_digest:a.inputDigest}],now));
 assert.throws(()=>validateOperatorBundle({...bundle,attestations:attestations.slice(1)},now));
 assert.throws(()=>validateOperatorBundle({...bundle,attestations:attestations.map((x,i)=>i?x:{...x,scopeDigest:'0'.repeat(64)})},now));
 assert.throws(()=>validateOperatorBundle(bundle,now+3600001));
 assert.throws(()=>validateOperatorBundle({...bundle,attestations:attestations.map((x,i)=>i?x:{...x,summary:'yes'})},now));
});

test('operator status and disabled commands do not inspect a private path',()=>{
 const env={SystemRoot:process.env.SystemRoot??'C:\\Windows',WINDIR:process.env.WINDIR??'C:\\Windows'};
 const status=spawnSync(process.execPath,['--no-warnings','src/consult/operator.ts','status'],{shell:false,encoding:'utf8',env,timeout:5000});
 assert.equal(status.status,0);assert.deepEqual(JSON.parse(status.stdout),{realManualEnabled:false,realObservationEnabled:true,historicalBootstrap:'not_inspected',realResourceChecked:false});
 for(const command of ['prepare','prepare-profile','seed-session','inspect-profile','observe','manual','archive','recover','check']){const r=spawnSync(process.execPath,['--no-warnings','src/consult/operator.ts',command,'not-an-evidence-file'],{shell:false,encoding:'utf8',env,timeout:5000});assert.notEqual(r.status,0);assert.equal(r.stdout,'');}
});

test('two distinct inert subprocesses retain one shared record across restart',async()=>{
 const t=temporary(),a=binding(),b={...binding(),taskDigest:'d'.repeat(64),authorizationDigest:'2'.repeat(64),allocationDigest:'3'.repeat(64)};
 try{
  let db=new ManualAttemptRecord(t.root,'create');db.begin(a);
  let r=await runInertManualProcess('first inert observation');assert.equal(r.evidence.localClosure,'observed');
  let bytes=r.inspect();db.observe(a,createHash('sha256').update(bytes.stdout).digest('hex'),r.evidence.localClosure,'object');bytes.stdout.fill(0);bytes.stderr.fill(0);db.close();
  db=new ManualAttemptRecord(t.root,'open');db.begin(b);
  r=await runInertManualProcess('second inert task');assert.equal(r.evidence.localClosure,'observed');
  bytes=r.inspect();db.observe(b,createHash('sha256').update(bytes.stdout).digest('hex'),r.evidence.localClosure,'object');bytes.stdout.fill(0);bytes.stderr.fill(0);db.close();
  db=new ManualAttemptRecord(t.root,'open');assert.equal(db.snapshot().length,2);assert.ok(db.snapshot().every(row=>row.reservation==='retained'&&row.usage==='unknown'));
  assert.throws(()=>db.begin({...b,attemptId:randomUUID()}));db.close();
 }finally{t.cleanup();}
});

test('manual publication slot outlives the process and bounded cleanup deadline',async t=>{
 assert.ok(MANUAL_PUBLICATION_TTL_MS>=MANUAL_PROCESS_DEADLINE_MS+MANUAL_PROCESS_CLEANUP_MS);
 t.mock.timers.enable({apis:['setTimeout']});
 const session={id:'synthetic-session',snapshotEvents:()=>[]},agent={session},f=fixture(),h=f.options.host,g=f.options.grant;
 const expectedBinding={taskId:h.taskId,resourceId:h.resourceId,provider:h.provider,adapterVersion:h.adapterVersion,
  purpose:h.purpose,audience:h.audience,classification:h.classification,grantId:g.id,baseline:h.baseline,inputHashes:g.inputHashes,generation:0};
 class FakeAuthority extends SyntheticReleaseAuthority{admit(){return true;}cancelToken(){}}
 const authority=new FakeAuthority({agent,session,task:h.taskId,route:{provider:'dco-scripted',model:'synthetic'},cwd:'root',config:'fixed',
  readCwd:()=> 'root',readConfig:()=> 'fixed',now:()=>1,releaseExpires:100,executionExpires:100,classification:'synthetic',
  expectedBinding,allowedTargets:['session-history','result-observer','coordinator']});
 let tool:any;
 const plugin=createManagedDcoToolPlugin({startManaged:()=>new Promise(()=>{})},(x:any)=>x,()=>authority,MANUAL_PUBLICATION_TTL_MS);
 plugin.apply({tools:{register:(x:any)=>{tool=x;}}});
 void tool.execute({request:'{}'},{agent,signal:new AbortController().signal,token:Symbol('deadline')});
 assert.equal(plugin.pending(),true);t.mock.timers.tick(30001);assert.equal(plugin.pending(),true);
 t.mock.timers.tick(MANUAL_PUBLICATION_TTL_MS-30001);assert.equal(plugin.pending(),false);plugin.dispose();authority.dispose();
});

test('manual readiness binds the prepared grant, session and exact task input',()=>{
 const now=Date.now(),sha=(x:string)=>createHash('sha256').update(x).digest('hex'),f=fixture(),{grant,capability,budget,host,inputs}=f.options,o={grant,capability,budget,host,inputs};
 Object.assign(o.host,{provider:'official-claude-code',resourceId:'a'.repeat(64),adapterVersion:'official-cli-2.1.334',classification:'public-safe',audience:'approved'});
 Object.assign(o.grant,{provider:o.host.provider,resourceId:o.host.resourceId,adapterVersion:o.host.adapterVersion,classification:o.host.classification,audience:o.host.audience,ownerDomain:'personal'});
 Object.assign(o.capability,{provider:o.host.provider,adapterVersion:o.host.adapterVersion,mockOnly:false});
 const config={version:1,entries:[{synthetic:true}],externalSources:['windows-registry','server-managed'].map(kind=>({kind,assertion:'operator-attested',evidenceDigest:'e'.repeat(64),observedAt:now-2000}))};
 const expectedDshContext={selection:{provider:'dco-scripted',model:'synthetic'},tools:[{name:'dco_delegate'}],
  providers:[{id:'dco-scripted',name:'dco-scripted'}],forbidden:Array.from({length:7},(_,i)=>['forbidden-'+i,false]),
  retention:Array.from({length:5},(_,i)=>['retention-'+i,false])};
 const id='session-manual-test',a:any={version:1,mode:'manual',resourceDigest:o.host.resourceId,grantDigest:digest(o.grant),grantId:o.grant.id,taskId:o.host.taskId,
  inputDigest:manualInputDigest(o,f.request),allocationDigest:'d'.repeat(64),configurationDigest:sha(JSON.stringify(config)),coverageDigest:'e'.repeat(64),
  implementationDigest:'7'.repeat(64),argvDigest:'1'.repeat(64),sessionDigest:sha(id),dshConfigDigest:sha(JSON.stringify(expectedDshContext)),executableDigest:'4'.repeat(64),
  coordinatorProvider:'dco-scripted',coordinatorModel:'synthetic',executable:'synthetic',executableVersion:'2.1.334',model:'synthetic',
  dshExecutable:'synthetic-dsh',dshExecutableDigest:'5'.repeat(64),dshExecutableVersion:'0.2.2-rc.5',dshAsarDigest:'8'.repeat(64),dshProfileDigest:'6'.repeat(64),
  responseEvidenceDigest:'8'.repeat(64),issuedAt:now-1000,expiresAt:now+1000,
  economicEvidence:{kind:'owner_attested_quota_stop',resourceDigest:o.host.resourceId,route:'native_team_subscription',assertion:'allowance_exhaustion_stops_without_extra_charge',source:'resource_user',sourceDigest:'9'.repeat(64),confirmedAt:now-7200000,observedAt:null,scope:'ordinary_public_safe_p0',limitations:'Synthetic evidence is not a billing guarantee.',state:'current'}};
 const kinds=['policyAdopted','resourceAuthorized','nativeRoute','configurationReviewed','noTools','retentionApproved',
  'noMaterialConflict','residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized','responseCompatibilityVerified'];
 for(const k of kinds)a[k]=true;
 const scopeDigest=operatorScopeDigest(a),attestations=kinds.map(kind=>({kind,summary:'Synthetic reviewed evidence description.',referenceDigest:'f'.repeat(64),scopeDigest,observedAt:now-2000}));
 const bundle={approval:a,configuration:config,attestations,controllerOptions:o,plannedRequest:f.request,dshSessionId:id,expectedDshContext};
 assert.equal(validateOperatorBundle(bundle,now).verifiedExternally,false);
 assert.throws(()=>validateOperatorBundle({...bundle,dshSessionId:'session-else'},now));
 assert.throws(()=>validateOperatorBundle({...bundle,unexpected:'private data'},now));
 assert.throws(()=>validateOperatorBundle({...bundle,plannedRequest:{...f.request,objective:'different'}},now));
 assert.throws(()=>validateOperatorBundle({...bundle,controllerOptions:{...o,inputs:{note:'changed'}}},now));
});

test('native DSH context rejects unapproved tools, routes and remote handling',()=>{
 let tools=[{name:'dco_delegate'},{name:'working_directory'}],remote=false,model='expected';
 const ctx={get:(name:string)=>name==='remoteAccess'&&remote,subagents:{getProvider:()=>undefined},
  tools:{schemas:()=>tools},llm:{listProviders:()=>[{id:'route',name:'route'}]}};
 const agent={model:{current:()=>({provider:'route',model})}};
 const first=nativeContextDigestInput(ctx,agent);model='different';assert.notEqual(nativeContextDigestInput(ctx,agent),first);
 tools=[...tools,{name:'web_fetch'}];assert.throws(()=>nativeContextDigestInput(ctx,agent),/envelope denied/);
 tools=tools.slice(0,2);remote=true;assert.throws(()=>nativeContextDigestInput(ctx,agent),/handling envelope denied/);
});

test('invalid observation cannot qualify as later response framing evidence',()=>{
 const t=temporary(),b=binding();try{const db=new ManualAttemptRecord(t.root,'create');db.begin(b);
  db.observe(b,'f'.repeat(64),'observed','invalid');
  assert.equal(db.hasObservedFraming(b.resourceDigest,b.executableDigest,'f'.repeat(64)),false);
  assert.equal(db.snapshot()[0].reservation,'retained');db.close();
 }finally{t.cleanup();}
});

test('unsupported prior record is rejected without migration or byte changes',()=>{
 const t=temporary(),path=join(t.root,'manual-execution.sqlite');
 try{const prior=new DatabaseSync(path);prior.exec('CREATE TABLE metadata (version INTEGER NOT NULL); INSERT INTO metadata VALUES (1)');prior.close();
  const before=createHash('sha256').update(readFileSync(path)).digest('hex');assert.throws(()=>new ManualAttemptRecord(t.root,'open'),/unavailable/);
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),before);
 }finally{t.cleanup();}
});

test('program package hashing uses bounded buffers and detects content changes',()=>{
 const t=temporary(),file=join(t.root,'synthetic.bin');try{
  writeFileSync(file,Buffer.alloc(1100000,42));const before=digestStableFile(file);
  assert.equal(before,createHash('sha256').update(readFileSync(file)).digest('hex'));
  writeFileSync(file,Buffer.alloc(1100000,43));assert.notEqual(digestStableFile(file),before);
 }finally{t.cleanup();}
});

test('manual profile pins the lean Manual Skill and excludes unapproved forwarding tools',()=>{
 const p=manualProfileArtifacts({provider:'dco-scripted',model:'synthetic'}),patch=JSON.parse(p.patch);
 assert.ok(p.patch.includes('dco-manual'));for(const id of ['tool-web','tool-pwsh','tool-workflow','llm-retry','plan-mode'])
  assert.ok(patch.some((row:any)=>row.id===id&&row.disabled===true));
 assert.ok(patch.some((row:any)=>row.id==='skill-filesystem'&&row.config.includeDefaultRoots===false));
 assert.equal(manualProfileArtifacts({provider:'dco-scripted',model:'synthetic'}).digest,p.digest);
});

test('isolated Windows DSH profile is private and never overwritten',()=>{
 if(process.platform!=='win32')return;
 const t=temporary(),ps='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
 const script=String.raw`$ErrorActionPreference='Stop'
 $p=[Console]::In.ReadToEnd();$u=[Security.Principal.WindowsIdentity]::GetCurrent().User
 $a=[Security.AccessControl.DirectorySecurity]::new();$a.SetOwner($u);$a.SetAccessRuleProtection($true,$false)
 $r=[Security.AccessControl.FileSystemAccessRule]::new($u,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
 $a.AddAccessRule($r);Set-Acl -LiteralPath $p -AclObject $a`;
 try{const result=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',script],{input:t.root,encoding:'utf8',shell:false,windowsHide:true,timeout:10000,
   env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'}});assert.equal(result.status,0);
  const artifacts=manualProfileArtifacts({provider:'dco-scripted',model:'synthetic'});
  prepareProfileStorage(t.root,artifacts);assert.throws(()=>prepareProfileStorage(t.root,artifacts),/retained/);
  assert.equal(readFileSync(join(t.root,'dsh-home','profiles','dco-manual','cordis.patch.yml'),'utf8'),artifacts.patch);
 }finally{t.cleanup();}
});

test('inert isolated capture exposes only framing and cannot use the DSH provider route',async()=>{
 const captured=await runInertManualProcess('inert private content');const bytes=captured.inspect();
 try{const frame=inspectResponseFraming(bytes.stdout);assert.ok(supportsObservedFraming(bytes.stdout));
  assert.ok(!JSON.stringify(frame).includes('inert private content'));assert.equal((frame as any).candidate,undefined);
  const provider=createDcoProvider(()=>{throw Error('must not instantiate');}).provider;
  await assert.rejects(provider.start({}),/direct provider dispatch denied/);
 }finally{bytes.stdout.fill(0);bytes.stderr.fill(0);captured.discard();}
});

test('private profile inspection accepts exactly one canonical bounded output',()=>{
 const raw=JSON.stringify({selection:{provider:'synthetic',model:'test'},tools:[]}),marker='DCO_PROFILE_CONTEXT '+Buffer.from(raw).toString('base64');
 const got=parseProfileInspection('startup\n'+marker+'\n');assert.equal(got.digest,createHash('sha256').update(raw).digest('hex'));
 assert.deepEqual(got.context,JSON.parse(raw));assert.throws(()=>parseProfileInspection(marker+'\n'+marker));
 assert.throws(()=>parseProfileInspection('DCO_PROFILE_CONTEXT invalid*'));assert.throws(()=>parseProfileInspection('x'.repeat(65537)));
});
