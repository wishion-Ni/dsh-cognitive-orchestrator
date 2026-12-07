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
