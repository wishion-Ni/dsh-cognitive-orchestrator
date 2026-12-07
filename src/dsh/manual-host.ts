import {OfflineController} from '../run.ts';
import {digest} from '../contracts.ts';
import {createDcoProvider} from './provider.ts';
import {createManagedDcoToolPlugin} from './managed-tool.ts';
import {SyntheticReleaseAuthority} from './release.ts';
import {installRecipientGuard} from './recipient-guard.ts';
import {createOfficialManualBackend,officialBackendBinding} from '../providers/manual-backend.ts';
import {MANUAL_PUBLICATION_TTL_MS} from '../providers/manual-process.ts';
import {isInertManualBackend} from '../providers/manual-inert.ts';

// Shared trusted host composition; only branded backends reach it. The
// separately exported inert issuer below exists solely under the test guard.
function wire(options:any,defineTool:any,backend:any,approved:any,inert:boolean){
 if(!options||typeof defineTool!=='function'||digest(options.grant)!==approved.grantDigest||
   options.grant?.id!==approved.grantId||options.host?.taskId!==approved.taskId||
   options.host?.resourceId!==approved.resourceDigest)throw Error('manual host scope denied');
 const owned=createDcoProvider(()=>new OfflineController({...options,...(inert?{}:{clock:()=>Date.now()}),trustedBackend:backend}),{safeFailures:true});
 let authority:any,agent:any,recipientGuard:any;
 const managed=createManagedDcoToolPlugin(owned.toolProvider,defineTool,(a:any)=>a===agent?authority:undefined,inert?30000:MANUAL_PUBLICATION_TTL_MS);
 function bindAgent(a:any,readCwd:(s:any)=>string,readConfig:()=>string){
  if(agent||!a?.session||typeof readCwd!=='function'||typeof readConfig!=='function')throw Error('manual session denied');
  const session=a.session,cwd=readCwd(session),config=readConfig();
  const host=options.host,grant=options.grant;
  const expectedBinding={taskId:host.taskId,resourceId:host.resourceId,provider:host.provider,adapterVersion:host.adapterVersion,
   purpose:host.purpose,audience:host.audience,classification:host.classification,grantId:grant.id,baseline:host.baseline,
   inputHashes:grant.inputHashes,generation:0};
  const expiry=Math.min(approved.expiresAt,Date.parse(grant.expiresAt),Date.parse(grant.verification.validUntil),
   Date.parse(options.capability.validUntil),Date.parse(options.budget.deadline));
  authority=new SyntheticReleaseAuthority({agent:a,session,task:host.taskId,
   route:{provider:approved.coordinatorProvider,model:approved.coordinatorModel},cwd,config,readCwd,readConfig,
   now:inert?options.clock:()=>Date.now(),releaseExpires:expiry,executionExpires:expiry,classification:host.classification,expectedBinding,
   allowedTargets:['session-history','result-observer','coordinator'],pendingTtlMs:inert?30000:65000,...(inert?{}:{trustedBackend:backend})});
  agent=a;owned.bindParent(a);owned.bindManagedAuthority(authority);
 }
 const apply=(ctx:any)=>{recipientGuard=installRecipientGuard(ctx,()=>({agent,session:agent?.session,authority}));return managed.apply(ctx);};
 apply.inject=['tools','llm'];
 const api:any={apply,bindAgent,dispose(){managed.dispose();authority?.dispose();}};
 if(inert)Object.assign(api,{fixtureAuthority:()=>authority,fixtureCounts:()=>({recipientChecks:recipientGuard?.checks()??0,
  calls:backend.invocations,managed:managed.counts(),pending:managed.pending()})});
 return Object.freeze(api);
}
// This trusted host function is not model-facing and creates no direct registry
// provider. The real issuer denies before private paths while interlock is off.
export function createManualDshComponents(options:any,defineTool:any){
 const backend=createOfficialManualBackend(),approved=officialBackendBinding(backend);
 return wire(options,defineTool,backend,approved,false);
}
export function createInertManualDshComponents(options:any,defineTool:any,backend:any){
 if(!(globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild||!process.versions.electron||!isInertManualBackend(backend))throw Error('inert host denied');
 const host=options.host,grant=options.grant;
 return wire(options,defineTool,backend,{grantDigest:digest(grant),grantId:grant.id,taskId:host.taskId,resourceDigest:host.resourceId,
  coordinatorProvider:'dco-scripted',coordinatorModel:'synthetic',expiresAt:Date.parse(grant.expiresAt)},true);
}
