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
  'policyAdopted','resourceAuthorized','nativeRoute','configurationReviewed','noTools','retentionApproved',
  'noMaterialConflict','residualRiskAuthorized','allocationAuthorized','implementationReviewed','disclosureAuthorized',
]);

export const DAILY_RECIPIENT_SCOPE='caller-session-public-safe-text';
// Complex consultations need a bounded multi-minute window. The 300s approval
// covers repeated real host checks plus a 180s subprocess and publication margin.
export const DAILY_APPROVAL_WINDOW_MS=300_000;
export const DAILY_PROCESS_DEADLINE_MS=180_000;

export type DailyPolicy={
  version:2;mode:'daily';resourceDigest:string;nativeRoute:'native_team_subscription';provider:'official-claude-code';
  adapterVersion:'official-cli-2.1.334';executable:string;executableDigest:string;executableVersion:'2.1.334';
  model:string;coordinatorProvider:string;coordinatorModel:string;classification:'public-safe';
  argvDigest:string;environmentDigest:string;configuration:any;configurationDigest:string;coverageDigest:string;
  economicEvidence:any;responseCompatibility:any;implementationDigest:string;
  implementationReview:{referenceDigest:string;observedAt:number};implementationReviewDigest:string;
  recipientScope:typeof DAILY_RECIPIENT_SCOPE;toolScope:'none';fileInputs:false;ownerDomain:'personal'|'organization';scopes:string[];baseline:string;
  inputDigest:string;sessionDigest:string;dshConfigDigest:string;resourceAuthorized:true;residualRiskAuthorized:true;
  disclosureAuthorized:true;noTools:true;cooperativeAuthorized:boolean;attestations:any[];issuedAt:number;expiresAt:number;
};

const policyKeys=['version','mode','resourceDigest','nativeRoute','provider','adapterVersion','executable','executableDigest',
  'executableVersion','model','coordinatorProvider','coordinatorModel','classification','argvDigest','environmentDigest','configuration','configurationDigest','coverageDigest',
  'economicEvidence','responseCompatibility','implementationDigest','implementationReview','implementationReviewDigest',
  'recipientScope','toolScope','fileInputs','ownerDomain',
  'scopes','baseline','inputDigest','sessionDigest','dshConfigDigest','resourceAuthorized','residualRiskAuthorized',
  'disclosureAuthorized','noTools','cooperativeAuthorized','attestations','issuedAt','expiresAt'];
const responseKeys=['verified','resultDigest','observedAt','executableDigest','resourceDigest','state','scope'];
const attestationKeys=['kind','summary','referenceDigest','observedAt'];
const configurationKeys=['version','entries','externalSources'];
const reviewKeys=['referenceDigest','observedAt'];

export function validateDailyPolicy(value:any,now=Date.now(),options:{historical?:boolean}={}){
  const historical=options.historical===true;
  const legacyKeys=policyKeys.filter(key=>key!=='cooperativeAuthorized');
  const keysMatch=exact(value,policyKeys)||(historical&&exact(value,legacyKeys));
  const configurationDigestMatches=exact(value?.configuration,configurationKeys)&&
    (sha(JSON.stringify(value.configuration))===value?.configurationDigest||
      (historical&&sha(canonical(value.configuration))===value?.configurationDigest));
  if(!keysMatch||value.version!==2||value.mode!=='daily'||!hex(value.resourceDigest)||
    value.nativeRoute!=='native_team_subscription'||value.provider!=='official-claude-code'||
    value.adapterVersion!=='official-cli-2.1.334'||typeof value.executable!=='string'||!isAbsolute(value.executable)||
    !hex(value.executableDigest)||value.executableVersion!=='2.1.334'||typeof value.model!=='string'||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value.model)||!text(value.coordinatorProvider,1,256)||
    !text(value.coordinatorModel,1,256)||value.classification!=='public-safe'||!hex(value.argvDigest)||
    sha(JSON.stringify(manualArgv(value.model)))!==value.argvDigest||!hex(value.environmentDigest)||
    !exact(value.configuration,configurationKeys)||value.configuration.version!==1||!Array.isArray(value.configuration.entries)||
    value.configuration.entries.length<1||value.configuration.entries.length>64||!Array.isArray(value.configuration.externalSources)||
    value.configuration.externalSources.length!==2||value.configuration.externalSources.some((s:any)=>!s||!hex(s.evidenceDigest)||s.evidenceDigest!==value.coverageDigest)||
    !hex(value.configurationDigest)||!configurationDigestMatches||!hex(value.coverageDigest)||
    !hex(value.implementationDigest)||(!historical&&value.implementationDigest!==implementationDigest())||
    !exact(value.implementationReview,reviewKeys)||!hex(value.implementationReview.referenceDigest)||
    !Number.isSafeInteger(value.implementationReview.observedAt)||value.implementationReview.observedAt<1||
    !hex(value.implementationReviewDigest)||
    value.implementationReviewDigest!==sha(canonical({implementationDigest:value.implementationDigest,
      referenceDigest:value.implementationReview.referenceDigest,observedAt:value.implementationReview.observedAt}))||
    value.recipientScope!==DAILY_RECIPIENT_SCOPE||value.toolScope!=='none'||value.fileInputs!==false||
    !['personal','organization'].includes(value.ownerDomain)||!Array.isArray(value.scopes)||value.scopes.length!==0||
    !text(value.baseline,1,128)||!hex(value.inputDigest)||!hex(value.sessionDigest)||!hex(value.dshConfigDigest)||
    value.resourceAuthorized!==true||value.residualRiskAuthorized!==true||value.disclosureAuthorized!==true||value.noTools!==true||
    (!historical&&typeof value.cooperativeAuthorized!=='boolean')||
    (historical&&value.cooperativeAuthorized!==undefined&&typeof value.cooperativeAuthorized!=='boolean')||
    !Number.isSafeInteger(value.issuedAt)||!Number.isSafeInteger(value.expiresAt)||value.expiresAt<=value.issuedAt||
    (!historical&&(value.issuedAt>now||now>=value.expiresAt))||value.expiresAt-value.issuedAt>3600000)throw Error('daily policy denied');
  const r=value.responseCompatibility;
  if(!exact(r,responseKeys)||r.verified!==true||r.state!=='current'||r.scope!=='ordinary_public_safe_p0'||
    !hex(r.resultDigest)||!hex(r.executableDigest)||!hex(r.resourceDigest)||r.executableDigest!==value.executableDigest||
    r.resourceDigest!==value.resourceDigest||!Number.isSafeInteger(r.observedAt)||r.observedAt<1||r.observedAt>value.issuedAt)
    throw Error('daily policy denied');
  validateEconomicEvidence(value.economicEvidence,value,options.historical===true?value.issuedAt:now);
  if(!Array.isArray(value.attestations)||value.attestations.length!==DAILY_ATTESTATION_KINDS.length)throw Error('daily policy denied');
  const seen=new Set<string>();
  for(const a of value.attestations){
    if(!exact(a,attestationKeys)||!DAILY_ATTESTATION_KINDS.includes(a.kind)||seen.has(a.kind)||!text(a.summary,24,2048)||
      !hex(a.referenceDigest)||!Number.isSafeInteger(a.observedAt)||a.observedAt<1||a.observedAt>value.issuedAt)throw Error('daily policy denied');
    if(a.kind==='implementationReviewed'&&(a.referenceDigest!==value.implementationReview.referenceDigest||
      a.observedAt!==value.implementationReview.observedAt))throw Error('daily policy denied');
    seen.add(a.kind);
  }
  if(seen.size!==DAILY_ATTESTATION_KINDS.length)throw Error('daily policy denied');
  return Object.freeze({policy:Object.freeze(structuredClone(value)),policyDigest:sha(canonical(value))});
}

export function dailyPolicyTemplate(now=Date.now()){
  return {
    version:2,mode:'daily',resourceDigest:'',nativeRoute:'native_team_subscription',provider:'official-claude-code',
    adapterVersion:'official-cli-2.1.334',executable:'',executableDigest:'',executableVersion:'2.1.334',
    model:'claude-sonnet-4-6',coordinatorProvider:'deepseek-account',coordinatorModel:'deepseek-flash',classification:'public-safe',
    argvDigest:'',environmentDigest:'',
    configuration:{version:1,entries:[],externalSources:[
      {kind:'windows-registry',assertion:'operator-attested',evidenceDigest:'',observedAt:null,applicableAt:null},
      {kind:'server-managed',assertion:'official_client_observed',evidenceDigest:'',observedAt:null,applicableAt:null,
        resourceDigest:'',route:'native_team_subscription',executableDigest:'',executableVersion:'2.1.334',environmentDigest:'',
        diagnostic:'claude_doctor',remoteStatus:'unknown',organizationPolicy:'not_reported',reportDigest:'',provenanceDigest:'',observationDigest:'',limitations:'',
        hookCoverage:'unknown',destinationCoverage:'unknown',scope:'ordinary_public_safe_p0',state:'unknown',changeStatus:'unknown',compatibility:'unknown',
        inputDigest:'',recipientSessionDigest:'',recipientContextDigest:'',implementationDigest:'',argvDigest:''},
    ]},
    configurationDigest:'',coverageDigest:'',
    economicEvidence:{kind:'owner_attested_quota_stop',resourceDigest:'',route:'native_team_subscription',
      assertion:'allowance_exhaustion_stops_without_extra_charge',source:'resource_user',sourceDigest:'',confirmedAt:null,
      observedAt:null,scope:'ordinary_public_safe_p0',limitations:'',state:'unknown'},
    responseCompatibility:{verified:false,resultDigest:'',observedAt:null,executableDigest:'',resourceDigest:'',state:'unknown',scope:'ordinary_public_safe_p0'},
    implementationDigest:'',implementationReview:{referenceDigest:'',observedAt:null},implementationReviewDigest:'',
    recipientScope:DAILY_RECIPIENT_SCOPE,toolScope:'none',fileInputs:false,ownerDomain:'personal',scopes:[],
    baseline:'e4bf60fd5ff8ad93a4b2c02d2c72dce53027ad18',inputDigest:'',sessionDigest:'',dshConfigDigest:'',
    resourceAuthorized:false,residualRiskAuthorized:false,disclosureAuthorized:false,noTools:false,cooperativeAuthorized:false,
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
  const retention=['sessionPersistence','sessionQuery','sessionProjections','storage','attachments'].map(name=>{
    try{return [name,!!ctx.get(name)];}catch{return [name,false];}
  });
  const expected=structuredClone({selection,tools,providers,retention});
  return Object.freeze({sessionId:agent.session.id,cwd,selection,tools,providers,retention,expected,config:canonical(expected)});
}

export type DailyRequestInput={task:string;mode:'consult'|'review'|'solve'|'critique'|'investigate'};
export type DailyEvidence={humanAuthorized:boolean;currentApplicable:boolean;responseObserved:boolean;routeMatched:boolean;
  implementationReviewed:boolean;noTools:boolean};

export function buildDailyBundle(policy:DailyPolicy,input:DailyRequestInput,context:any,evidence:DailyEvidence,now=Date.now()){
  const p=validateDailyPolicy(policy,now).policy;
  if(!input||typeof input.task!=='string'||!input.task.trim()||!input.task.isWellFormed()||
    Buffer.byteLength(input.task,'utf8')>8192||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(input.task))throw Error('daily task denied');
  if(!['consult','review','solve','critique','investigate'].includes(input.mode))throw Error('daily mode denied');
  if(!context||typeof context.sessionId!=='string'||typeof context.config!=='string'||typeof context.cwd!=='string'||
    !context.expected||canonical(context.expected)!==context.config||
    context.selection?.provider!==p.coordinatorProvider||context.selection?.model!==p.coordinatorModel)throw Error('daily context denied');
  if(!evidence||evidence.humanAuthorized!==true||evidence.currentApplicable!==true||evidence.responseObserved!==true||
    evidence.routeMatched!==true||evidence.implementationReviewed!==true||evidence.noTools!==true)throw Error('daily authorization denied');
  const has=(kind:string)=>p.attestations.some((a:any)=>a.kind===kind);
  const flags={policyAdopted:true,resourceAuthorized:p.resourceAuthorized&&has('resourceAuthorized'),
    nativeRoute:evidence.routeMatched&&has('nativeRoute'),configurationReviewed:has('configurationReviewed'),
    noTools:p.noTools&&evidence.noTools&&has('noTools'),retentionApproved:has('retentionApproved'),
    noMaterialConflict:evidence.currentApplicable&&has('noMaterialConflict'),
    residualRiskAuthorized:p.residualRiskAuthorized&&has('residualRiskAuthorized'),
    allocationAuthorized:evidence.humanAuthorized&&evidence.currentApplicable&&has('allocationAuthorized'),
    manualApproved:evidence.humanAuthorized,
    implementationReviewed:evidence.implementationReviewed&&p.implementationDigest===implementationDigest()&&has('implementationReviewed'),
    disclosureAuthorized:p.disclosureAuthorized&&p.recipientScope===DAILY_RECIPIENT_SCOPE&&has('disclosureAuthorized'),
    responseCompatibilityVerified:evidence.responseObserved};
  if(Object.values(flags).some(v=>v!==true))throw Error('daily authorization denied');
  const taskId='daily-'+randomUUID(),grantId='daily-grant-'+randomUUID(),requestId='daily-request-'+randomUUID();
  const request=structuredClone({mode:input.mode,objective:input.task.slice(0,240),bottleneck:input.task,
    facts:[],inputRefs:[],requestedScope:[],acceptanceCriteria:['Return a bounded finding with assumptions and uncertainty.']});
  validateRequest(request);
  const issuedAt=now,expiresAt=Math.min(p.expiresAt,now+DAILY_APPROVAL_WINDOW_MS);
  const host={taskId,baseline:p.baseline,resourceId:p.resourceDigest,provider:p.provider,adapterVersion:p.adapterVersion,
    purpose:'daily-consultation',audience:'private-host',classification:p.classification,depth:0,implementer:'deepseek'};
  const grant={id:grantId,taskId,resourceId:p.resourceDigest,ownerDomain:p.ownerDomain,purpose:host.purpose,
    provider:p.provider,adapterVersion:p.adapterVersion,audience:host.audience,classification:'public-safe',scopes:[],
    inputHashes:{},expiresAt:new Date(expiresAt).toISOString(),revoked:false,
    verification:{source:'daily-policy',checkedAt:new Date(p.issuedAt).toISOString(),validUntil:new Date(p.expiresAt).toISOString(),
      entitlement:'verified',auth:'verified',billing:'verified',organizationAuthorized:p.ownerDomain==='organization'?'verified':'not_applicable'}};
  const capability={provider:p.provider,adapterVersion:p.adapterVersion,evidence:'daily-policy',
    checkedAt:new Date(p.issuedAt).toISOString(),validUntil:new Date(p.expiresAt).toISOString(),mockOnly:false,scopes:[],disclosure:'verified'};
  const budget={maxDelegations:1,maxAttempts:1,maxDepth:0,maxContextBytes:32768,
    deadline:new Date(issuedAt+DAILY_APPROVAL_WINDOW_MS).toISOString(),reviewReserve:0};
  const argv=manualArgv(p.model),argvDigest=sha(JSON.stringify(argv));
  const controllerOptions={host,grant,capability,budget,inputs:{}};
  const inputDigest=manualInputDigest(controllerOptions,request);
  const sessionDigest=sha(context.sessionId),dshConfigDigest=sha(context.config);
  const expectedDshContext=context.expected;
  const configuration=structuredClone(p.configuration);
  const official=configuration.externalSources.find((s:any)=>s.kind==='server-managed');
  official.inputDigest=inputDigest;official.recipientSessionDigest=sessionDigest;official.recipientContextDigest=dshConfigDigest;
  const configurationDigest=sha(JSON.stringify(configuration)),impl=implementationDigest();
  const applicabilityBinding={policyDigest:sha(canonical(p)),policyConfigurationDigest:p.configurationDigest,
    stable:{inputDigest:p.inputDigest,sessionDigest:p.sessionDigest,dshConfigDigest:p.dshConfigDigest},
    actual:{inputDigest,sessionDigest,dshConfigDigest},implementationDigest:impl,
    implementationReviewDigest:p.implementationReviewDigest,environmentDigest:p.environmentDigest,
    configurationDigest,argvDigest,recipientScope:p.recipientScope,toolScope:p.toolScope,fileInputs:p.fileInputs};
  const approval={version:2,mode:'daily',resourceDigest:p.resourceDigest,grantDigest:digest(grant),grantId,taskId,
    inputDigest,sessionDigest,dshConfigDigest,coordinatorProvider:p.coordinatorProvider,coordinatorModel:p.coordinatorModel,
    executable:p.executable,executableDigest:p.executableDigest,executableVersion:p.executableVersion,model:p.model,
    configurationDigest,policyConfigurationDigest:p.configurationDigest,coverageDigest:p.coverageDigest,argvDigest,allocationDigest:sha(canonical({grantId,requestId})),
    implementationDigest:impl,implementationReviewDigest:p.implementationReviewDigest,environmentDigest:p.environmentDigest,issuedAt,expiresAt,
    economicEvidence:structuredClone(p.economicEvidence),...flags,responseEvidenceDigest:p.responseCompatibility.resultDigest,
    policyDigest:sha(canonical(p)),attestationsDigest:sha(canonical(p.attestations)),recipientScope:p.recipientScope,
    toolScope:p.toolScope,fileInputs:p.fileInputs,applicabilityBindingDigest:sha(canonical(applicabilityBinding))};
  const bundle={approval,configuration,controllerOptions,plannedRequest:request,expectedDshContext,requestId};
  return Object.freeze({bundle:Object.freeze(bundle),policyDigest:approval.policyDigest,scopeDigest:sha(canonical(approval))});
}

const approvalKeys=['version','mode','resourceDigest','grantDigest','grantId','taskId','inputDigest','sessionDigest','dshConfigDigest',
  'coordinatorProvider','coordinatorModel','executable','executableDigest','executableVersion','model','configurationDigest',
  'coverageDigest','policyConfigurationDigest','argvDigest','allocationDigest','implementationDigest','implementationReviewDigest','environmentDigest','issuedAt','expiresAt','economicEvidence','applicabilityBindingDigest',
  'policyAdopted','resourceAuthorized','nativeRoute','configurationReviewed','noTools','retentionApproved','noMaterialConflict',
  'residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized',
  'responseCompatibilityVerified','responseEvidenceDigest','policyDigest','attestationsDigest','recipientScope','toolScope','fileInputs'];
const bundleKeys=['approval','configuration','controllerOptions','plannedRequest','expectedDshContext','requestId'];

export function validateDailyBundle(bundle:any,policy:DailyPolicy,context:any,now=Date.now()){
  const p=validateDailyPolicy(policy,now).policy,a=bundle?.approval;
  if(!exact(bundle,bundleKeys)||!exact(a,approvalKeys)||a.version!==2||a.mode!=='daily'||!hex(a.resourceDigest)||!hex(a.grantDigest)||
    !hex(a.inputDigest)||!hex(a.sessionDigest)||!hex(a.dshConfigDigest)||!hex(a.configurationDigest)||!hex(a.coverageDigest)||
    !hex(a.argvDigest)||!hex(a.allocationDigest)||!hex(a.implementationDigest)||!hex(a.implementationReviewDigest)||!hex(a.environmentDigest)||!hex(a.responseEvidenceDigest)||!hex(a.applicabilityBindingDigest)||
    !hex(a.policyDigest)||!hex(a.attestationsDigest)||!text(a.grantId,1,256)||!text(a.taskId,1,256)||
    !text(a.coordinatorProvider,1,256)||!text(a.coordinatorModel,1,256)||typeof a.executable!=='string'||!hex(a.executableDigest)||
    a.executableVersion!=='2.1.334'||typeof a.model!=='string'||!Number.isSafeInteger(a.issuedAt)||!Number.isSafeInteger(a.expiresAt)||
    a.issuedAt>now||now>=a.expiresAt||a.expiresAt-a.issuedAt>DAILY_APPROVAL_WINDOW_MS||a.resourceDigest!==p.resourceDigest||
    a.policyDigest!==sha(canonical(p))||a.executable!==p.executable||a.executableDigest!==p.executableDigest||a.model!==p.model||
    a.coordinatorProvider!==p.coordinatorProvider||a.coordinatorModel!==p.coordinatorModel||a.environmentDigest!==p.environmentDigest||
    a.policyConfigurationDigest!==p.configurationDigest||a.coverageDigest!==p.coverageDigest||a.implementationDigest!==p.implementationDigest||
    a.implementationReviewDigest!==p.implementationReviewDigest||
    a.recipientScope!==p.recipientScope||a.toolScope!=='none'||a.fileInputs!==false||
    a.responseCompatibilityVerified!==true||a.responseEvidenceDigest!==p.responseCompatibility.resultDigest||
    a.attestationsDigest!==sha(canonical(p.attestations))||canonical(a.economicEvidence)!==canonical(p.economicEvidence)||
    !['policyAdopted','resourceAuthorized','nativeRoute','configurationReviewed','noTools','retentionApproved','noMaterialConflict',
      'residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized'].every(k=>a[k]===true))throw Error('daily approval denied');
  if(!context||typeof context.sessionId!=='string'||typeof context.config!=='string'||canonical(context.expected)!==context.config||
    context.selection?.provider!==p.coordinatorProvider||context.selection?.model!==p.coordinatorModel||
    a.sessionDigest!==sha(context.sessionId)||a.dshConfigDigest!==sha(context.config))throw Error('daily approval denied');
  const applicabilityBinding={policyDigest:a.policyDigest,policyConfigurationDigest:a.policyConfigurationDigest,
    stable:{inputDigest:p.inputDigest,sessionDigest:p.sessionDigest,dshConfigDigest:p.dshConfigDigest},
    actual:{inputDigest:a.inputDigest,sessionDigest:a.sessionDigest,dshConfigDigest:a.dshConfigDigest},
    implementationDigest:a.implementationDigest,implementationReviewDigest:a.implementationReviewDigest,
    environmentDigest:a.environmentDigest,configurationDigest:a.configurationDigest,argvDigest:a.argvDigest,
    recipientScope:a.recipientScope,toolScope:a.toolScope,fileInputs:a.fileInputs};
  if(a.applicabilityBindingDigest!==sha(canonical(applicabilityBinding)))throw Error('daily approval denied');
  const o=bundle.controllerOptions;
  if(!exact(o,['host','grant','capability','budget','inputs'])||!o.host||!o.grant||!o.capability||!o.budget||!o.inputs)throw Error('daily approval denied');
  validateGrant(o.grant);validateCapability(o.capability);validateBudget(o.budget);validateRequest(bundle.plannedRequest);
  if(bundle.plannedRequest.inputRefs.length||bundle.plannedRequest.requestedScope.length||o.grant.scopes.length||o.capability.scopes.length||
    Object.keys(o.inputs).length||Object.keys(o.grant.inputHashes).length)throw Error('daily approval denied');
  const official=bundle.configuration?.externalSources?.find((s:any)=>s.kind==='server-managed');
  if(!official||official.inputDigest!==a.inputDigest||official.recipientSessionDigest!==a.sessionDigest||
    official.recipientContextDigest!==a.dshConfigDigest)throw Error('daily approval denied');
  if(digest(o.grant)!==a.grantDigest||o.grant.id!==a.grantId||o.host.taskId!==a.taskId||o.host.resourceId!==a.resourceDigest||
    o.host.provider!=='official-claude-code'||o.host.adapterVersion!=='official-cli-2.1.334'||o.host.classification!=='public-safe'||
    manualInputDigest(o,bundle.plannedRequest)!==a.inputDigest||a.implementationDigest!==implementationDigest()||
    sha(JSON.stringify(manualArgv(a.model)))!==a.argvDigest||sha(JSON.stringify(bundle.configuration))!==a.configurationDigest)throw Error('daily approval denied');
  return Object.freeze({approval:a,policy:p,context});
}
