// Fixed host-side P0 arguments. Model text never selects executable or flags.
// Version-specific runtime compatibility must be verified before activation.
export function manualArgv(model:string){
 if(typeof model!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(model))throw Error('manual model denied');
 return Object.freeze(['--print','--output-format','json','--tools','','--disallowedTools','mcp__*',
  '--strict-mcp-config','--no-session-persistence','--safe-mode','--model',model]);
}
