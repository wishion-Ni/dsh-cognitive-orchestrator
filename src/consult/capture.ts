import type {ChildProcess} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {cancellationDetail} from './cancellation.ts';

// Privileged host primitive only. It neither selects nor creates a child and
// is not connected to the ordinary DSH interface or an actual provider.
export function captureConsultProcess(child:ChildProcess,options:{stdoutLimit:number;stderrLimit:number;deadlineMs:number;cleanupMs:number;signal?:AbortSignal;authorize:(action:string)=>boolean}){
  const valid=(x:number,max:number)=>Number.isSafeInteger(x)&&x>0&&x<=max;
  if(!child?.stdout||!child.stderr||typeof child.kill!=='function'||typeof child.on!=='function'||typeof child.once!=='function'||
    typeof child.stdout.on!=='function'||typeof child.stderr.on!=='function'||!options||typeof options.authorize!=='function'||
    !valid(options.stdoutLimit,65536)||!valid(options.stderrLimit,16384)||!valid(options.deadlineMs,300000)||!valid(options.cleanupMs,1000)||
    (options.signal!==undefined&&(typeof options.signal.aborted!=='boolean'||typeof options.signal.addEventListener!=='function'||typeof options.signal.removeEventListener!=='function')))throw Error('invalid capture boundary');
  const stdout=child.stdout,stderr=child.stderr;
  return new Promise<any>(resolve=>{
    const started=performance.now();
    let done=false,spawnObserved=false,exitObserved=false,closeObserved=false,reason='closed',killRequested=false,consumed=false;
    let exitCode:number|null=null,exitSignal:string|null=null,out:Buffer[]=[],err:Buffer[]=[],outBytes=0,errBytes=0;
    let cleanupTimer:ReturnType<typeof setTimeout>|undefined;
    const clear=()=>{for(const b of out)b.fill(0);for(const b of err)b.fill(0);out=[];err=[];consumed=true;};
    const finish=(closeCode:number|null,closeSignal:string|null)=>{
      if(done)return;done=true;clearTimeout(deadline);if(cleanupTimer)clearTimeout(cleanupTimer);options.signal?.removeEventListener('abort',cancel);
      const validStatus=(exitCode!==null&&Number.isSafeInteger(exitCode)&&exitSignal===null)||(exitCode===null&&typeof exitSignal==='string'&&exitSignal.length>0);
      const consistent=spawnObserved&&exitObserved&&closeObserved&&validStatus&&exitCode===closeCode&&exitSignal===closeSignal;
      const executionExit=!consistent?'unknown':reason==='closed'&&exitCode===0&&exitSignal===null?'successful':'unsuccessful';
      const inspectable=consistent&&reason==='closed';
      if(!inspectable)clear();
      const evidence=Object.freeze({spawnObserved,exitObserved,closeObserved,localClosure:closeObserved?'observed':'unknown',executionExit,
        exitCode:exitObserved?exitCode:'unknown',signal:exitObserved?exitSignal:'unknown',reason,killRequested,
        stdoutBytes:outBytes,stderrBytes:errBytes,...(reason==='cancelled'?{cancellation:cancellationDetail(options.signal?.reason,started)}:{}),
        remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
      resolve(Object.freeze({evidence,inspect(){
        if(consumed||!inspectable||options.authorize('inspect')!==true)throw Error('private observation denied');
        const result={stdout:Buffer.concat(out),stderr:Buffer.concat(err)};clear();return result;
      },discard:clear}));
    };
    const stop=(why:string)=>{if(done||reason!=='closed')return;reason=why;killRequested=true;clear();cleanupTimer=setTimeout(()=>finish(null,null),options.cleanupMs);try{child.kill();}catch{}};
    const cancel=()=>stop('cancelled');
    const collect=(which:'stdout'|'stderr',chunk:unknown)=>{
      if(done||reason!=='closed')return;if(!(chunk instanceof Uint8Array)){stop('invalid_chunk');return;}
      if(which==='stdout'){outBytes+=chunk.byteLength;if(outBytes>options.stdoutLimit){stop('stdout_limit');return;}out.push(Buffer.from(chunk));}
      else{errBytes+=chunk.byteLength;if(errBytes>options.stderrLimit){stop('stderr_limit');return;}err.push(Buffer.from(chunk));}
    };
    const deadline=setTimeout(()=>stop('timeout'),options.deadlineMs);
    child.once('spawn',()=>{if(!done)spawnObserved=true;});
    child.once('exit',(code,signal)=>{if(!done){exitObserved=true;exitCode=code;exitSignal=signal;}});
    child.once('close',(code,signal)=>{if(!done){closeObserved=true;finish(code,signal);}});
    child.on('error',()=>stop('process_error'));stdout.on('data',chunk=>collect('stdout',chunk));stderr.on('data',chunk=>collect('stderr',chunk));
    stdout.on('error',()=>stop('stdout_error'));stderr.on('error',()=>stop('stderr_error'));child.stdin?.on('error',()=>stop('stdin_error'));
    options.signal?.addEventListener('abort',cancel,{once:true});if(options.signal?.aborted)cancel();
  });
}
