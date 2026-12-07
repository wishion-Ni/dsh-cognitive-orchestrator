import {OfflineController} from '../run.ts';
import {digest} from '../contracts.ts';
import {createDcoProvider} from './provider.ts';
import {createManagedDcoToolPlugin} from './managed-tool.ts';
import {SyntheticReleaseAuthority} from './release.ts';
import {createOfficialManualBackend,officialBackendBinding} from '../providers/manual-backend.ts';

// Trusted application host only. This is not a model-facing RPC. It creates
// one existing dco_delegate tool and never registers a directly callable
// provider. The official backend denies before host access while disabled.
export function createManualDshComponents(options:any,defineTool:any){
 const backend=createOfficialManualBackend(),approved=officialBackendBinding(backend);
 if(!options||typeof defineTool!=='function'||digest(options.grant)!==approved.grantDigest||
   options.grant?.id!==approved.grantId||options.host?.taskId!==approved.taskId||
   options.host?.resourceId!==approved.resourceDigest)throw Error('manual host scope denied');
 const owned=createDcoProvider(()=>new OfflineController({...options,trustedBackend:backend}),{safeFailures:true});
 let authority:any,agent:any;
 const managed=createManagedDcoToolPlugin(owned.toolProvider,defineTool,(a:any)=>a===agent?authority:undefined);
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
   now:()=>Date.now(),releaseExpires:expiry,executionExpires:expiry,classification:'public-safe',expectedBinding,
   allowedTargets:['session-history','result-observer','coordinator'],trustedBackend:backend});
  agent=a;owned.bindParent(a);owned.bindManagedAuthority(authority);
 }
 return Object.freeze({apply:managed.apply,bindAgent,dispose(){managed.dispose();authority?.dispose();}});
}
