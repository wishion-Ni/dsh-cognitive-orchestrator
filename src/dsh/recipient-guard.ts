import {SyntheticReleaseAuthority} from './release.ts';

// Attach to the real DSH llm/stream waterfall, not a provider selected by the
// model. The owning host binds a single agent/session and approved route.
export function installRecipientGuard(ctx:any,getBinding:()=>any){
 if(!ctx||typeof ctx.on!=='function'||typeof getBinding!=='function')throw Error('recipient guard unavailable');
 let checks=0;const dispose=ctx.on('llm/stream',(options:any,next:()=>any)=>{
  const b=getBinding();
  if(!b||!(b.authority instanceof SyntheticReleaseAuthority)||!b.agent||b.agent.session!==b.session||
     !options||options.sessionId!==b.session.id)throw Error('recipient identity denied');
  checks++;b.authority.checkExecution({agent:b.agent,session:b.session,provider:options.provider,model:options.model,
   purpose:'coordinator',signal:options.signal});
  return next();
 },{prepend:true});
 return Object.freeze({dispose,checks:()=>checks});
}
