// One synthetic provider is host-bound to one Agent. Native DSH owns the
// execution token and invokes finalizeContent after its asynchronous policies.
export function createDcoToolPlugin(provider,defineTool) {
  if(!provider||typeof provider.start!=='function'||typeof defineTool!=='function')throw Error('trusted host wiring required');
  const pendingPublication=new Map();
  const apply=ctx=>ctx.tools.register(defineTool({
    name:'dco_delegate',
    description:'Delegate one bounded synthetic task.',
    parameters:{request:{type:'string',required:true,description:'JSON delegation request.'}},
    output:{schema:{type:'object',additionalProperties:false,properties:{ready:{type:'boolean',required:true}}},render:()=>[]},
    async execute(args,exec) {
      if(!exec.agent||!exec.signal||exec.signal.aborted||typeof exec.token!=='symbol')throw Error('host session unavailable or cancelled');
      const run=await provider.start({parent:exec.agent,signal:exec.signal,prompt:[{type:'text',text:args.request}]});
      let result;
      try {
        result=await run.result;
        if(exec.signal.aborted)throw Error('delegation cancelled before publication');
        if(result.stopReason!=='completed')throw Error(result.diagnostic||'delegation did not complete');
        if(result.output.length!==1||result.output[0].type!=='text')throw Error('invalid synthetic result');
        if(typeof run.checkAfterDispose!=='function'||typeof run.projectAfterDispose!=='function')throw Error('publication revalidation unavailable');
      } finally {
        try {await run.dispose();} catch {
          const status=result?.output?.[0]?.text;
          if(status&&status.includes('unknown_in_flight'))throw Error('unknown_in_flight: mock execution quiescence not established');
          throw Error('mock execution quiescence not established');
        }
      }
      // Revalidate after disposal, before placing the opaque handle in the
      // executor-owned token slot; no model-visible result text exists yet.
      run.checkAfterDispose();
      pendingPublication.set(exec.token,run);
      return {ready:true};
    },
    // Installed DSH calls this synchronously after post-execute and directly
    // before final materialization. It must be total and never throw.
    finalizeContent(exec,result) {
      const run=pendingPublication.get(exec.token);pendingPublication.delete(exec.token);
      if(result.isError)return undefined;
      try {
        if(!run||exec.signal.aborted)throw Error('publication unavailable');
        return [{type:'text',text:run.projectAfterDispose()}];
      } catch {return [{type:'text',text:JSON.stringify({status:'quarantined',accepted:false})}];}
    },
  }));
  apply.inject=['tools'];
  return apply;
}
