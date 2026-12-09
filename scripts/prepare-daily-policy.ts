#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {canonical} from '../src/contracts.ts';
import {implementationDigest} from '../src/consult/code-integrity.ts';
import {
  DAILY_ATTESTATION_KINDS,DAILY_RECIPIENT_SCOPE,dailyPolicyTemplate,validateDailyPolicy,
} from '../src/consult/daily-policy.ts';
import {manualExecutionEnvironment,manualEnvironmentDigest,validateConfigurationSources} from '../src/consult/config-evidence.ts';
import {manualArgv} from '../src/consult/manual-manifest.ts';
import {resolveWindowsHostFolders} from '../src/consult/windows-private-root.ts';

const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const hex=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const requireText=(v:unknown,name:string)=>{if(typeof v!=='string'||!v.trim())throw Error(name+' missing');return v;};
const requireHex=(v:unknown,name:string)=>{if(!hex(v))throw Error(name+' invalid');return v as string;};

export type PrepareOptions={
  responseObservedAt:number;
  implementationReview:string;
  reviewObservedAt?:number;
  now?:number;
  baseline?:string;
  ownerDomain?:'personal'|'organization';
  cooperativeAuthorized?:boolean;
  // Synthetic-fixture only; production callers use the Windows known folders.
  folders?:any;
};

export function prepareDailyPolicy(evidence:any,options:PrepareOptions){
  const now=options.now??Date.now(),a=evidence?.approval,configurationIn=evidence?.configuration;
  if(!a||typeof a!=='object')throw Error('manual approval missing');
  if(!configurationIn||typeof configurationIn!=='object')throw Error('manual configuration missing');
  for(const key of ['policyAdopted','resourceAuthorized','nativeRoute','noTools','retentionApproved','noMaterialConflict',
    'residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized'])
    if(a[key]!==true)throw Error('manual approval flag missing: '+key);
  const resourceDigest=requireHex(a.resourceDigest,'resourceDigest'),executable=requireText(a.executable,'executable');
  const executableDigest=requireHex(a.executableDigest,'executableDigest'),model=requireText(a.model,'model');
  if(!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(model))throw Error('model invalid');
  if(a.executableVersion!=='2.1.334')throw Error('executableVersion invalid');
  const coverageDigest=requireHex(a.coverageDigest,'coverageDigest');
  const responseEvidenceDigest=requireHex(a.responseEvidenceDigest,'responseEvidenceDigest');
  if(a.configurationDigest&&a.configurationDigest!==sha(JSON.stringify(configurationIn)))
    throw Error('manual configurationDigest mismatch');
  if(!Number.isSafeInteger(options.responseObservedAt)||options.responseObservedAt<1)throw Error('responseObservedAt invalid');
  if(!Number.isSafeInteger(now)||now<options.responseObservedAt)throw Error('time invalid');
  const reviewObservedAt=options.reviewObservedAt??now;
  if(!Number.isSafeInteger(reviewObservedAt)||reviewObservedAt<1||reviewObservedAt>now)throw Error('reviewObservedAt invalid');
  const reviewReference=requireHex(options.implementationReview,'implementationReview');
  const impl=implementationDigest();
  if(options.folders&&!((globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild))
    throw Error('prepare folders denied');
  const folders=options.folders??resolveWindowsHostFolders(),{cwd,env}=manualExecutionEnvironment(folders);
  const inputDigest=sha(canonical({scope:'daily-public-safe-text'}));
  const sessionDigest=sha(canonical({scope:'daily-caller-session'}));
  const dshConfigDigest=sha(canonical({scope:'daily-caller-context'}));
  const configuration=structuredClone(configurationIn);
  const official=configuration.externalSources?.find((s:any)=>s.kind==='server-managed');
  const windows=configuration.externalSources?.find((s:any)=>s.kind==='windows-registry');
  if(!official||!windows)throw Error('official configuration sources missing');
  if(!Number.isSafeInteger(official.observedAt)||official.observedAt<1||
    !Number.isSafeInteger(windows.observedAt)||windows.observedAt<1||!Number.isSafeInteger(official.applicableAt))
    throw Error('configuration validity timestamps missing');
  if(official.evidenceDigest!==coverageDigest||windows.evidenceDigest!==coverageDigest)throw Error('configuration coverage mismatch');
  official.inputDigest=inputDigest;official.recipientSessionDigest=sessionDigest;official.recipientContextDigest=dshConfigDigest;
  official.implementationDigest=impl;official.argvDigest=sha(JSON.stringify(manualArgv(model)));
  official.environmentDigest=manualEnvironmentDigest(cwd,env);official.applicableAt=now;
  // Retain the operator's original registry observation. Preparation refreshes
  // only current applicability; it is not a new observation.
  windows.applicableAt=now;
  if(windows.applicableAt<windows.observedAt)throw Error('windows applicability precedes observation');
  const configurationDigest=sha(JSON.stringify(configuration));
  const reviewDigest=sha(canonical({implementationDigest:impl,referenceDigest:reviewReference,observedAt:reviewObservedAt}));
  const oldAttestations=Array.isArray(evidence.attestations)?evidence.attestations:[];
  const attestations=DAILY_ATTESTATION_KINDS.map(kind=>{
    const old=oldAttestations.find((x:any)=>x?.kind===kind);
    if(kind==='implementationReviewed')return {kind,summary:'Reviewed implementation evidence is bound to the current implementation.',
      referenceDigest:reviewReference,observedAt:reviewObservedAt};
    if(!old||typeof old.summary!=='string'||old.summary.trim().length<24||!hex(old.referenceDigest)||
      !Number.isSafeInteger(old.observedAt)||old.observedAt<1||old.observedAt>now)throw Error('manual attestation missing: '+kind);
    return {kind,summary:old.summary,referenceDigest:old.referenceDigest,observedAt:old.observedAt};
  });
  const economic=a.economicEvidence;
  if(!economic||economic.state!=='current'||economic.resourceDigest!==resourceDigest)throw Error('economic evidence missing');
  const validity=[now+3600000,official.observedAt+86400000,official.applicableAt+3600000,windows.applicableAt+3600000];
  if(economic.kind==='official_control_verified')validity.push(economic.observedAt+3600000);
  const expiresAt=Math.min(...validity);
  if(expiresAt<=now)throw Error('doctor/configuration evidence expired; refresh current observation');
  const policy={...dailyPolicyTemplate(now),version:2,mode:'daily',resourceDigest,nativeRoute:'native_team_subscription',
    provider:'official-claude-code',adapterVersion:'official-cli-2.1.334',executable,executableDigest,executableVersion:'2.1.334',
    model,coordinatorProvider:requireText(a.coordinatorProvider,'coordinatorProvider'),
    coordinatorModel:requireText(a.coordinatorModel,'coordinatorModel'),classification:'public-safe',
    argvDigest:sha(JSON.stringify(manualArgv(model))),environmentDigest:manualEnvironmentDigest(cwd,env),configuration,
    configurationDigest,coverageDigest,
    economicEvidence:structuredClone(economic),
    responseCompatibility:{verified:true,resultDigest:responseEvidenceDigest,observedAt:options.responseObservedAt,
      executableDigest,resourceDigest,state:'current',scope:'ordinary_public_safe_p0'},
    implementationDigest:impl,implementationReview:{referenceDigest:reviewReference,observedAt:reviewObservedAt},
    implementationReviewDigest:reviewDigest,recipientScope:DAILY_RECIPIENT_SCOPE,toolScope:'none',fileInputs:false,
    ownerDomain:options.ownerDomain??'personal',scopes:[],
    baseline:options.baseline??a.baseline??evidence.controllerOptions?.host?.baseline??'e4bf60fd5ff8ad93a4b2c02d2c72dce53027ad18',
    inputDigest,sessionDigest,dshConfigDigest,resourceAuthorized:true,residualRiskAuthorized:true,disclosureAuthorized:true,
    noTools:true,cooperativeAuthorized:options.cooperativeAuthorized===true,attestations,issuedAt:now,expiresAt};
  validateConfigurationSources(configuration.externalSources,policy,now);
  const v=validateDailyPolicy(policy,now);
  return Object.freeze({policy:v.policy,policyDigest:v.policyDigest,expiresAt,
    doctorRemainingMs:Math.max(0,official.observedAt+86400000-now)});
}

function args(argv:string[]){
  const values:Record<string,string>={};
  for(let i=0;i<argv.length;i++){
    const token=argv[i];if(!token.startsWith('--'))continue;
    const value=argv[i+1];if(value===undefined||value.startsWith('--'))throw Error('missing value for '+token);
    values[token.slice(2)]=value;i++;
  }
  return values;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const v=args(process.argv.slice(2));
  const evidencePath=resolve(requireText(v.evidence,'--evidence'));
  const output=resolve(requireText(v.output,'--output'));
  const evidence=JSON.parse(readFileSync(evidencePath,'utf8'));
  const result=prepareDailyPolicy(evidence,{responseObservedAt:Number(v['response-observed-at']),
    implementationReview:v['implementation-review'],reviewObservedAt:v['review-observed-at']?Number(v['review-observed-at']):undefined,
    now:v.now?Number(v.now):undefined,baseline:v.baseline,ownerDomain:v['owner-domain'] as any,
    cooperativeAuthorized:v['cooperative-authorized']==='true'});
  writeFileSync(output,JSON.stringify(result.policy),{encoding:'utf8',flag:'wx'});
  process.stdout.write(JSON.stringify({policyDigest:result.policyDigest,expiresAt:result.expiresAt,
    doctorRemainingMs:result.doctorRemainingMs,output})+'\n');
}
