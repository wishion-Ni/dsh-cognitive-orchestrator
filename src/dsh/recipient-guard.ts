import {createHash} from 'node:crypto';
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

export function parseProfileInspection(output:string){
 if(typeof output!=='string'||Buffer.byteLength(output,'utf8')>65536)throw Error('profile inspection unavailable');
 const markers=output.split(/\r?\n/).filter(line=>line.startsWith('DCO_PROFILE_CONTEXT '));
 if(markers.length!==1)throw Error('profile inspection unavailable');
 const encoded=markers[0].slice('DCO_PROFILE_CONTEXT '.length);
 if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))throw Error('profile inspection unavailable');
 const raw=Buffer.from(encoded,'base64').toString('utf8'),context=JSON.parse(raw);
 if(JSON.stringify(context)!==raw)throw Error('profile inspection unavailable');
 return Object.freeze({context,digest:createHash('sha256').update(raw,'utf8').digest('hex')});
}
