import type {ChildProcess} from 'node:child_process';

// This is a process-observation primitive, not an admission gate or launcher.
// The caller must attach it immediately after creating an already-authorized
// child. The disabled P0 entry point does not call it or create a process.
export function observePrivateP0Process(child:ChildProcess, options:{deadlineMs:number;cleanupMs:number;signal?:AbortSignal}) {
  if(!child?.stdout||!child.stderr||typeof child.kill!=='function'||typeof child.on!=='function'||typeof child.once!=='function'||
    typeof child.stdout.on!=='function'||typeof child.stderr.on!=='function'||
    !Number.isSafeInteger(options?.deadlineMs)||options.deadlineMs<1||options.deadlineMs>60000||
    !Number.isSafeInteger(options?.cleanupMs)||options.cleanupMs<1||options.cleanupMs>1000||
    (options.signal!==undefined&&(typeof options.signal.aborted!=='boolean'||typeof options.signal.addEventListener!=='function'||typeof options.signal.removeEventListener!=='function')))throw Error('invalid observation boundary');
  const stdout=child.stdout,stderr=child.stderr;
  return new Promise(resolve=>{
    let done=false,spawnObserved=false,exitObserved=false,closeObserved=false,killRequested=false;
    let exitCode:number|null=null,exitSignal:string|null=null;
    let stdoutBytes=0,stderrBytes=0,reason='closed';
    let cleanupTimer:ReturnType<typeof setTimeout>|undefined;
    const finish=(closeCode:number|null,closeSignal:string|null)=>{
      if(done)return;done=true;clearTimeout(deadlineTimer);if(cleanupTimer)clearTimeout(cleanupTimer);
      options.signal?.removeEventListener('abort',cancel);
      const validStatus=(exitCode!==null&&Number.isSafeInteger(exitCode)&&exitSignal===null)||
        (exitCode===null&&typeof exitSignal==='string'&&exitSignal.length>0);
      const consistent=closeObserved&&exitObserved&&validStatus&&closeCode===exitCode&&closeSignal===exitSignal;
      const executionExit=!spawnObserved||!consistent?'unknown':
        reason==='closed'&&exitCode===0&&exitSignal===null?'successful':'unsuccessful';
      // Neither stream contents nor exception details leave this primitive.
      resolve(Object.freeze({localClosure:closeObserved?'observed':'unknown',executionExit,
        spawnObserved,exitObserved,closeObserved,killRequested,reason,stdoutBytes,stderrBytes,
        logicalCompletion:'unknown',remoteQuiescence:'unknown',remoteEffects:'unknown',usage:'unknown'}));
    };
    const stop=(why:string)=>{
      if(done||reason!=='closed')return;
      reason=why;killRequested=true;
      cleanupTimer=setTimeout(()=>finish(null,null),options.cleanupMs);
      try{child.kill();}catch{/* A local stop request is not proof of termination. */}
    };
    const cancel=()=>stop('cancelled');
    const count=(which:'stdout'|'stderr',chunk:unknown)=>{
      if(done||reason!=='closed')return;
      if(!(chunk instanceof Uint8Array)){stop('invalid_chunk');return;}
      const bytes=chunk.byteLength;
      if(which==='stdout'){
        stdoutBytes+=bytes;if(stdoutBytes>65536)stop('stdout_limit');
      }else{
        stderrBytes+=bytes;if(stderrBytes>16384)stop('stderr_limit');
      }
    };
    const deadlineTimer=setTimeout(()=>stop('timeout'),options.deadlineMs);
    child.once('spawn',()=>{if(!done)spawnObserved=true;});
    child.once('exit',(code,signal)=>{if(!done){exitObserved=true;exitCode=code;exitSignal=signal;}});
    child.once('close',(code,signal)=>{if(!done){closeObserved=true;finish(code,signal);}});
    // Retain error handlers after a bounded incomplete result: a late error is
    // ignored rather than becoming an unhandled process/stream exception.
    child.on('error',()=>stop('process_error'));
    stdout.on('data',(chunk:unknown)=>count('stdout',chunk));
    stderr.on('data',(chunk:unknown)=>count('stderr',chunk));
    stdout.on('error',()=>stop('stdout_error'));stderr.on('error',()=>stop('stderr_error'));
    options.signal?.addEventListener('abort',cancel,{once:true});
    if(options.signal?.aborted)cancel();
  });
}
