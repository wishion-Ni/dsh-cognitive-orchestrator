import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, realpathSync, lstatSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {basename} from 'node:path';

const fixture = fileURLToPath(new URL('../../tests/fixtures/claude-synthetic.cjs', import.meta.url));
const fixtureHash = '9c0eee0d9097f72f1074301dc597b3f3f15281bbac82facaa085a0d32988355b';
const modes = new Set(['normal','boundary','split','stderr','invalid-utf8','exit-nonzero','overflow-out','overflow-err','hang']);
export const limits = Object.freeze({input: 8192, stdout: 65536, stderr: 16384});
export type ProcessResult = {dispatch:'not_sent'|'possibly_sent'; complete:boolean; exitCode:number|null; signal:string|null;
  stdout:Buffer; stderr:Buffer; reason:string; remote:'unknown_in_flight'; elapsedMs:number; creationAttempted:boolean; spawnObserved:boolean; exitObserved:boolean};

// This narrow factory is a test harness, not a configurable provider launcher.
export function syntheticRunner(mode: string) {
  if (!modes.has(mode)) throw Error('untrusted synthetic configuration');
  return async (input:string, options:{timeoutMs:number; signal?:AbortSignal; onSpawn?:()=>void}):Promise<ProcessResult> => {
    const started = performance.now();
    const empty = (reason:string):ProcessResult => ({dispatch:'not_sent',complete:false,exitCode:null,signal:null,
      stdout:Buffer.alloc(0),stderr:Buffer.alloc(0),reason,remote:'unknown_in_flight',elapsedMs:performance.now()-started,creationAttempted:false,spawnObserved:false,exitObserved:false});
    if (typeof input !== 'string' || !input.isWellFormed() || Buffer.byteLength(input,'utf8') > limits.input) return empty('invalid_input');
    if (!options || !Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > 60000) return empty('invalid_timeout');
    if (options.signal?.aborted) return empty('cancelled_before_start');
    // Only this built-in Node process and the exact repository fixture are permitted.
    try {
      const nodeHost=process.release.name==='node'&&/^node(?:\.exe)?$/i.test(basename(process.execPath));
      // The actual DSH test host is Electron running in Node mode. This path is
      // available only with the existing offline guard's fixed-fixture grant.
      const dshTestHost=process.release.name==='node'&&!!process.versions.electron&&basename(process.execPath)==='DeepSeek Harness.exe'&&
        process.env.ELECTRON_RUN_AS_NODE==='1'&&(globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild===true;
      if ((!nodeHost&&!dshTestHost) || lstatSync(fixture).isSymbolicLink() ||
          createHash('sha256').update(readFileSync(fixture,'utf8').replace(/\r\n/g,'\n')).digest('hex') !== fixtureHash) return empty('fixture_identity');
      realpathSync(process.execPath);
    } catch { return empty('fixture_identity'); }
    return await new Promise<ProcessResult>(resolve => {
      let child:ReturnType<typeof spawn>;
      let done=false, spawned=false, exited=false, dispatch:ProcessResult['dispatch']='possibly_sent';
      let out:Buffer[] = [], err:Buffer[] = [], outSize=0, errSize=0, reason='closed';
      let exitCode:number|null=null, signal:string|null=null, fallback:ReturnType<typeof setTimeout>|undefined;
      const finish=(complete:boolean) => {
        if(done)return; done=true; clearTimeout(timer); if(fallback)clearTimeout(fallback); options.signal?.removeEventListener('abort',cancel);
        resolve({dispatch,complete,exitCode,signal,stdout:Buffer.concat(out),stderr:Buffer.concat(err),reason,
          remote:'unknown_in_flight',elapsedMs:performance.now()-started,creationAttempted:true,spawnObserved:spawned,exitObserved:exited});
      };
      const stop=(why:string) => {
        if(done || reason !== 'closed')return; reason=why; out=[]; err=[];
        try { child.kill(); } catch { /* termination is only a request */ }
        fallback=setTimeout(()=>finish(false),1000);
      };
      const cancel=()=>stop('cancelled');
      const timer=setTimeout(()=>stop('timeout'),options.timeoutMs);
      options.signal?.addEventListener('abort',cancel,{once:true});
      try {
        // No user-controlled path, argv, cwd, env, permission or shell interpolation.
        child=spawn(process.execPath,[fixture,mode],{shell:false,cwd:realpathSync(fileURLToPath(new URL('../..',import.meta.url))),
          env:{SystemRoot:process.env.SystemRoot ?? 'C:\\Windows',WINDIR:process.env.WINDIR ?? 'C:\\Windows',...(process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{})},windowsHide:true,stdio:['pipe','pipe','pipe']});
      } catch { reason='spawn_exception'; finish(false); return; }
      child.once('spawn',()=>{spawned=true;try{options.onSpawn?.();}catch{stop('spawn_observer_error');}});
      child.once('error',(error:NodeJS.ErrnoException)=>{
        if(done)return;
        if (!spawned && error.code === 'ENOENT') dispatch='not_sent';
        if(reason==='closed') {reason='spawn_error';fallback=setTimeout(()=>finish(false),1000);}
      });
      child.once('exit',(code,sig)=>{exited=true;exitCode=code;signal=sig;});
      child.once('close',(code,sig)=>{
        if (!exited) {exitCode=code;signal=sig;}
        else if ((code!==exitCode || sig!==signal) && reason==='closed') reason='status_mismatch';
        finish(true);
      });
      const collect=(which:'out'|'err',chunk:Buffer)=>{
        if(done || reason !== 'closed')return;
        if(which==='out'){outSize+=chunk.length;if(outSize>limits.stdout){stop('stdout_limit');return;}out.push(chunk);}
        else {errSize+=chunk.length;if(errSize>limits.stderr){stop('stderr_limit');return;}err.push(chunk);}
      };
      child.stdout!.on('data',(chunk:Buffer)=>collect('out',chunk));
      child.stderr!.on('data',(chunk:Buffer)=>collect('err',chunk));
      child.stdout!.on('error',()=>stop('stdout_error')); child.stderr!.on('error',()=>stop('stderr_error'));
      child.stdin!.on('error',()=>stop('stdin_error')); child.stdin!.end(Buffer.from(input,'utf8'));
      if(options.signal?.aborted)cancel();
    });
  };
}
