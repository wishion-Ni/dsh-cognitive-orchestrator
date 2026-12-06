import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,realpathSync,readdirSync} from 'node:fs';
import {join,parse,basename} from 'node:path';
import {resolveWindowsHostFolders,verifyWindowsPrivateRoot,verifyWindowsBootstrapRoot} from './windows-private-root.ts';
import {verifyConfigurationEvidence} from './config-evidence.ts';
import {verifyOfficialExecutable} from './official-identity.ts';
import {BOOTSTRAP_CANDIDATE,BOOTSTRAP_INPUT,BOOTSTRAP_INPUT_SHA256} from './bootstrap-manifest.ts';
import {validateBootstrapDecision} from './legacy-bootstrap.ts';

// A code-level interlock, not a user option or environment variable. A later
// independently reviewed change and actual approvals are required to enable.
export const REAL_BOOTSTRAP_ENABLED=false;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const strict=(v:any,k:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...k].sort().join(',');
const assertions:Record<string,string>={owner:'operator-approved',resource:'operator-attested-authorized',migration:'operator-approved-migration',
  allocation:'operator-approved-cumulative-allocation',execution:'operator-approved-single-execution',economic:'operator-attested-official-credits-disabled-no-paid-fallback',
  authentication:'operator-attested-native-subscription',configuration:'operator-attested-effective-configuration',safety:'operator-attested-no-tool-safety',
  localStop:'operator-attested-historical-local-stop',overlap:'operator-attested-overlap-authority',responsibility:'operator-attested-monetary-responsibility',
  manifestReview:'operator-attested-independent-manifest-review',distinctWork:'operator-attested-distinct-work'};
const provenances:Record<string,string>={owner:'operator-approved',resource:'operator-attested-authority',migration:'operator-approved',allocation:'operator-approved',
  execution:'operator-approved',economic:'operator-attested-official',authentication:'operator-attested-technical',configuration:'operator-attested-technical',
  safety:'operator-attested-technical',localStop:'operator-attested-technical',overlap:'operator-attested-authority',responsibility:'operator-attested-authority',
  manifestReview:'operator-attested-independent-review',distinctWork:'operator-attested-independent-review'};
const nonplaceholder=(x:any)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)&&!/^([a-f0-9])\1{63}$/.test(x);

// Decision expiry also bounds the actual nested configuration observations;
// a watcher cannot detect an observation becoming stale merely with time.
export function validateBootstrapConfigurationDeadline(configuration:any,decision:any,coverageDigest:string){
  const sources=configuration?.externalSources;
  if(!Array.isArray(sources)||sources.length!==2||new Set(sources.map((x:any)=>x?.kind)).size!==2||
    !Number.isSafeInteger(decision?.observedAt)||!Number.isSafeInteger(decision?.expiresAt))throw Error('bootstrap configuration deadline denied');
  for(const kind of ['windows-registry','server-managed']){
    const s=sources.find((x:any)=>x?.kind===kind),deadline=s?.observedAt+3600000;
    if(!strict(s,['kind','assertion','evidenceDigest','observedAt'])||s.assertion!=='operator-attested'||s.evidenceDigest!==coverageDigest||
      !Number.isSafeInteger(s.observedAt)||!Number.isSafeInteger(deadline)||s.observedAt>decision.observedAt||decision.expiresAt>deadline)
      throw Error('bootstrap configuration deadline denied');
  }
}

// Pure structural checks, shared with fixtures; evidence is an operator
// attestation, not cryptographic authentication of an outside organization.
export function validateHostBootstrapEvidence(record:any,configuration:any,association:any,root:string,context:{cwd:string;temp:string;env:Record<string,string>},now=Date.now()){
  if(!strict(record,['source','binding','manifest','refs','decision','evidence','executablePath','configurationDigest','configurationCoverageDigest','referenceFiles'])||
    !strict(record.referenceFiles,['incident','human-observation'])||!strict(record.evidence,Object.keys(assertions))||
    typeof record.executablePath!=='string'||record.decision?.rootDigest!==hash(root)||record.configurationDigest!==hash(configuration)||
    record.binding?.configurationDigest!==record.configurationDigest||!nonplaceholder(record.configurationCoverageDigest)||
    ![record.decision?.rootDigest,record.decision?.resourceDigest,record.decision?.sourceDigest,record.decision?.manifestDigest,record.decision?.referencesDigest].every(nonplaceholder)||
    !Array.isArray(record.refs)||record.refs.some((r:any)=>!nonplaceholder(r.fileDigest)||!nonplaceholder(r.corroborationDigest)))throw Error('bootstrap host record denied');
  validateBootstrapDecision(record.decision,record.source,record.binding,record.manifest,record.refs,now);
  validateBootstrapConfigurationDeadline(configuration,record.decision,record.configurationCoverageDigest);
  if(!strict(association,['version','incident','human-observation'])||association.version!==1)throw Error('bootstrap association denied');
  for(const kind of ['incident','human-observation']){
    const a=association[kind],r=record.refs.find((x:any)=>x.kind===kind);
    if(!strict(a,['kind','fileDigest','resourceDigest','provenance','scope','attemptAssociation','attemptId','limitations','basis','corroboration'])||
      !r||hash(a)!==r.corroborationDigest||!['kind','fileDigest','resourceDigest','provenance','scope','attemptAssociation','attemptId','limitations'].every(k=>a[k]===r[k])||
      typeof a.basis!=='string'||a.basis.trim().length<8||a.basis.length>4096||/^(placeholder|unknown|unresolved)$/i.test(a.basis.trim())||
      typeof a.corroboration!=='string'||a.corroboration.trim().length<8||a.corroboration.length>1024||/^(placeholder|unknown|unresolved)$/i.test(a.corroboration.trim()))throw Error('bootstrap association denied');
  }
  const m=record.manifest,c=BOOTSTRAP_CANDIDATE;
  if(m.inputDigest!==BOOTSTRAP_INPUT_SHA256||m.baseline!==c.sourceCommit||m.model!==c.model||m.executableDigest!==c.executableDigest||
    m.executableVersion!==c.executableVersion||m.executablePathDigest!==hash(record.executablePath)||m.argvDigest!==hash(c.argv)||m.limitsDigest!==hash(c.limits)||!context||
    m.cwdDigest!==hash(context.cwd)||m.tempDigest!==hash(context.temp)||m.environmentDigest!==hash(context.env)||
    context.env.TEMP!==context.temp||context.env.TMP!==context.temp)throw Error('bootstrap candidate denied');
  for(const [kind,assertion] of Object.entries(assertions)){
    const e=record.evidence[kind],d=record.decision.decisions[kind];
    const extra:Record<string,string[]>={resource:['scope'],economic:['control','paidFallback'],responsibility:['responsibleRole','riskScope'],manifestReview:['reviewReference'],distinctWork:['basis'],
      safety:['processing','hostStorage','clientRetention','clientRetentionDetails','observer','observerBindingDigest','disclosureScope','residualRiskDetails','riskAuthorityReference']};
    const scoped=['owner','migration','allocation','execution'].includes(kind);
    const bindingKeys=['sourceDigest','referencesDigest','previousCapacity','newCapacity','newAllocation','attemptId','authorityGeneration','approvalId','observer','observerBindingDigest'];
    const evidenceKeys=['kind','assertion','source','provenance','resourceDigest','manifestDigest','observedAt','expiresAt',...(scoped?bindingKeys:[]),...(extra[kind]??[])];
    if(!strict(e,evidenceKeys)||e.kind!==kind||e.assertion!==assertion||
      hash(e)!==d.evidenceDigest||e.source!==d.source||e.provenance!==d.provenance||e.resourceDigest!==d.resourceDigest||e.manifestDigest!==d.manifestDigest||
      e.observedAt!==d.observedAt||e.expiresAt!==d.expiresAt||e.provenance!==provenances[kind]||!nonplaceholder(d.evidenceDigest)||
      typeof e.source!=='string'||e.source.trim().length<5||e.source.length>256||/fixture|synthetic|placeholder/i.test(e.source))throw Error('bootstrap host evidence denied');
    if(scoped&&(e.sourceDigest!==record.decision.sourceDigest||e.referencesDigest!==record.decision.referencesDigest||
      e.previousCapacity!==record.decision.previousCapacity||e.newCapacity!==record.decision.newCapacity||e.newAllocation!==record.decision.newAllocation||
      e.attemptId!==record.decision.newAttempt||e.authorityGeneration!==record.binding.authorityGeneration||e.approvalId!==record.decision.executionApprovalId||
      e.observer!==record.manifest.observer||!nonplaceholder(e.observerBindingDigest)||e.observerBindingDigest!==record.evidence.safety?.observerBindingDigest))throw Error('bootstrap authorization scope denied');
    if(kind==='resource'&&e.scope!=='public-non-sensitive-no-tools-native-subscription'||
      kind==='economic'&&(e.control!=='official-disabled-credits'||e.paidFallback!=='prohibited')||
      kind==='responsibility'&&(typeof e.responsibleRole!=='string'||e.responsibleRole.trim().length<3||e.responsibleRole.length>256||e.riskScope!=='residual-service-uncertainty')||
      kind==='manifestReview'&&(typeof e.reviewReference!=='string'||e.reviewReference.trim().length<8||e.reviewReference.length>1024)||
      kind==='distinctWork'&&(typeof e.basis!=='string'||e.basis.trim().length<20||e.basis.length>2048)||
      kind==='safety'&&(e.processing!=='operator-attested-authorized'||e.hostStorage!=='private-nonsynchronized'||e.clientRetention!=='operator-attested-approved'||
        e.observer!=='private-human-console'||!nonplaceholder(e.observerBindingDigest)||e.disclosureScope!=='private-observation-only'||
        typeof e.clientRetentionDetails!=='string'||e.clientRetentionDetails.trim().length<8||e.clientRetentionDetails.length>2048||
        typeof e.residualRiskDetails!=='string'||e.residualRiskDetails.trim().length<20||e.residualRiskDetails.length>4096||
        typeof e.riskAuthorityReference!=='string'||e.riskAuthorityReference.trim().length<8||e.riskAuthorityReference.length>1024))throw Error('bootstrap host evidence denied');
  }
  for(const name of Object.values(record.referenceFiles))if(typeof name!=='string'||basename(name)!==name||! /^[^\\/:*?"<>|\x00-\x1f]{1,128}\.md$/i.test(name))throw Error('bootstrap reference denied');
  if(record.referenceFiles.incident.toLowerCase()===record.referenceFiles['human-observation'].toLowerCase())throw Error('bootstrap reference denied');
  return true;
}

function readStable(root:string,name:string,max:number){
  const path=join(root,name),before=lstatSync(path);
  if(before.isSymbolicLink()||!before.isFile()||before.size<1||before.size>max||realpathSync(path).toLowerCase()!==path.toLowerCase())throw Error('bootstrap record denied');
  const bytes=readFileSync(path),after=lstatSync(path);
  if(bytes.length!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error('bootstrap record denied');
  return bytes;
}
function parseRecord(bytes:Buffer){const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),v=JSON.parse(text);if(JSON.stringify(v)!==text)throw Error('bootstrap record denied');return v;}

// The disabled check occurs before resolving or opening any host paths.
// No model-controlled argument selects a root, record, executable or route.
export function loadHostBootstrapRecord(){
  if(!REAL_BOOTSTRAP_ENABLED)throw Error('real bootstrap unavailable');
  try{
    const folders=resolveWindowsHostFolders(),root=join(folders.localAppData,'DCO','consult-private'),boundary=parse(root).root;
    const fixed=['consult.initialized','consult.sqlite','writer.sqlite','bootstrap-approval.json','bootstrap-configuration.json','bootstrap-association.json'];
    verifyWindowsBootstrapRoot(root,boundary,fixed);
    const record=parseRecord(readStable(root,'bootstrap-approval.json',131072)),configuration=parseRecord(readStable(root,'bootstrap-configuration.json',131072)),association=parseRecord(readStable(root,'bootstrap-association.json',131072));
    const cwd=join(root,'work'),temp=join(root,'temp'),env={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',USERPROFILE:folders.profile,APPDATA:folders.appData,LOCALAPPDATA:folders.localAppData,
      TEMP:temp,TMP:temp,PATH:'C:\\Windows\\System32;C:\\Windows'};
    validateHostBootstrapEvidence(record,configuration,association,root,{cwd,temp,env});
    const refNames=[record.referenceFiles.incident,record.referenceFiles['human-observation']];verifyWindowsBootstrapRoot(root,boundary,[...fixed,...refNames]);
    for(const kind of ['incident','human-observation']){const bytes=readStable(root,record.referenceFiles[kind],1048576);
      try{if(createHash('sha256').update(bytes).digest('hex')!==record.refs.find((x:any)=>x.kind===kind)?.fileDigest)throw Error('bootstrap reference denied');}finally{bytes.fill(0);}}
    verifyWindowsPrivateRoot(cwd,root,[]);verifyWindowsPrivateRoot(temp,root,[]);
    if(readdirSync(cwd).length)throw Error('bootstrap work directory denied');
    verifyConfigurationEvidence(configuration,[folders.profile,folders.appData,folders.localAppData,folders.programData,root],record.configurationDigest,
      {model:record.manifest.model,argvDigest:record.manifest.argvDigest,coverageDigest:record.configurationCoverageDigest,managedRoot:join(folders.programFiles,'ClaudeCode'),
        programFilesRoot:folders.programFiles,now:Date.now(),approvalIssuedAt:record.decision.observedAt,requireExternalSources:true});
    const identity=verifyOfficialExecutable(record.executablePath);
    if(identity.sha256!==record.manifest.executableDigest||identity.version!==record.manifest.executableVersion)throw Error('bootstrap executable denied');
    validateBootstrapDecision(record.decision,record.source,record.binding,record.manifest,record.refs,Date.now());
    return Object.freeze({root,boundary,cwd,temp,folders,record,configuration,association,env,input:BOOTSTRAP_INPUT,
      watchPaths:[join(root,'bootstrap-approval.json'),join(root,'bootstrap-configuration.json'),join(root,'bootstrap-association.json'),...refNames.map((x:string)=>join(root,x)),...configuration.entries.map((x:any)=>x.path)]});
  }catch{throw Error('bootstrap host record denied');}
}
