import {TextDecoder} from 'node:util';

// JSON.parse accepts repeated keys. Scan decoded names recursively first so
// escaped duplicates are rejected as well. Limits apply to extensions too.
export function scan(text:string){
  let i=0,fields=0;
  const ws=()=>{while(/[\x20\t\n\r]/.test(text[i]??'\0'))i++;};
  const str=():string=>{const start=i++;while(i<text.length){const c=text[i++];if(c==='\\'){i++;continue;}if(c==='"')return JSON.parse(text.slice(start,i));}throw Error('invalid JSON string');};
  const value=(depth:number):void=>{
    if(depth>32)throw Error('JSON depth exceeded');ws();const c=text[i];
    if(c==='"'){str();return;}
    if(c==='{'){i++;ws();const seen=new Set<string>();if(text[i]==='}'){i++;return;}for(;;){
      ws();if(text[i]!=='"')throw Error('invalid key');const key=str();if(seen.has(key))throw Error('duplicate key');seen.add(key);
      if(++fields>512)throw Error('JSON field limit');ws();if(text[i++]!==':')throw Error('invalid JSON');value(depth+1);ws();const end=text[i++];if(end==='}')return;if(end!==',')throw Error('invalid JSON');}}
    if(c==='['){i++;ws();if(text[i]===']'){i++;return;}for(;;){if(++fields>512)throw Error('JSON field limit');value(depth+1);ws();const end=text[i++];if(end===']')return;if(end!==',')throw Error('invalid JSON');}}
    const token=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));if(!token)throw Error('invalid JSON value');i+=token[0].length;
  };
  value(0);ws();if(i!==text.length)throw Error('trailing JSON');
}

// Based on documented result envelopes; actual CLI compatibility remains unobserved.
export function parseOfficialManualResponse(bytes:Buffer,maxBytes:number){
  if(!Buffer.isBuffer(bytes)||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>65536||bytes.length>maxBytes)throw Error('response bound');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);scan(text);const root=JSON.parse(text);
  if(!root||typeof root!=='object'||Array.isArray(root)||root.type!=='result'||root.subtype!=='success'||root.is_error!==false||
    typeof root.result!=='string'||!root.result.isWellFormed())throw Error('invalid result envelope');
  if((Object.hasOwn(root,'error')&&root.error!==null)||(Object.hasOwn(root,'status')&&root.status==='error')||
    (Object.hasOwn(root,'permission_denials')&&(!Array.isArray(root.permission_denials)||root.permission_denials.length)))throw Error('contradictory result');
  return Object.freeze({candidate:root.result,compatibility:'unverified',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
}

/** Structural metadata only; never returns raw content or unrecognized keys. */
export function inspectResponseFraming(bytes:Buffer){
 if(!Buffer.isBuffer(bytes)||bytes.length>65536)throw Error('observation bound');
 try{
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);scan(text);const v=JSON.parse(text);
  if(!v||typeof v!=='object'||Array.isArray(v))return Object.freeze({json:'non_object'});
  const kind=(key:string)=>Object.hasOwn(v,key)?(v[key]===null?'null':Array.isArray(v[key])?'array':typeof v[key]):'absent';
  const typeValue=v.type==='result'?'result':Object.hasOwn(v,'type')?'other':'absent';
  const subtypeValue=v.subtype==='success'?'success':v.subtype==='error'?'error':Object.hasOwn(v,'subtype')?'other':'absent';
  const errorValue=v.is_error===true?'true':v.is_error===false?'false':Object.hasOwn(v,'is_error')?'other':'absent';
  return Object.freeze({json:'object',type:kind('type'),typeValue,subtype:kind('subtype'),subtypeValue,isError:kind('is_error'),errorValue,result:kind('result'),usage:kind('usage')});
 }catch{return Object.freeze({json:'invalid_or_unsupported'});}
}

// Compatibility must follow the exact ordinary parser on the captured bytes.
// The candidate returned by that parser remains local and is never exposed here.
export function supportsObservedFraming(bytes:Buffer){
 try{parseOfficialManualResponse(bytes,65536);return true;}catch{return false;}
}
