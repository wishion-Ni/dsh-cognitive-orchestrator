import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {validateDailyPolicy} from './daily-policy.ts';
import {officialClientObservationDigest,officialClientProvenanceDigest} from './config-evidence.ts';

const sha=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
export const EXPERT_AUTHORITY_FILE='expert-authority.json';
export const EXPERT_REVOKED_FILE='expert-revoked';
export const EXPERT_AUTHORITY_KEYS=['version','kind','state','generation','policyDigest','implementationDigest',
  'implementationReviewDigest','resourceDigest','executableDigest','environmentDigest','configurationDigest',
  'coverageDigest','responseResultDigest','ownerDomain','baseline','createdAt','lastVerifiedAt'] as const;
const exact=(value:any,keys:readonly string[])=>!!value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const hex=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

export type ExpertAuthority={
  version:1;kind:'persistent_expert_authority';state:'enabled';generation:string;
  policyDigest:string;implementationDigest:string;implementationReviewDigest:string;
  resourceDigest:string;executableDigest:string;environmentDigest:string;configurationDigest:string;
  coverageDigest:string;responseResultDigest:string;ownerDomain:'personal'|'organization';
  baseline:string;createdAt:number;lastVerifiedAt:number;
};

/** The authority references an installed policy; it never re-observes evidence. */
export function authorityFromPolicy(policy:any,policyDigest:string,now:number,generation=randomUUID()):ExpertAuthority{
  if(!Number.isSafeInteger(now)||now<1)throw Error('expert authority time denied');
  if(typeof generation!=='string'||!/^[a-f0-9-]{36}$/.test(generation))throw Error('expert authority generation denied');
  for(const value of [policyDigest,policy?.implementationDigest,policy?.implementationReviewDigest,
    policy?.resourceDigest,policy?.executableDigest,policy?.environmentDigest,policy?.configurationDigest,
    policy?.coverageDigest,policy?.responseCompatibility?.resultDigest])if(!hex(value))throw Error('expert authority denied');
  if(!['personal','organization'].includes(policy?.ownerDomain)||typeof policy?.baseline!=='string')
    throw Error('expert authority denied');
  return Object.freeze({version:1,kind:'persistent_expert_authority',state:'enabled',generation,policyDigest,
    implementationDigest:policy.implementationDigest,implementationReviewDigest:policy.implementationReviewDigest,
    resourceDigest:policy.resourceDigest,executableDigest:policy.executableDigest,
    environmentDigest:policy.environmentDigest,configurationDigest:policy.configurationDigest,
    coverageDigest:policy.coverageDigest,responseResultDigest:policy.responseCompatibility.resultDigest,
    ownerDomain:policy.ownerDomain,baseline:policy.baseline,createdAt:now,lastVerifiedAt:now});
}

export function readExpertAuthority(root:string):ExpertAuthority|null{
  const path=join(root,EXPERT_AUTHORITY_FILE);
  if(!existsSync(path))return null;
  const stat=lstatSync(path);
  if(stat.isSymbolicLink()||!stat.isFile()||stat.size<2||stat.size>8192)throw Error('expert authority denied');
  let value:any;
  try{value=JSON.parse(readFileSync(path,'utf8'));}catch{throw Error('expert authority denied');}
  if(!exact(value,EXPERT_AUTHORITY_KEYS)||value.version!==1||value.kind!=='persistent_expert_authority'||
    value.state!=='enabled'||typeof value.generation!=='string'||!/^[a-f0-9-]{36}$/.test(value.generation)||!hex(value.policyDigest)||!hex(value.implementationDigest)||
    !hex(value.implementationReviewDigest)||!hex(value.resourceDigest)||!hex(value.executableDigest)||
    !hex(value.environmentDigest)||!hex(value.configurationDigest)||!hex(value.coverageDigest)||
    !hex(value.responseResultDigest)||!['personal','organization'].includes(value.ownerDomain)||
    typeof value.baseline!=='string'||!Number.isSafeInteger(value.createdAt)||value.createdAt<1||
    !Number.isSafeInteger(value.lastVerifiedAt)||value.lastVerifiedAt<value.createdAt)throw Error('expert authority denied');
  return Object.freeze(value);
}

export function writeExpertAuthority(root:string,authority:ExpertAuthority):void{
  const path=join(root,EXPERT_AUTHORITY_FILE);
  if(existsSync(path)){const stat=lstatSync(path);if(stat.isSymbolicLink()||!stat.isFile())throw Error('expert authority denied');}
  const text=JSON.stringify(authority);
  if(text.length>8192)throw Error('expert authority denied');
  writeFileSync(path,text,{encoding:'utf8',mode:0o600});
}

export function removeExpertAuthority(root:string):void{
  const path=join(root,EXPERT_AUTHORITY_FILE);
  if(existsSync(path))unlinkSync(path);
}

/** Continuity is identity/scope continuity, not a new observation. */
export function authorityContinuityFailures(authority:ExpertAuthority,policy:any,policyDigest:string,now:number):string[]{
  const failures:string[]=[];
  if(authority.policyDigest!==policyDigest)failures.push('policyDigest');
  for(const key of ['implementationDigest','implementationReviewDigest','resourceDigest','executableDigest',
    'environmentDigest','configurationDigest','coverageDigest'] as const)
    if(authority[key]!==policy?.[key])failures.push(key);
  if(authority.responseResultDigest!==policy?.responseCompatibility?.resultDigest)failures.push('responseCompatibility.resultDigest');
  if(authority.ownerDomain!==policy?.ownerDomain)failures.push('ownerDomain');
  if(authority.baseline!==policy?.baseline)failures.push('baseline');
  if(now<authority.createdAt||now<authority.lastVerifiedAt)failures.push('authorityTime');
  return failures;
}

/**
 * Derive an in-memory, short-lived Daily policy from an already owner-enabled
 * authority. Original observations are retained; only applicability/issued/
 * expiry move within the evidence bounds.
 */
export function deriveExpertPolicy(installed:any,now:number){
  if(!Number.isSafeInteger(now)||now<1)throw Error('expert policy time denied');
  const policy=structuredClone(installed);
  const official=policy.configuration?.externalSources?.find((source:any)=>source?.kind==='server-managed');
  const windows=policy.configuration?.externalSources?.find((source:any)=>source?.kind==='windows-registry');
  if(!official||!windows||!Number.isSafeInteger(official.observedAt)||!Number.isSafeInteger(windows.observedAt))
    throw Error('expert evidence continuity denied');
  if(now-official.observedAt>=86400000)throw Error('doctor observation expired');
  official.applicableAt=now;
  windows.applicableAt=now;
  policy.issuedAt=now;
  policy.configurationDigest=sha(JSON.stringify(policy.configuration));
  const validity=[now+3600000,official.observedAt+86400000];
  if(policy.economicEvidence?.kind==='official_control_verified'&&Number.isSafeInteger(policy.economicEvidence.observedAt))
    validity.push(policy.economicEvidence.observedAt+3600000);
  policy.expiresAt=Math.min(...validity);
  if(policy.expiresAt<=now)throw Error('doctor observation expired');
  const validated=validateDailyPolicy(policy,now);
  return Object.freeze({policy:validated.policy,policyDigest:validated.policyDigest,expiresAt:policy.expiresAt});
}

export function authorityFile(root:string){return join(root,EXPERT_AUTHORITY_FILE);}

/**
 * Build a refreshed trusted Manual evidence copy without hand-editing JSON.
 * The installed policy is authoritative for the retained registry observation;
 * the new sanitized observation supplies only the new server observation.
 */
export function prepareExpertEvidence(currentPolicy:any,baseEvidence:any,observation:any,now:number){
  if(!currentPolicy?.configuration?.externalSources||!baseEvidence?.configuration?.externalSources||!baseEvidence?.approval||
    !Number.isSafeInteger(now)||now<1)throw Error('expert evidence denied');
  const text=typeof observation==='string'?observation:JSON.stringify(observation,null,2);
  if(typeof text!=='string'||text.length<24||text.length>16384)throw Error('expert evidence denied');
  let observed:any;try{observed=typeof observation==='string'?JSON.parse(observation):observation;}catch{throw Error('expert evidence denied');}
  const observedAt=observed?.observedAt;
  if(!Number.isSafeInteger(observedAt)||observedAt<1||observedAt>now)throw Error('expert evidence time denied');
  if(observed.diagnostic!=='claude_doctor'||!['reported_none_configured','reported_configured'].includes(observed.remoteStatus)||
    !['reported_loaded','not_reported'].includes(observed.organizationPolicy)||
    observed.changeStatus!=='no_known_change'||observed.compatibility!=='no_known_incompatibility'||
    observed.ownerAttested!==true)throw Error('expert evidence status denied');
  if(typeof observed.limitations!=='string'||observed.limitations.trim().length<24||observed.limitations.length>1024)
    throw Error('expert evidence limitations denied');
  const currentWindows=currentPolicy.configuration.externalSources.find((source:any)=>source?.kind==='windows-registry');
  const currentServer=currentPolicy.configuration.externalSources.find((source:any)=>source?.kind==='server-managed');
  const evidence=structuredClone(baseEvidence);
  const windows=evidence.configuration.externalSources.find((source:any)=>source?.kind==='windows-registry');
  const server=evidence.configuration.externalSources.find((source:any)=>source?.kind==='server-managed');
  if(!windows||!server||!currentWindows||!currentServer)throw Error('expert evidence source missing');
  if(!Number.isSafeInteger(currentWindows.observedAt)||!Number.isSafeInteger(windows.observedAt))
    throw Error('expert evidence registry missing');
  windows.observedAt=Math.max(windows.observedAt,currentWindows.observedAt);
  windows.applicableAt=now;
  if(observedAt<currentServer.observedAt)throw Error('expert observation regressed');
  server.observedAt=observedAt;server.applicableAt=now;
  server.remoteStatus=observed.remoteStatus;
  server.organizationPolicy=observed.organizationPolicy;
  server.reportDigest=sha(text);
  server.provenanceDigest=officialClientProvenanceDigest(server.reportDigest,server.observedAt);
  server.limitations=observed.limitations;
  server.hookCoverage='unknown';server.destinationCoverage='unknown';server.scope='ordinary_public_safe_p0';
  server.state='current';server.changeStatus=observed.changeStatus;server.compatibility=observed.compatibility;
  server.observationDigest=officialClientObservationDigest(server);
  evidence.approval.configurationDigest=sha(JSON.stringify(evidence.configuration));
  return {evidence,reportDigest:server.reportDigest,observedAt,registryObservedAt:windows.observedAt,
    provenanceDigest:server.provenanceDigest,observationDigest:server.observationDigest};
}
