// Experimental native tool. The host supplies the exact DSH defineTool function
// and the same session-bound synthetic provider used by the native comparison.
export function createDcoToolPlugin(provider,defineTool) {
  if(!provider||typeof provider.start!=='function'||typeof defineTool!=='function')throw Error('trusted host wiring required');
  const apply=ctx=>ctx.tools.register(defineTool({
    name:'dco_delegate',
    description:'Delegate one bounded synthetic task.',
    parameters:{request:{type:'string',required:true,description:'JSON delegation request.'}},
    output:{schema:{type:'object',additionalProperties:false,properties:{text:{type:'string',required:true}}},render:(_args,value)=>[{type:'text',text:value.text}]},
    async execute(args,exec) {
      if(!exec.agent||!exec.signal||exec.signal.aborted)throw Error('host session unavailable or cancelled');
      const run=await provider.start({parent:exec.agent,signal:exec.signal,prompt:[{type:'text',text:args.request}]});
      let result;
      try {
        result=await run.result;
        if(exec.signal.aborted)throw Error('delegation cancelled before publication');
        if(result.stopReason!=='completed')throw Error(result.diagnostic||'delegation did not complete');
        if(result.output.length!==1||result.output[0].type!=='text')throw Error('invalid synthetic result');
        return {text:result.output[0].text};
      } finally {
        try {await run.dispose();} catch {
          const status=result?.output?.[0]?.text;
          if(status&&status.includes('unknown_in_flight'))throw Error('unknown_in_flight: mock execution quiescence not established');
          throw Error('mock execution quiescence not established');
        }
      }
    },
  }));
  apply.inject=['tools'];
  return apply;
}
