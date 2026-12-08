// Uses the existing DSH persistence service to materialize an empty Session.
// Caller owns and validates the fixed disposable storage root and identity.
export async function seedNativeSession(ctx:any,persistencePlugin:any,root:string,sessionId:string,cwd:string,formatVersion:number){
 if(!ctx||typeof ctx.plugin!=='function'||typeof root!=='string'||typeof cwd!=='string'||
  typeof sessionId!=='string'||!/^session-[a-zA-Z0-9-]{1,100}$/.test(sessionId)||!Number.isSafeInteger(formatVersion))throw Error('session seed denied');
 if(ctx.get('sessionPersistence'))throw Error('session persistence already mounted');
 await ctx.plugin(persistencePlugin,{root});
 const handle=await ctx.sessionPersistence.create({version:formatVersion,id:sessionId,createdAt:Date.now(),cwd,isSeeded:false});
 try{await handle.flush();}finally{await handle.close();}
}

// Only bounded, allowlisted child outcomes leave the operator boundary.
export function sessionProcessFailure(result:any,expected:string):string|null{
 if(result?.error){
  if(result.error.code==='ETIMEDOUT')return 'timeout';
  if(result.error.code==='ENOBUFS'||result.error.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER')return 'output_limit';
  return 'child_start_failure';
 }
 if(result?.status!==0||result?.signal){
  const stderr=typeof result?.stderr==='string'?result.stderr.trim():'';
  if(stderr==='DCO_SESSION_FAILURE:authorization_or_identity')return 'authorization_or_identity';
  if(stderr==='DCO_SESSION_FAILURE:session_or_cleanup')return 'session_or_cleanup';
  if(stderr==='DCO_SESSION_FAILURE:module_loading')return 'module_loading';
  return 'nonzero_exit';
 }
 if(typeof result.stdout!=='string'||result.stdout.trim()!==expected||
    typeof result.stderr!=='string'||result.stderr.trim()!=='')return 'unexpected_output';
 return null;
}
