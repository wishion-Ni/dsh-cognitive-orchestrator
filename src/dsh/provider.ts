
import {randomUUID} from 'node:crypto';
import {validateRequest} from '../contracts.ts';
import {OfflineController} from '../run.ts';

// This integration is synthetic-only. The factory is trusted host-side code,
// never a model tool argument or a source of real credentials.
export function createDcoProvider(createController) {
  if(typeof createController!=='function')throw Error('trusted synthetic controller factory required');
  const metrics={starts:0,controllers:0,disposed:0};
  let controller;
  const provider={
    name:'dco',
    capabilities:Object.freeze({agentOptions:false,agentPreset:false,outputSchema:false,depthLimit:false}),
    inheritsParentContext:false,
    async start(request) {
      if(!request||!request.signal||request.signal.aborted)throw Error('cancelled before start');
      if(!Array.isArray(request.prompt)||request.prompt.length!==1||request.prompt[0]?.type!=='text'||typeof request.prompt[0].text!=='string')throw Error('one JSON text block required');
      const text=request.prompt[0].text;
      if(Buffer.byteLength(text,'utf8')>8192)throw Error('request too large');
      let proposal;
      try {proposal=JSON.parse(text);validateRequest(proposal);} catch {throw Error('invalid delegation request');}
      metrics.starts++;
      if(!controller) {
        const candidate=createController();
        if(!(candidate instanceof OfflineController))throw Error('synthetic OfflineController required');
        controller=candidate;metrics.controllers++;
      }
      let pending;
      try {pending=controller.submit(proposal);} catch {throw Error('delegation denied');}
      const ownAttempt=controller.snapshot().events.findLast(e=>e.type==='dispatch_intent')?.attemptId;
      const isOwnAttempt=()=>{const state=controller.snapshot();return state.inFlight&&state.events.findLast(e=>e.type==='dispatch_intent')?.attemptId===ownAttempt;};
      let settled=false,disposePromise;
      const onAbort=()=>{if(isOwnAttempt())controller.cancel();};
      request.signal.addEventListener('abort',onAbort,{once:true});
      if(request.signal.aborted)onAbort();
      const result=Promise.resolve(pending).then(value=>{
        settled=true;
        if(value.status==='completed')return {output:[{type:'text',text:JSON.stringify({status:'completed',logicalId:value.logicalId,attemptId:value.attemptId,manifest:value.manifest})}],stopReason:'completed'};
        if(['cancelled','revoked','timeout'].includes(value.status))return {output:[],stopReason:'aborted'};
        return {output:[],diagnostic:'Synthetic delegation did not produce a verified candidate.',stopReason:'error'};
      }).finally(()=>request.signal.removeEventListener('abort',onAbort));
      return {
        id:'dco-mock-'+randomUUID(),result,
        dispose() {
          if(!disposePromise)disposePromise=(async()=>{
            if(!settled)onAbort();
            await result;
            if(isOwnAttempt())throw Error('synthetic execution quiescence unknown');
            metrics.disposed++;
          })();
          return disposePromise;
        },
      };
    },
  };
  return {provider,metrics};
}

// Cordis applies this plugin only with the host-injected factory; no real backend.
export function createDcoProviderPlugin(createController) {
  const owned=createDcoProvider(createController);
  const apply=ctx=>ctx.subagents.registerProvider(owned.provider);
  apply.inject=['subagents'];
  return {apply,provider:owned.provider,metrics:owned.metrics};
}
