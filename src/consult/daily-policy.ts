import {createHash,randomUUID} from 'node:crypto';
import {isAbsolute} from 'node:path';
import {canonical,digest,validateBudget,validateCapability,validateGrant,validateRequest} from '../contracts.ts';
import {implementationDigest} from './code-integrity.ts';
import {manualArgv} from './manual-manifest.ts';
import {manualInputDigest,validateEconomicEvidence} from './operator-evidence.ts';

const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const hex=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exact=(v:any,keys:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const text=(v:unknown,min:number,max:number)=>typeof v==='string'&&v.trim().length>=min&&v.length<=max;

export const DAILY_ATTESTATION_KINDS=Object.freeze([
  'policyAdopted','resourceAuthorized','nativeRoute','noTools','retentionApproved',
  'noMaterialConflict','residualRiskAuthorized','allocationAuthorized','implementationReviewed','disclosureAuthorized',
]);

export type DailyPolicy={
  version:1;resourceDigest:string;nativeRoute:'native_team_subscription';provider:'official-claude-code';
  adapterVersion:'official-cli-2.1.334';executable:string;executableDigest:string;executableVersion:'2.1.334';
  model:string;coordinatorProvider:string;coordinatorModel:string;classification:'public-safe';
  ownerDomain:'personal'|'organization';scopes:string[];baseline:string;maxContextBytes:number;
  maxDeadlineMs:number;maxAttemptsPerSession:number;responseCompatibility:any;economicEvidence:any;
  attestations:any[];issuedAt:number;expiresAt:number;
};

const policyKeys=['version','resourceDigest','nativeRoute','provider','adapterVersion','executable','executableDigest',
  'executableVersion','model','coordinatorProvider','coordinatorModel','classification','ownerDomain','scopes','baseline',
  'maxContextBytes','maxDeadlineMs','maxAttemptsPerSession','responseCompatibility','economicEvidence','attestations','issuedAt','expiresAt'];
const responseKeys=['verified','resultDigest','observedAt','executableDigest','resourceDigest','state','scope'];
const attestationKeys=['kind','summary','referenceDigest','observedAt'];

export function validateDailyPolicy(value:any,now=Date.now()){
  if(!exact(value,policyKeys)||value.version!==1||!hex(value.resourceDigest)||value.nativeRoute!=='native_team_subscription'||
    value.provider!=='official-claude-code'||value.adapterVersion!=='official-cli-2.1.334'||
    typeof value.executable!=='string'||!isAbsolute(value.executable)||!hex(value.executableDigest)||value.executableVersion!=='2.1.334'||
    typeof value.model!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value.model)||
    !text(value.coordinatorProvider,1,256)||!text(value.coordinatorModel,1,256)||value.classification!=='public-safe'||
    !['personal','organization'].includes(value.ownerDomain)||!Array.isArray(value.scopes)||value.scopes.length>8||
    value.scopes.some((s:any)=>!text(s,1,64))||!text(value.baseline,1,128)||
    !Number.isSafeInteger(value.maxContextBytes)||value.maxContextBytes<1024||value.maxContextBytes>32768||
    !Number.isSafeInteger(value.maxDeadlineMs)||value.maxDeadlineMs<1000||value.maxDeadlineMs>60000||
    !Number.isSafeInteger(value.maxAttemptsPerSession)||value.maxAttemptsPerSession<1||value.maxAttemptsPerSession>10||
    !Number.isSafeInteger(value.issuedAt)||!Number.isSafeInteger(value.expiresAt)||value.issuedAt>now||now>=value.expiresAt||
    value.expiresAt-value.issuedAt>3600000)throw Error('daily policy denied');
  const r=value.responseCompatibility;
  if(!exact(r,responseKeys)||r.verified!==true||r.state!=='current'||r.scope!=='ordinary_public_safe_p0'||
    !hex(r.resultDigest)||!hex(r.executableDigest)||!hex(r.resourceDigest)||r.executableDigest!==value.executableDigest||
    r.resourceDigest!==value.resourceDigest||!Number.isSafeInteger(r.observedAt)||r.observedAt<1||r.observedAt>value.issuedAt||
    now-r.observedAt>86400000)throw Error('daily policy denied');
  validateEconomicEvidence(value.economicEvidence,value,now);
  if(!Array.isArray(value.attestations)||value.attestations.length!==DAILY_ATTESTATION_KINDS.length)throw Error('daily policy denied');
  const seen=new Set<string>();
  for(const a of value.attestations){
    if(!exact(a,attestationKeys)||!DAILY_ATTESTATION_KINDS.includes(a.kind)||seen.has(a.kind)||
      !text(a.summary,24,2048)||!hex(a.referenceDigest)||!Number.isSafeInteger(a.observedAt)||a.observedAt<1||a.observedAt>value.issuedAt)throw Error('daily policy denied');
    seen.add(a.kind);
  }
  if(seen.size!==DAILY_ATTESTATION_KINDS.length)throw Error('daily policy denied');
  return Object.freeze({policy:Object.freeze(structuredClone(value)),policyDigest:sha(canonical(value))});
}

export function dailyPolicyTemplate(now=Date.now()){
  return {
    version:1,resourceDigest:'',nativeRoute:'native_team_subscription',provider:'official-claude-code',
    adapterVersion:'official-cli-2.1.334',executable:'',executableDigest:'',executableVersion:'2.1.334',
    model:'claude-sonnet-4-6',coordinatorProvider:'deepseek-account',coordinatorModel:'deepseek-flash',
    classification:'public-safe',ownerDomain:'personal',scopes:['read'],baseline:'e4bf60fd5ff8ad93a4b2c02d2c72dce53027ad18',
    maxContextBytes:32768,maxDeadlineMs:60000,maxAttemptsPerSession:3,
    responseCompatibility:{verified:false,resultDigest:'',observedAt:null,executableDigest:'',resourceDigest:'',state:'unknown',scope:'ordinary_public_safe_p0'},
    economicEvidence:{kind:'owner_attested_quota_stop',resourceDigest:'',route:'native_team_subscription',
      assertion:'allowance_exhaustion_stops_without_extra_charge',source:'resource_user',sourceDigest:'',confirmedAt:null,
      observedAt:null,scope:'ordinary_public_safe_p0',limitations:'',state:'unknown'},
    attestations:DAILY_ATTESTATION_KINDS.map(kind=>({kind,summary:'',referenceDigest:'',observedAt:null})),
    issuedAt:null,expiresAt:null,
  };
}

export function dailyContext(ctx:any,agent:any){
  if(!ctx||!agent?.session||typeof agent.session.id!=='string'||!agent.session.id)throw Error('daily session denied');
  if(typeof ctx.tools?.schemas!=='function'||typeof ctx.llm?.listProviders!=='function'||typeof ctx.workingDirectory?.get!=='function')
    throw Error('daily context denied');
  const selection=agent.model?.current?.()??ctx.agentDefaultModel?.currentSelection?.();
  if(!selection||typeof selection.provider!=='string'||typeof selection.model!=='string')throw Error('daily route denied');
  const cwd=ctx.workingDirectory.get(agent.session);
  if(typeof cwd!=='string'||!cwd)throw Error('daily directory denied');
  const tools=ctx.tools.schemas(agent);
  if(!Array.isArray(tools)||tools.some((t:any)=>!t||typeof t.name!=='string'))throw Error('daily tools denied');
  const providers=ctx.llm.listProviders();
  if(!Array.isArray(providers))throw Error('daily providers denied');
  const retention=['sessionPersistence','sessionQuery','sessionProjections','storage','attachment'].map(name=>[name,!!ctx.get(name)]);
  const expected=structuredClone({selection,tools,providers,retention});
  return Object.freeze({sessionId:agent.session.id,cwd,selection,tools,providers,retention,expected,config:canonical(expected)});
}

export type DailyRequestInput={
  task:string;mode:'consult'|'review'|'solve'|'critique'|'investigate';toolScope:'none'|'read';
  inputs?:Record<string,string>;facts?:string[];acceptanceCriteria?:string[];
};

export function buildDailyBundle(policy:DailyPolicy,input:DailyRequestInput,context:any,now=Date.now()){
  const p=validateDailyPolicy(policy,now).policy;
  if(!input||typeof input.task!=='string'||!input.task.trim()||!input.task.isWellFormed()||
    Buffer.byteLength(input.task,'utf8')>8192||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(input.task))throw Error('daily task denied');
  if(!['consult','review','solve','critique','investigate'].includes(input.mode)||!['none','read'].includes(input.toolScope))throw Error('daily mode denied');
  if(!context||typeof context.sessionId!=='string'||typeof context.config!=='string'||typeof context.cwd!=='string'||
    !context.expected||canonical(context.expected)!==context.config||
    context.selection?.provider!==p.coordinatorProvider||context.selection?.model!==p.coordinatorModel)throw Error('daily context denied');
  const inputMap=input.inputs??{};
  if(!inputMap||typeof inputMap!=='object'||Array.isArray(inputMap))throw Error('daily input denied');
  const refs=Object.keys(inputMap).sort();
  if(refs.length>8)throw Error('daily input denied');
  let total=0;
  for(const ref of refs){
    if(!text(ref,1,256)||/[\x00-\x1f]/.test(ref)||ref.startsWith('/')||ref.includes('\\')||
      ref.split('/').some(part=>!part||part==='.'||part==='..')||
      typeof inputMap[ref]!=='string'||!inputMap[ref].isWellFormed())throw Error('daily input denied');
    const bytes=Buffer.byteLength(inputMap[ref],'utf8');
    if(bytes>8192||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(inputMap[ref]))throw Error('daily input denied');
    total+=bytes;
  }
  if(total>p.maxContextBytes)throw Error('daily input denied');
  if(refs.length&&input.toolScope!=='read')throw Error('daily input scope denied');
  const taskId='daily-'+randomUUID(),grantId='daily-grant-'+randomUUID(),requestId='daily-request-'+randomUUID();
  const facts=[...(input.facts??[])].filter(x=>typeof x==='string'&&x.trim()).slice(0,16).sort();
  if(facts.some(x=>x.length>512)||facts.join('').length>4096)throw Error('daily task denied');
  const criteria=[...(input.acceptanceCriteria?.length?input.acceptanceCriteria:['Return a bounded finding with assumptions and uncertainty.'])].sort();
  if(criteria.length>16||criteria.some(x=>typeof x!=='string'||!x.trim()||x.length>512)||criteria.join('').length>4096)throw Error('daily task denied');
  const request=structuredClone({mode:input.mode,objective:input.task.slice(0,240),bottleneck:input.task,
    facts,inputRefs:refs,requestedScope:refs.length?['read']:[],acceptanceCriteria:criteria});
  validateRequest(request);
  const inputHashes:Record<string,string>={};for(const ref of refs)inputHashes[ref]=digest(inputMap[ref]);
  const issuedAt=now,expiresAt=Math.min(p.expiresAt,now+Math.min(p.maxDeadlineMs,60000));
  const host={taskId,baseline:p.baseline,resourceId:p.resourceDigest,provider:p.provider,adapterVersion:p.adapterVersion,
    purpose:'daily-consultation',audience:'private-host',classification:p.classification,depth:0,implementer:'deepseek'};
  const grant={id:grantId,taskId,resourceId:p.resourceDigest,ownerDomain:p.ownerDomain,purpose:host.purpose,
    provider:p.provider,adapterVersion:p.adapterVersion,audience:host.audience,classification:p.classification,scopes:[...p.scopes],
    inputHashes,expiresAt:new Date(expiresAt).toISOString(),revoked:false,
    verification:{source:'daily-policy',checkedAt:new Date(p.issuedAt).toISOString(),validUntil:new Date(p.expiresAt).toISOString(),
      entitlement:'verified',auth:'verified',billing:'verified',organizationAuthorized:p.ownerDomain==='organization'?'verified':'not_applicable'}};
  const capability={provider:p.provider,adapterVersion:p.adapterVersion,evidence:'daily-policy',
    checkedAt:new Date(p.issuedAt).toISOString(),validUntil:new Date(p.expiresAt).toISOString(),mockOnly:false,scopes:[...p.scopes],disclosure:'verified'};
  const budget={maxDelegations:1,maxAttempts:1,maxDepth:0,maxContextBytes:p.maxContextBytes,
    deadline:new Date(issuedAt+Math.min(p.maxDeadlineMs,60000)).toISOString(),reviewReserve:0};
  const argv=manualArgv(p.model),argvDigest=sha(JSON.stringify(argv));
  const controllerOptions={host,grant,capability,budget,inputs:structuredClone(inputMap)};
  const inputDigest=manualInputDigest(controllerOptions,request);
  const sessionDigest=sha(context.sessionId),dshConfigDigest=sha(context.config);
  const expectedDshContext=context.expected;
  const configuration={version:1,mode:'daily',policyDigest:sha(canonical(p)),provider:p.provider,adapterVersion:p.adapterVersion,
    model:p.model,executable:p.executable,executableDigest:p.executableDigest,coordinatorProvider:p.coordinatorProvider,
    coordinatorModel:p.coordinatorModel,selection:expectedDshContext.selection,tools:expectedDshContext.tools,
    providers:expectedDshContext.providers,retention:expectedDshContext.retention,argvDigest};
  const configurationDigest=sha(canonical(configuration));
  const coverageDigest=sha(canonical({resource:p.resourceDigest,model:p.model,executable:p.executableDigest,
    response:p.responseCompatibility.resultDigest,economic:p.economicEvidence,attestations:p.attestations}));
  const attestationsDigest=sha(canonical(p.attestations));
  const impl=implementationDigest(),allocationDigest=sha(canonical({grantId,requestId,allocation:'one-shot'}));
  const flags={policyAdopted:true,resourceAuthorized:true,nativeRoute:true,noTools:true,retentionApproved:true,
    noMaterialConflict:true,residualRiskAuthorized:true,allocationAuthorized:true,manualApproved:true,
    implementationReviewed:true,disclosureAuthorized:true};
  const approval={version:1,mode:'daily',resourceDigest:p.resourceDigest,grantDigest:digest(grant),grantId,taskId,
    inputDigest,sessionDigest,dshConfigDigest,coordinatorProvider:p.coordinatorProvider,coordinatorModel:p.coordinatorModel,
    executable:p.executable,executableDigest:p.executableDigest,executableVersion:p.executableVersion,model:p.model,
    configurationDigest,coverageDigest,argvDigest,allocationDigest,implementationDigest:impl,issuedAt,expiresAt,
    economicEvidence:structuredClone(p.economicEvidence),...flags,responseCompatibilityVerified:true,
    responseEvidenceDigest:p.responseCompatibility.resultDigest,policyDigest:sha(canonical(p)),attestationsDigest};
  const bundle={approval,configuration,controllerOptions,plannedRequest:request,expectedDshContext,requestId};
  return Object.freeze({bundle:Object.freeze(bundle),policyDigest:approval.policyDigest,scopeDigest:sha(canonical(approval))});
}

const approvalKeys=['version','mode','resourceDigest','grantDigest','grantId','taskId','inputDigest','sessionDigest','dshConfigDigest',
  'coordinatorProvider','coordinatorModel','executable','executableDigest','executableVersion','model','configurationDigest',
  'coverageDigest','argvDigest','allocationDigest','implementationDigest','issuedAt','expiresAt','economicEvidence',
  'policyAdopted','resourceAuthorized','nativeRoute','noTools','retentionApproved','noMaterialConflict','residualRiskAuthorized',
  'allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized','responseCompatibilityVerified',
  'responseEvidenceDigest','policyDigest','attestationsDigest'];
const bundleKeys=['approval','configuration','controllerOptions','plannedRequest','expectedDshContext','requestId'];

export function validateDailyBundle(bundle:any,policy:DailyPolicy,context:any,now=Date.now()){
  const p=validateDailyPolicy(policy,now).policy,a=bundle?.approval;
  if(!exact(bundle,bundleKeys)||!exact(a,approvalKeys)||a.version!==1||a.mode!=='daily'||!hex(a.resourceDigest)||!hex(a.grantDigest)||
    !hex(a.inputDigest)||!hex(a.sessionDigest)||!hex(a.dshConfigDigest)||!hex(a.configurationDigest)||!hex(a.coverageDigest)||
    !hex(a.argvDigest)||!hex(a.allocationDigest)||!hex(a.implementationDigest)||!hex(a.responseEvidenceDigest)||!hex(a.policyDigest)||!hex(a.attestationsDigest)||
    !text(a.grantId,1,256)||!text(a.taskId,1,256)||!text(a.coordinatorProvider,1,256)||!text(a.coordinatorModel,1,256)||
    typeof a.executable!=='string'||!hex(a.executableDigest)||a.executableVersion!=='2.1.334'||typeof a.model!=='string'||
    !Number.isSafeInteger(a.issuedAt)||!Number.isSafeInteger(a.expiresAt)||a.issuedAt>now||now>=a.expiresAt||a.expiresAt-a.issuedAt>60000||
    a.resourceDigest!==p.resourceDigest||a.policyDigest!==sha(canonical(p))||a.executable!==p.executable||a.executableDigest!==p.executableDigest||
    a.model!==p.model||a.coordinatorProvider!==p.coordinatorProvider||a.coordinatorModel!==p.coordinatorModel||
    a.responseCompatibilityVerified!==true||a.responseEvidenceDigest!==p.responseCompatibility.resultDigest||
    a.attestationsDigest!==sha(canonical(p.attestations))||canonical(a.economicEvidence)!==canonical(p.economicEvidence)||
    !['policyAdopted','resourceAuthorized','nativeRoute','noTools','retentionApproved','noMaterialConflict','residualRiskAuthorized',
      'allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized'].every(k=>a[k]===true))throw Error('daily approval denied');
  if(!context||typeof context.sessionId!=='string'||typeof context.config!=='string'||canonical(context.expected)!==context.config||
    context.selection?.provider!==p.coordinatorProvider||context.selection?.model!==p.coordinatorModel||
    a.sessionDigest!==sha(context.sessionId)||a.dshConfigDigest!==sha(context.config))throw Error('daily approval denied');
  const o=bundle.controllerOptions;
  if(!exact(o,['host','grant','capability','budget','inputs'])||!o.host||!o.grant||!o.capability||!o.budget||!o.inputs)throw Error('daily approval denied');
  validateGrant(o.grant);validateCapability(o.capability);validateBudget(o.budget);validateRequest(bundle.plannedRequest);
  if(digest(o.grant)!==a.grantDigest||o.grant.id!==a.grantId||o.host.taskId!==a.taskId||o.host.resourceId!==a.resourceDigest||
    o.host.provider!=='official-claude-code'||o.host.adapterVersion!=='official-cli-2.1.334'||o.host.classification!=='public-safe'||
    manualInputDigest(o,bundle.plannedRequest)!==a.inputDigest||a.implementationDigest!==implementationDigest()||
    sha(JSON.stringify(manualArgv(a.model)))!==a.argvDigest||sha(canonical(bundle.configuration))!==a.configurationDigest)throw Error('daily approval denied');
  return Object.freeze({approval:a,policy:p,context});
}
