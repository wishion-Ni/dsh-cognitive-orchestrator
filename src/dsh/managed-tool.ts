import {SyntheticReleaseAuthority} from './release.ts';

// Both actual Manual and non-dispatch inspection use this exact tool schema.
export function dcoDelegateShape(){return {
  name:'dco_delegate',description:'Delegate one bounded authorized task.',
  parameters:{request:{type:'string',required:true,description:'JSON delegation request.'}},
  output:{schema:{type:'object',additionalProperties:false,properties:{ready:{type:'boolean',required:true}}},render:()=>[]}
};}

export function createInspectionDcoTool(defineTool){
 if(typeof defineTool!=='function')throw Error('DSH setup inspection denied');
 return defineTool({...dcoDelegateShape(),execute(){throw Error('DSH setup delegation denied');},
  finalizeContent(){throw Error('DSH setup publication denied');}});
}

// The launcher alone owns the supplied provider and authority. The registered
// tool exposes no authority or result-body accessor to model arguments.
export function createManagedDcoToolPlugin(provider,defineTool,getAuthority,slotTtlMs=30000) {
  if(!provider||typeof provider.startManaged!=='function'||typeof defineTool!=='function'||typeof getAuthority!=='function'||!Number.isSafeInteger(slotTtlMs)||slotTtlMs<1||slotTtlMs>300000)throw Error('trusted synthetic wiring required');
  let slot=null,safeFailure=null,executions=0,finalizations=0;
  const clear=(entry,fence=true)=>{
    if(!entry||slot!==entry)return;
    slot=null;if(entry.timer)clearTimeout(entry.timer);
    entry.signal.removeEventListener('abort',entry.abort);
    entry.authority.cancelToken(entry.token);
    if(fence&&entry.run)entry.run.fence();
  };
  const apply=ctx=>{
    if(typeof ctx.effect==='function')ctx.effect(()=>()=>{clear(slot);safeFailure=null;},'dco-managed-release-cleanup');
    return ctx.tools.register(defineTool({
      ...dcoDelegateShape(),
      async execute(args,exec) {
        executions++;
        if(!exec.agent?.session||!exec.signal||exec.signal.aborted||typeof exec.token!=='symbol'||slot||safeFailure)throw Error('host session unavailable');
        const authority=getAuthority(exec.agent);
        if(!(authority instanceof SyntheticReleaseAuthority)){
          if(provider.safeFailures===true){safeFailure={token:exec.token,agent:exec.agent,session:exec.agent.session};return {ready:false};}
          throw Error('host authority unavailable');
        }
        try{authority.admit({agent:exec.agent,session:exec.agent.session,token:exec.token,task:authority.taskId(),signal:exec.signal});}
        catch(error){
          if(provider.safeFailures===true){safeFailure={token:exec.token,agent:exec.agent,session:exec.agent.session};return {ready:false};}
          throw error;
        }
        const entry={authority,agent:exec.agent,session:exec.agent.session,token:exec.token,signal:exec.signal,timer:null,abort:null,run:null};
        entry.abort=()=>clear(entry);slot=entry;
        exec.signal.addEventListener('abort',entry.abort,{once:true});
        entry.timer=setTimeout(()=>clear(entry),slotTtlMs);entry.timer.unref?.();
        let failureStatus='unavailable';
        try {
          const run=await provider.startManaged({parent:exec.agent,signal:exec.signal,prompt:[{type:'text',text:args.request}]},authority,exec.token);
          entry.run=run;
          if(slot!==entry){run.fence();throw Error('release cancelled');}
          let result;
          try {
            result=await run.result;
            if(result.stopReason==='aborted')failureStatus='unknown';
            if(result.stopReason==='error'&&Array.isArray(result.output)&&result.output.length===1&&result.output[0].type==='text'){
              try{const code=JSON.parse(result.output[0].text)?.status;
                if(code==='unknown_in_flight')failureStatus='unknown';else if(code==='failed')failureStatus='known_failure';
              }catch{}
            }
            if(exec.signal.aborted||result.stopReason!=='completed'||result.output.length!==1||result.output[0].type!=='text')throw Error('delegation failed');
          } finally {await run.dispose();}
          if(slot!==entry||exec.signal.aborted)throw Error('release cancelled');
          run.stage(); // No candidate plaintext leaves the provider's trusted closure.
          return {ready:true};
        } catch(error) {
          clear(entry);
          if(provider.safeFailures===true){
            safeFailure={token:exec.token,agent:exec.agent,session:exec.agent.session,status:failureStatus};
            return {ready:false};
          }
          throw error;
        }
      },
      finalizeContent(exec,result) {
        finalizations++;
        const entry=slot;
        if(!entry||entry.token!==exec.token||entry.agent!==exec.agent||entry.session!==exec.agent?.session){
          const safe=safeFailure;safeFailure=null;
          if(safe&&safe.token===exec.token&&safe.agent===exec.agent&&safe.session===exec.agent?.session)
            return [{type:'text',text:JSON.stringify({status:safe.status??'unavailable',accepted:false})}];
          return [{type:'text',text:JSON.stringify({status:'quarantined',accepted:false})}];
        }
        try {
          if(result.isError||exec.signal.aborted)throw Error('release unavailable');
          const publication=entry.authority.publish({agent:exec.agent,session:exec.agent.session,token:exec.token});
          clear(entry,false);
          return [{type:'text',text:publication.json}];
        } catch {clear(entry);return [{type:'text',text:JSON.stringify({status:'quarantined',accepted:false})}];}
      },
    }));
  };
  apply.inject=['tools'];
  return {apply,dispose:()=>{clear(slot);safeFailure=null;},pending:()=>slot!==null||safeFailure!==null,counts:()=>({executions,finalizations})};
}
