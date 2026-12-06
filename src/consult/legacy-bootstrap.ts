import {createHash} from 'node:crypto';
import {mkdtempSync,realpathSync,lstatSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {loadHostBootstrapRecord} from './bootstrap-host.ts';

// Pure validation and transition planning. These functions never issue a
// capability, open a ledger, migrate a real database, or start a process.
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hex=(v:any)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=(v:any)=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const keys=(v:any,k:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...k].sort().join(',');
const copy=<T>(v:T):T=>structuredClone(v);

// A reference describes an existing record; resource-level evidence need not
// invent an Attempt association. Verification is a trusted host decision,
// not something that a digest or a model can establish by itself.
export function validateHistoricalReferences(refs:any,resource:string,priorAttempt:string){
  if(!Array.isArray(refs)||refs.length!==2||new Set(refs.map(x=>x?.kind)).size!==2)throw Error('historical references denied');
  for(const kind of ['incident','human-observation']){
    const r=refs.find(x=>x?.kind===kind);
    if(!keys(r,['kind','fileDigest','resourceDigest','provenance','scope','attemptAssociation','attemptId','corroborationDigest','limitations'])||
      !hex(r.fileDigest)||!hex(r.corroborationDigest)||r.resourceDigest!==resource||
      !['reviewed-corroboration','first-hand-attestation'].includes(r.provenance)||r.scope!=='verified-resource' ||
      !['unknown','external-not-ledger-attempt','same-attempt'].includes(r.attemptAssociation)||
      (r.attemptAssociation==='same-attempt'?r.attemptId!==priorAttempt:r.attemptId!==null)||
      typeof r.limitations!=='string'||!r.limitations.trim()||r.limitations.length>1024)throw Error('historical references denied');
  }
  if(refs[0].fileDigest===refs[1].fileDigest)throw Error('historical references denied');
}

export function validateLegacyBootstrapSource(s:any,rootDigest:string,resource:string){
  if(!hex(rootDigest)||!hex(resource)||!keys(s,['version','rootBinding','capacity','attempts','events','suspensions','releases','acceptances'])||
    s.version!==1||s.capacity!==1||s.rootBinding!==hash({root:rootDigest,resource})||!Array.isArray(s.attempts)||s.attempts.length!==1||
    !Array.isArray(s.events)||s.events.length!==3||!Array.isArray(s.suspensions)||s.suspensions.length||!Array.isArray(s.releases)||s.releases.length||
    !Array.isArray(s.acceptances)||s.acceptances.length)throw Error('legacy source denied');
  const a=s.attempts[0],b=a?.binding,o=a?.processObservation;
  const bindingKeys=['taskId','inputDigest','artifactDigest','resource','authorityGeneration','executableDigest','model','argvDigest','configurationDigest','limitsDigest','disclosureDigest','recipient','baseline','worktree','reviewOf'];
  if(!keys(a,['id','binding','bindingDigest','allocation','phase','launchConsumed','localClosure','remote','effects','usage','billing','outcome','resultDigest','processObservation'])||
    !uuid(a.id)||!keys(b,bindingKeys)||!['taskId','resource','model','recipient','baseline','worktree'].every(k=>typeof b[k]==='string'&&b[k].length>0&&b[k].length<=256)||
    !['inputDigest','executableDigest','argvDigest','configurationDigest','limitsDigest','disclosureDigest'].every(k=>hex(b[k]))||
    !(b.artifactDigest===null||hex(b.artifactDigest))||!(b.reviewOf===null||typeof b.reviewOf==='string'&&b.reviewOf.length>0&&b.reviewOf.length<=256)||
    !Number.isSafeInteger(b.authorityGeneration)||b.authorityGeneration<0||a.bindingDigest!==hash(b)||b.resource!==resource||b.worktree!==rootDigest||
    a.allocation!==1||a.phase!=='closed'||a.launchConsumed!==true||a.localClosure!=='observed'||a.outcome!=='unknown'||a.resultDigest!==null||
    !['remote','effects','usage','billing'].every(k=>a[k]==='unknown')||
    !s.events.every((e:any,i:number)=>keys(e,['attempt','type'])&&e.attempt===a.id&&e.type===['intent','launch_authorized','observation'][i])||
    !(keys(o,['spawnObserved','exitObserved','closeObserved','exitCode','signal','reason'])||keys(o,['spawnObserved','exitObserved','closeObserved','exitCode','signal','reason','cancellation']))||
    o.spawnObserved!==true||o.exitObserved!==true||o.closeObserved!==true||
    o.exitCode!==null||o.signal!=='SIGTERM'||o.reason!=='cancelled')throw Error('legacy attempt denied');
  if(o.cancellation!==undefined){const c=o.cancellation;
    if(!keys(c,['source','elapsedMs','item','event','origin'])||!['approval_expired','host_signal','configuration_invalidated','watcher_error','ambiguous_fs_event','stdin_failure','unknown'].includes(c.source)||
      !Number.isSafeInteger(c.elapsedMs)||c.elapsedMs<0||c.elapsedMs>600000||!['approval','configuration','entry','unknown'].includes(c.item)||
      !['change','rename','missing','other','unknown'].includes(c.event)||!['host','process'].includes(c.origin))throw Error('legacy cancellation denied');
  }
  return hash(s);
}

export function validateBootstrapDecision(d:any,source:any,binding:any,manifest:any,refs:any,now=Date.now()){
  if(!keys(d,['purpose','rootDigest','resourceDigest','sourceDigest','priorAttempt','newAttempt','executionApprovalId','bindingDigest','manifestDigest','referencesDigest','previousCapacity','newCapacity','newAllocation','decisions','observedAt','expiresAt'])||
    d.purpose!=='private-response-schema-bootstrap'||!hex(d.manifestDigest)||!uuid(d.newAttempt)||!uuid(d.executionApprovalId)||d.newAttempt===d.priorAttempt||
    d.previousCapacity!==1||d.newCapacity!==2||d.newAllocation!==1||d.priorAttempt!==source?.attempts?.[0]?.id||
    validateLegacyBootstrapSource(source,d.rootDigest,d.resourceDigest)!==d.sourceDigest||d.bindingDigest!==hash(binding)||d.referencesDigest!==hash(refs)||
    !Number.isSafeInteger(d.observedAt)||!Number.isSafeInteger(d.expiresAt)||d.observedAt>now||now>=d.expiresAt||d.expiresAt-d.observedAt>3600000)throw Error('bootstrap decision denied');
  validateHistoricalReferences(refs,d.resourceDigest,d.priorAttempt);
  if(!keys(d.decisions,['owner','resource','migration','allocation','execution','economic','authentication','configuration','safety','localStop','overlap','responsibility','manifestReview','distinctWork'])||
    Object.values(d.decisions).some((e:any)=>!keys(e,['status','source','provenance','evidenceDigest','resourceDigest','manifestDigest','observedAt','expiresAt'])||
      e.status!=='verified'||typeof e.source!=='string'||!e.source.trim()||typeof e.provenance!=='string'||!e.provenance.trim()||!hex(e.evidenceDigest)||
      e.resourceDigest!==d.resourceDigest||e.manifestDigest!==d.manifestDigest||!Number.isSafeInteger(e.observedAt)||!Number.isSafeInteger(e.expiresAt)||
      e.observedAt>now||e.observedAt>d.observedAt||now>=e.expiresAt||e.expiresAt-e.observedAt>3600000||e.expiresAt<d.expiresAt))throw Error('bootstrap authority denied');
  const bindingKeys=['taskId','inputDigest','artifactDigest','resource','authorityGeneration','executableDigest','model','argvDigest','configurationDigest','limitsDigest','disclosureDigest','recipient','baseline','worktree','reviewOf'];
  if(!keys(binding,bindingKeys)||!['inputDigest','executableDigest','argvDigest','configurationDigest','limitsDigest','disclosureDigest'].every(k=>hex(binding[k]))||
    !['taskId','resource','model','recipient','baseline','worktree'].every(k=>typeof binding[k]==='string'&&binding[k].length>0&&binding[k].length<=256)||
    !Number.isSafeInteger(binding.authorityGeneration)||binding.authorityGeneration<=source.attempts[0].binding.authorityGeneration||binding.resource!==d.resourceDigest||binding.worktree!==d.rootDigest||binding.taskId!=='bootstrap-'+d.newAttempt||
    binding.inputDigest===source.attempts[0].binding.inputDigest||binding.artifactDigest!==null||binding.reviewOf!==null||binding.recipient!=='private-host')throw Error('bootstrap binding denied');
  if(!keys(manifest,['purpose','classification','scope','route','observer','attempt','resource','root','executableDigest','executablePathDigest','executableVersion','model','argvDigest','inputDigest','configurationDigest','limitsDigest','cwdDigest','tempDigest','environmentDigest','baseline'])||
    manifest.purpose!=='private-response-schema-bootstrap'||manifest.classification!=='public-non-sensitive'||manifest.scope!=='pure-text-no-tools'||
    manifest.route!=='official-native-subscription'||manifest.observer!=='private-host'||manifest.attempt!==d.newAttempt||
    typeof manifest.executableVersion!=='string'||!manifest.executableVersion.trim()||manifest.executableVersion.length>100||
    !['executablePathDigest','cwdDigest','tempDigest','environmentDigest'].every(k=>hex(manifest[k]))||
    manifest.resource!==d.resourceDigest||manifest.root!==d.rootDigest||hash(manifest)!==d.manifestDigest||
    !['executableDigest','model','argvDigest','inputDigest','configurationDigest','limitsDigest','baseline'].every(k=>manifest[k]===binding[k]))throw Error('bootstrap manifest denied');
}

// This produces an immutable transition proposal, not a durable reservation.
// A future reviewed capability must revalidate and commit it atomically under
// the existing ConsultLedger exclusive writer; there is no such capability now.
export function planLegacyBootstrap(source:any,binding:any,manifest:any,refs:any,decision:any,now=Date.now()){
  validateBootstrapDecision(decision,source,binding,manifest,refs,now);
  const original=copy(source),attempt={id:decision.newAttempt,binding:copy(binding),bindingDigest:hash(binding),allocation:1,phase:'intent',launchConsumed:false,
    localClosure:'unknown',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown',outcome:'unknown',resultDigest:null,processObservation:null};
  return Object.freeze({format:'bootstrap-proposal-only',rootBinding:original.rootBinding,capacity:2,source:original,sourceDigest:hash(original),references:copy(refs),
    decisionDigest:hash(decision),manifestDigest:decision.manifestDigest,attempts:[...copy(original.attempts),attempt],
    events:[...copy(original.events),{type:'bootstrap_migration',sourceDigest:hash(original),decisionDigest:hash(decision)}, {attempt:attempt.id,type:'intent'}]});
}

// A distinct fixture-only capability can be issued only for a directory this
// function itself created and for fictional, fixed resource identity. It is
// never an official capability or an issuer for actual roots/resources.
const fixturePlans=new WeakMap<object,any>();
const fixtureHosts=new WeakMap<object,any>();
export function legacyBootstrapFixtureRoot(host:object){const h=fixtureHosts.get(host);if(!h||realpathSync(h.root)!==h.root)throw Error('fixture host denied');return h.root;}
// The only issuer below first calls the hard-disabled fixed-host loader;
// legacy and fixture capabilities cannot match this separate map.
const realPlans=new WeakMap<object,any>();
// Only fixed host-owned records may produce this real plan. The loader's hard
// interlock is checked before any private access; there is no request argument.
export function issueHostBootstrapLedger(){
  const initial=loadHostBootstrapRecord(),stable=JSON.stringify(initial),p=initial.record;
  const revalidate=()=>{if(JSON.stringify(loadHostBootstrapRecord())!==stable||Date.now()>=p.decision.expiresAt)throw Error('bootstrap host changed');};
  const policy=Object.freeze({root:initial.root,rootBinding:hash({root:p.decision.rootDigest,resource:p.decision.resourceDigest}),capacity:2,
    sourceDigest:p.decision.sourceDigest,binding:copy(p.binding),manifest:copy(p.manifest),references:copy(p.refs),decision:copy(p.decision),
    authorize(binding:any,action:string,detail:any){try{revalidate();return ['migration','launch','observe'].includes(action)&&hash(binding)===hash(p.binding)&&
      detail?.attemptId===p.decision.newAttempt;}catch{return false;}}});
  const capability=Object.freeze({});realPlans.set(capability,policy);
  return Object.freeze({capability,initial,revalidate});
}
export function realBootstrapLedgerPolicy(capability:object,root:string){
  const p=realPlans.get(capability);
  if(!p||resolve(root)!==p.root)throw Error('real bootstrap capability unavailable');
  return p;
}
export function createLegacyBootstrapFixture(){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'dco-b1-fixture-')));
  const rootDigest=hash(root),resourceDigest=hash('fictional-bootstrap-resource');
  const host=Object.freeze({root,rootDigest,resourceDigest,rootBinding:hash({root:rootDigest,resource:resourceDigest}),
    issue(source:any,binding:any,manifest:any,refs:any,decision:any){
      const plan=structuredClone({source,binding,manifest,refs,decision});
      if(plan.decision.rootDigest!==rootDigest||plan.decision.resourceDigest!==resourceDigest)throw Error('fixture identity denied');
      validateBootstrapDecision(plan.decision,plan.source,plan.binding,plan.manifest,plan.refs);
      const cap=Object.freeze({});fixturePlans.set(cap,{root,...plan});return cap;
    }});
  fixtureHosts.set(host,{root,rootDigest,resourceDigest});return host;
}

// Fixed filenames and opaque fixture-host identity; no caller-supplied path,
// route or executable becomes an actual authority. This loader cannot open
// the actual private root and does not issue a real capability.
export function loadLegacyBootstrapFixture(host:object){
  const h=fixtureHosts.get(host);if(!h||realpathSync(h.root)!==h.root)throw Error('fixture host denied');
  const read=(name:string)=>{const path=join(h.root,name),before=lstatSync(path);
    if(before.isSymbolicLink()||!before.isFile()||before.size<1||before.size>65536||realpathSync(path).toLowerCase()!==path.toLowerCase())throw Error('fixture record denied');
    const bytes=readFileSync(path),after=lstatSync(path);
    if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs||bytes.length!==before.size)throw Error('fixture record changed');return bytes;};
  const bytes=read('bootstrap-fixture.json'),text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),record=JSON.parse(text);
  if(JSON.stringify(record)!==text||!keys(record,['source','binding','manifest','refs','decision','input'])||typeof record.input!=='string'||
    createHash('sha256').update(record.input,'utf8').digest('hex')!==record.binding?.inputDigest||
    record.decision?.rootDigest!==h.rootDigest||record.decision?.resourceDigest!==h.resourceDigest)throw Error('fixture record denied');
  for(const [kind,name] of [['incident','fixture-incident.md'],['human-observation','fixture-observation.md']]){
    const ref=record.refs?.find((x:any)=>x.kind===kind);
    if(!ref||createHash('sha256').update(read(name)).digest('hex')!==ref.fileDigest)throw Error('fixture reference denied');
  }
  validateBootstrapDecision(record.decision,record.source,record.binding,record.manifest,record.refs);
  const cap=(host as any).issue(record.source,record.binding,record.manifest,record.refs,record.decision);
  return Object.freeze({root:h.root,rootBinding:hash({root:h.rootDigest,resource:h.resourceDigest}),cap,record:copy(record)});
}
export function legacyBootstrapFixturePolicy(capability:object,root:string){
  const p=fixturePlans.get(capability);
  if(!p||resolve(root)!==p.root||realpathSync(root)!==p.root)throw Error('bootstrap capability denied');
  const check=()=>validateBootstrapDecision(p.decision,p.source,p.binding,p.manifest,p.refs);
  return Object.freeze({rootBinding:hash({root:p.decision.rootDigest,resource:p.decision.resourceDigest}),capacity:2,
    sourceDigest:p.decision.sourceDigest,binding:copy(p.binding),manifest:copy(p.manifest),references:copy(p.refs),decision:copy(p.decision),
    authorize(binding:any,action:string,detail:any){try{check();return ['migration','launch','observe'].includes(action)&&hash(binding)===hash(p.binding)&&
      detail?.attemptId===p.decision.newAttempt;}catch{return false;}}});
}
