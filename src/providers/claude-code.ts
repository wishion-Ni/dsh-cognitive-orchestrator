import {TextDecoder} from 'node:util';
import {parseUsage} from './claude-code-usage.ts';
import {syntheticRunner, type ProcessResult} from './windows-process.ts';

// JSON.parse accepts duplicate names; scan the complete document first, including
// escaped spellings and nested objects, while leaving syntax validation to JSON.parse.
function rejectDuplicateKeys(text:string) {
  let i=0;
  const ws=()=>{while(/[\x20\t\n\r]/.test(text[i] ?? '\0'))i++;};
  const str=():string=>{const start=i++; while(i<text.length){const c=text[i++];if(c==='\\'){i++;continue;}if(c==='"')return JSON.parse(text.slice(start,i));}throw Error('unterminated string');};
  const value=(depth:number):void=>{
    if(depth>64)throw Error('JSON nesting limit'); ws(); const c=text[i];
    if(c==='"'){str();return;}
    if(c==='{'){i++;ws();const keys=new Set<string>();if(text[i]==='}'){i++;return;}for(;;){ws();if(text[i]!=='"')throw Error('object key');const k=str();if(keys.has(k))throw Error('duplicate key');keys.add(k);ws();if(text[i++]!==':')throw Error('colon');value(depth+1);ws();const end=text[i++];if(end==='}')return;if(end!==',')throw Error('object separator');}}
    if(c==='['){i++;ws();if(text[i]===']'){i++;return;}for(;;){value(depth+1);ws();const end=text[i++];if(end===']')return;if(end!==',')throw Error('array separator');}}
    const match=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));
    if(!match)throw Error('invalid JSON value');i+=match[0].length;
  };
  value(0);ws();if(i!==text.length)throw Error('trailing JSON data');
}

export function parseSyntheticResponse(processResult:ProcessResult) {
  if (processResult.dispatch !== 'possibly_sent' || !processResult.creationAttempted || !processResult.spawnObserved || !processResult.complete || !processResult.exitObserved || processResult.exitCode !== 0 || processResult.signal !== null || processResult.reason !== 'closed') throw Error('incomplete or unsuccessful process');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(processResult.stdout);
  rejectDuplicateKeys(text);
  const value:unknown=JSON.parse(text);
  if(!value || typeof value!=='object' || Array.isArray(value))throw Error('invalid response');
  const root=value as Record<string,unknown>;
  const fields=new Set(['type','subtype','is_error','stop_reason','terminal_reason','result','num_turns','usage','modelUsage','iterations','duration_ms','duration_api_ms','total_cost_usd']);
  if(Object.keys(root).some(k=>!fields.has(k)))throw Error('unsupported response field');
  if(root.type!=='result' || root.subtype!=='success' || root.is_error!==false || root.stop_reason!=='end_turn' || root.terminal_reason!=='completed' ||
     typeof root.result!=='string' || !root.result.isWellFormed() || !Number.isSafeInteger(root.num_turns) || (root.num_turns as number)<1 || (root.num_turns as number)>10000) throw Error('invalid success semantics');
  return {version:'synthetic-response-v1',candidate:root.result,usage:parseUsage(root,processResult.elapsedMs),
    evidence:{processClosed:true,localExitCode:0,remoteQuiescence:'unknown',publicationAuthorization:false}};
}

// The request accepts only task text; synthetic behavior is fixed by trusted test setup.
export function createSyntheticAdapter(mode:string) {
  const run=syntheticRunner(mode);
  return async (request:{text:string}, options:{timeoutMs:number;signal?:AbortSignal;onSpawn?:()=>void})=>{
    if(!request || typeof request!=='object' || Object.keys(request).length!==1 || !Object.hasOwn(request,'text') || typeof request.text!=='string') throw Error('untrusted request shape');
    const process=await run(request.text,options);
    try {return {process,response:parseSyntheticResponse(process)};} catch {return {process,response:null};}
  };
}
