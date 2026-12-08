import {randomUUID} from 'node:crypto';
import {validateRequest} from '../contracts.ts';
import {OfflineController} from '../run.ts';
import {SyntheticReleaseAuthority} from './release.ts';

// The parent object is bound by trusted host code, never by the model.
export function createDcoProvider(createController, options={}) {
  if(typeof createController!=='function'||!options||typeof options!=='object'||Object.keys(options).some(k=>k!=='safeFailures')||
    (options.safeFailures!==undefined&&typeof options.safeFailures!=='boolean'))throw Error('trusted controller factory required');
  const metrics={starts:0,controllers:0,disposed:0};
  let controller,parent;
  function bindParent(agent) {
    if(!agent||typeof agent!=='object'||parent)throw Error('exactly one trusted parent required');
    parent=agent;
  }
  // Only the explicitly wired thin tool receives this host-owned capability.
  // Registry callers must not obtain either a dispatch or publication handle.
  const toolProvider={
    safeFailures:options.safeFailures===true,
    name:'dco',
    capabilities:Object.freeze({agentOptions:false,agentPreset:false,outputSchema:false,depthLimit:false}),
    inheritsParentContext:false,
    async start(request) {
      if(!parent||request?.parent!==parent)throw Error('untrusted parent');
      if(!request.signal||request.signal.aborted)throw Error('cancelled before start');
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
      const own=controller.snapshot().events.findLast(e=>e.type==='dispatch_intent');
      const isOwnAttempt=()=>{const state=controller.snapshot();return state.inFlight&&state.events.findLast(e=>e.type==='dispatch_intent')?.attemptId===own?.attemptId;};
      let settled=false,disposed=false,projectable=null,disposePromise,invalidated=false;
      const onAbort=()=>{if(isOwnAttempt())controller.cancel();if(own)controller.fenceCandidate(own.logicalId,own.attemptId);};
      request.signal.addEventListener('abort',onAbort,{once:true});
      if(request.signal.aborted)onAbort();
      const result=Promise.resolve(pending).then(value=>{
        settled=true;
        if(request.signal.aborted||invalidated){onAbort();return {output:[],stopReason:'aborted'};}
        if(value.status==='completed'||value.status==='partial'){
          try {controller.checkCandidate(value.logicalId,value.attemptId);projectable={logicalId:value.logicalId,attemptId:value.attemptId};return {output:[{type:'text',text:JSON.stringify({status:value.status})}],stopReason:'completed'};}
          catch {return {output:[],diagnostic:'Candidate fenced or authorization changed.',stopReason:'error'};}
        }
        if(['cancelled','revoked','timeout'].includes(value.status))return {output:[],stopReason:'aborted'};
        return {output:[{type:'text',text:JSON.stringify({status:value.status})}],diagnostic:'Synthetic delegation did not produce a verified candidate.',stopReason:'error'};
      }).finally(()=>request.signal.removeEventListener('abort',onAbort));
      return {
        id:'dco-mock-'+randomUUID(),result,
        checkAfterDispose() {
          if(!disposed||!projectable)throw Error('candidate unavailable for publication');
          if(request.signal.aborted){onAbort();throw Error('delegation cancelled before publication');}
          return controller.checkCandidate(projectable.logicalId,projectable.attemptId);
        },
        bindingAfterDispose() {
          if(!disposed||!projectable||request.signal.aborted)throw Error('candidate binding unavailable');
          return controller.describeCandidate(projectable.logicalId,projectable.attemptId);
        },
        fenceCandidate() {
          invalidated=true;
          // Cancel only the owned in-flight attempt; fence even before a
          // projectable result exists. A newer attempt is never cancelled.
          onAbort();
          return !!own;
        },
        projectAfterDispose() {
          if(!disposed||!projectable)throw Error('candidate unavailable for publication');
          if(request.signal.aborted){onAbort();throw Error('delegation cancelled before publication');}
          return controller.projectCandidateEncoded(projectable.logicalId,projectable.attemptId).json;
        },
        dispose() {
          if(!disposePromise)disposePromise=(async()=>{
            if(!settled)onAbort();
            await result;
            if(isOwnAttempt())throw Error('synthetic execution quiescence unknown');
            metrics.disposed++;disposed=true;
          })();
          return disposePromise;
        },
      };
    },
  };
  const provider=Object.freeze({
    name:toolProvider.name,
    capabilities:toolProvider.capabilities,
    inheritsParentContext:false,
    async start(){throw Error('direct provider dispatch denied');},
  });
  // The managed DSH tool receives a status-only handle with no plaintext
  // accessor. The older host-private start() remains for offline core fixtures.
  toolProvider.startManaged=async(request,authority,token)=>{
    if(!(authority instanceof SyntheticReleaseAuthority)||typeof token!=='symbol')throw Error('managed authority unavailable');
    if(authority!==managedAuthority)throw Error('managed authority unavailable');
    authority.claimDispatch({agent:request?.parent,session:request?.parent?.session,token,signal:request?.signal});
    const run=await toolProvider.start(request);
    return Object.freeze({
      result:run.result,
      dispose:()=>run.dispose(),
      fence:()=>run.fenceCandidate(),
      stage(){
        run.checkAfterDispose();
        const json=run.projectAfterDispose(),candidate=JSON.parse(json),binding=run.bindingAfterDispose();
        return authority.stage({token,logicalId:candidate.logicalId,attemptId:candidate.attemptId,json,binding,validate:()=>run.bindingAfterDispose()});
      },
    });
  };
  let managedAuthority;
  function bindManagedAuthority(authority) {
    if(!(authority instanceof SyntheticReleaseAuthority)||!parent||managedAuthority)throw Error('trusted authority binding required');
    managedAuthority=authority;
  }
  return {provider,toolProvider,metrics,bindParent,bindManagedAuthority};
}

export function createDcoProviderPlugin(createController) {
  const owned=createDcoProvider(createController);
  const apply=ctx=>ctx.subagents.registerProvider(owned.provider);
  apply.inject=['subagents'];
  return {apply,...owned};
}

