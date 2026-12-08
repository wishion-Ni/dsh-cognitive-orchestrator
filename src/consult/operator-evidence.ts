import {createHash} from 'node:crypto';
import {canonical,digest,validateGrant,validateCapability,validateBudget,validateRequest} from '../contracts.ts';
import {validateConfigurationSources} from './config-evidence.ts';

const sha=(v:string)=>createHash('sha256').update(v,'utf8').digest('hex');
const exact=(v:any,keys:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const hex=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
// Economic evidence is operator-attested, not independently authenticated.
// A known change or revocation must be reflected before issuance/revalidation.
export function validateEconomicEvidence(e:any,a:any,now:number){
 if(!exact(e,['kind','resourceDigest','route','assertion','source','sourceDigest','confirmedAt','observedAt','scope','limitations','state'])||
  !['official_control_verified','owner_attested_quota_stop'].includes(e.kind)||e.resourceDigest!==a.resourceDigest||
  e.route!=='native_team_subscription'||e.scope!=='ordinary_public_safe_p0'||e.state!=='current'||!hex(e.sourceDigest)||
  typeof e.limitations!=='string'||e.limitations.trim().length<16||e.limitations.length>1024||
  !Number.isSafeInteger(e.confirmedAt)||e.confirmedAt<1||e.confirmedAt>a.issuedAt||e.confirmedAt>now||
  (e.observedAt!==null&&(!Number.isSafeInteger(e.observedAt)||e.observedAt<1||e.observedAt>e.confirmedAt)))throw Error('preparation denied');
 if(e.kind==='official_control_verified'){
  if(e.source!=='official_control_evidence'||e.assertion!=='official_credits_disabled'||e.observedAt===null||
   now-e.observedAt>3600000||a.expiresAt>e.observedAt+3600000)throw Error('preparation denied');
 }else if(e.source!=='resource_user'||e.assertion!=='allowance_exhaustion_stops_without_extra_charge')throw Error('preparation denied');
}
const kinds=['policyAdopted','resourceAuthorized','nativeRoute','configurationReviewed','noTools','retentionApproved',
 'noMaterialConflict','residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized'];
export const STABLE_ATTESTATION_KINDS=Object.freeze(['policyAdopted','resourceAuthorized','nativeRoute','noTools','retentionApproved','implementationReviewed','responseCompatibilityVerified']);
// Exclude the scope field to avoid a circular digest; each scope field is
// checked separately against the resulting approved scope.
export function attestationSetDigest(attestations:any){
 if(!Array.isArray(attestations))throw Error('preparation denied');
 return sha(JSON.stringify(attestations.map((e:any)=>{if(!e||typeof e!=='object'||Array.isArray(e))throw Error('preparation denied');const {scopeDigest,...observed}=e;return observed;})));
}
// Structural validation cannot independently authenticate an operator's
// evidence or convert its descriptions into organizational authority.
export function validateOperatorBundle(bundle:any,now=Date.now()){
 if(!bundle||typeof bundle!=='object'||Array.isArray(bundle)||!bundle.approval||!bundle.configuration||
  !Array.isArray(bundle.attestations)||!Number.isSafeInteger(now))throw Error('preparation denied');
 const a=bundle.approval;
 const approvalKeys=['version','mode','resourceDigest','grantDigest','grantId','taskId','inputDigest','sessionDigest','dshConfigDigest',
  'coordinatorProvider','coordinatorModel','executable','executableDigest','executableVersion','model','configurationDigest','coverageDigest',
  'argvDigest','allocationDigest','implementationDigest','dshExecutable','dshExecutableDigest','dshExecutableVersion','dshAsarDigest',
  'dshProfileDigest','issuedAt','expiresAt','economicEvidence',...kinds,'responseCompatibilityVerified','responseEvidenceDigest'];
 if(Object.hasOwn(a,'environmentDigest'))approvalKeys.push('environmentDigest');
 if(Object.hasOwn(a,'attestationsDigest'))approvalKeys.push('attestationsDigest');
 const bundleKeys=['approval','configuration','attestations',...(a.mode==='manual'?['controllerOptions','plannedRequest','dshSessionId','expectedDshContext']:[])];
 if(!exact(bundle,bundleKeys)||!exact(a,approvalKeys)||a.version!==1||!exact(bundle.configuration,['version','entries','externalSources']))throw Error('preparation denied');
 if(!['manual','observation'].includes(a.mode)||(Object.hasOwn(a,'environmentDigest')&&!hex(a.environmentDigest))||
  (Object.hasOwn(a,'attestationsDigest')&&(!hex(a.attestationsDigest)||attestationSetDigest(bundle.attestations)!==a.attestationsDigest))||!hex(a.resourceDigest)||!hex(a.grantDigest)||
  !hex(a.inputDigest)||!hex(a.allocationDigest)||!hex(a.configurationDigest)||!hex(a.coverageDigest)||
  !hex(a.implementationDigest)||!hex(a.argvDigest)||!hex(a.sessionDigest)||!hex(a.dshConfigDigest)||!hex(a.executableDigest)||
  !['grantId','taskId','coordinatorProvider','coordinatorModel','executable','executableVersion','model'].every(k=>typeof a[k]==='string'&&a[k].length>0&&a[k].length<=512)||
  bundle.configuration.version!==1||!Array.isArray(bundle.configuration.entries)||bundle.configuration.entries.length<1||bundle.configuration.entries.length>64||
  !Array.isArray(bundle.configuration.externalSources)||bundle.configuration.externalSources.length!==2||
  !Number.isSafeInteger(a.issuedAt)||!Number.isSafeInteger(a.expiresAt)||
  a.issuedAt>now||now>=a.expiresAt||a.expiresAt-a.issuedAt>3600000||
  sha(JSON.stringify(bundle.configuration))!==a.configurationDigest)throw Error('preparation denied');
 validateEconomicEvidence(a.economicEvidence,a,now);
 if(a.mode==='manual'){
  const o=bundle.controllerOptions,req=structuredClone(bundle.plannedRequest);
  if(!exact(o,['host','grant','capability','budget','inputs'])||!o.host||!o.grant||!o.capability||!o.budget||!o.inputs||
   typeof bundle.dshSessionId!=='string'||!/^session-[a-zA-Z0-9-]{1,100}$/.test(bundle.dshSessionId)||
   sha(bundle.dshSessionId)!==a.sessionDigest)throw Error('preparation denied');
  validateGrant(o.grant);validateCapability(o.capability);validateBudget(o.budget);validateRequest(req);
  const c=bundle.expectedDshContext;
  if(!c||typeof c!=='object'||!c.selection||c.selection.provider!==a.coordinatorProvider||c.selection.model!==a.coordinatorModel||
   !Array.isArray(c.tools)||c.tools.some((x:any)=>!['dco_delegate','working_directory','skill'].includes(x?.name))||
   !c.tools.some((x:any)=>x.name==='dco_delegate')||!Array.isArray(c.providers)||!c.providers.some((x:any)=>x?.id===a.coordinatorProvider)||
   !Array.isArray(c.forbidden)||c.forbidden.length!==7||c.forbidden.some((x:any)=>!Array.isArray(x)||x[1]!==false)||
   !Array.isArray(c.retention)||c.retention.length!==5||c.retention.some((x:any)=>!Array.isArray(x)||typeof x[1]!=='boolean')||
   sha(JSON.stringify(c))!==a.dshConfigDigest)throw Error('preparation denied');
  if(digest(o.grant)!==a.grantDigest||o.grant.id!==a.grantId||o.host.taskId!==a.taskId||
   o.host.resourceId!==a.resourceDigest||o.host.provider!=='official-claude-code'||
   o.host.adapterVersion!=='official-cli-2.1.334'||o.host.classification!=='public-safe')throw Error('preparation denied');
  if(manualInputDigest(o,req)!==a.inputDigest)throw Error('preparation denied');
 }
 if(bundle.configuration.externalSources.some((v:any)=>v?.assertion==='official_client_observed')&&!hex(a.attestationsDigest))throw Error('preparation denied');
 try{validateConfigurationSources(bundle.configuration.externalSources,a,now);}catch{throw Error('preparation denied');}
 const scope=operatorScopeDigest(a);
 const expected=[...kinds,...(a.mode==='manual'?['responseCompatibilityVerified']:[])];
 if((a.mode==='manual'&&(!hex(a.dshExecutableDigest)||!hex(a.dshAsarDigest)||!hex(a.dshProfileDigest)||typeof a.dshExecutable!=='string'||a.dshExecutableVersion!=='0.2.2-rc.5'))||
  (a.mode==='observation'&&[a.dshExecutable,a.dshExecutableDigest,a.dshExecutableVersion,a.dshAsarDigest,a.dshProfileDigest].some((v:any)=>v!==null))||
  (a.mode==='observation'&&(a.responseCompatibilityVerified!==false||a.responseEvidenceDigest!==null))||(a.mode==='manual'&&!hex(a.responseEvidenceDigest))||bundle.attestations.length!==expected.length)throw Error('preparation denied');
 const seen=new Set();
 for(const e of bundle.attestations){
  const stable=STABLE_ATTESTATION_KINDS.includes(e?.kind);
  const oldShape=exact(e,['kind','summary','referenceDigest','scopeDigest','observedAt']);
  const stableShape=stable&&exact(e,['kind','summary','referenceDigest','scopeDigest','observedAt','applicableAt','state']);
  if(stableShape&&!hex(a.attestationsDigest))throw Error('preparation denied');
  const currentAt=stableShape?e.applicableAt:e?.observedAt;
  if((!oldShape&&!stableShape)||!expected.includes(e.kind)||seen.has(e.kind)||a[e.kind]!==true||e.scopeDigest!==scope||!hex(e.referenceDigest)||
   typeof e.summary!=='string'||e.summary.trim().length<24||e.summary.length>2048||
   !Number.isSafeInteger(e.observedAt)||e.observedAt<1||e.observedAt>a.issuedAt||
   (stableShape&&(e.state!=='current'||!Number.isSafeInteger(e.applicableAt)||e.applicableAt<e.observedAt))||
   !Number.isSafeInteger(currentAt)||!Number.isSafeInteger(currentAt+3600000)||currentAt>a.issuedAt||currentAt>now||
   now-currentAt>=3600000||a.expiresAt>currentAt+3600000)throw Error('preparation denied');
  seen.add(e.kind);
 }
 return Object.freeze({mode:a.mode,scopeDigest:scope,claims:seen.size,verifiedExternally:false});
}

export function operatorScopeDigest(a:any){return sha(JSON.stringify({mode:a.mode,resourceDigest:a.resourceDigest,grantDigest:a.grantDigest,grantId:a.grantId,taskId:a.taskId,
  inputDigest:a.inputDigest,allocationDigest:a.allocationDigest,implementationDigest:a.implementationDigest,sessionDigest:a.sessionDigest,dshConfigDigest:a.dshConfigDigest,
  coordinatorProvider:a.coordinatorProvider,coordinatorModel:a.coordinatorModel,executable:a.executable,executableDigest:a.executableDigest,executableVersion:a.executableVersion,
  model:a.model,dshExecutable:a.dshExecutable,dshExecutableDigest:a.dshExecutableDigest,dshExecutableVersion:a.dshExecutableVersion,dshAsarDigest:a.dshAsarDigest,dshProfileDigest:a.dshProfileDigest,argvDigest:a.argvDigest,configurationDigest:a.configurationDigest,coverageDigest:a.coverageDigest,
  responseEvidenceDigest:a.responseEvidenceDigest,economicEvidence:a.economicEvidence,issuedAt:a.issuedAt,expiresAt:a.expiresAt,
  ...(Object.hasOwn(a,'environmentDigest')?{environmentDigest:a.environmentDigest}:{}),
  ...(Object.hasOwn(a,'attestationsDigest')?{attestationsDigest:a.attestationsDigest}:{})}));}

export function manualInputDigest(o:any,request:any){
 const req=structuredClone(request);validateRequest(req);
 if(!o||!o.inputs||!o.grant?.inputHashes)throw Error('task denied');
 for(const k of ['inputRefs','requestedScope','acceptanceCriteria'])req[k].sort();
 const inputContents:any={};
 for(const ref of req.inputRefs){if(typeof o.inputs[ref]!=='string'||digest(o.inputs[ref])!==o.grant.inputHashes[ref])throw Error('task denied');inputContents[ref]=o.inputs[ref];}
 return sha(canonical({request:req,inputContents}));
}

export function validateRecovery(bundle:any,rows:any[],now=Date.now()){
 validateOperatorBundle(bundle,now);
 if(!Array.isArray(rows))throw Error('manual recovery denied');
 const a=bundle.approval,auth=sha(JSON.stringify(a));
 if(rows.some(r=>r.local_closure!=='observed'||r.resource_digest!==a.resourceDigest||r.authorization_digest===auth||
  r.allocation_digest===a.allocationDigest||(r.task_digest===a.inputDigest&&r.result_digest===null)))throw Error('manual recovery denied');
 return Object.freeze({allowed:true,priorAllocationsRetained:true});
}
