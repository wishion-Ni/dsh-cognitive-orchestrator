import {createHash} from 'node:crypto';

// This is an invocation description, not an authorization or a launcher.
// Model, executable path, resource and effective configuration must be pinned
// independently by the trusted host before a real launch can be considered.
const input=`Review this public DCO code excerpt. Are stdoutBytes and stderrBytes guaranteed to count all bytes emitted after a stop reason? Answer yes or no, cite the decisive branch, and suggest one safe documentation or implementation improvement without retaining raw output.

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
    };`;
export const P0_INPUT_SHA256='c0a7e9ad2b9ca267044fa9e16926aa1c84998c70319f8f649bb3286caefd2312';
export const P0_EXECUTABLE_VERSION='2.1.334';
export const P0_EXECUTABLE_SHA256='2d475c75332dfeb351a5b3596afdef2d9c9a221364b8c975c52bf350a3f62886';
export const P0_LIMITS=Object.freeze({input:2048,stdout:4096,stderr:2048,deadlineMs:60000,cleanupMs:1000});
export function p0Input(){
  const bytes=Buffer.from(input,'utf8');
  if(bytes.length!==986||createHash('sha256').update(bytes).digest('hex')!==P0_INPUT_SHA256)throw Error('P0 input mismatch');
  return bytes;
}
export function p0Argv(hostSelectedModel:string){
  if(typeof hostSelectedModel!=='string'||! /^[A-Za-z0-9][\-A-Za-z0-9._:]{0,127}$/.test(hostSelectedModel))throw Error('invalid host model');
  return Object.freeze(['--print','--output-format','json','--tools','','--disallowedTools','mcp__*','--strict-mcp-config',
    '--no-session-persistence','--safe-mode','--model',hostSelectedModel]);
}
