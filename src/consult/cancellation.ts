import {performance} from 'node:perf_hooks';

const sources=new Set(['approval_expired','host_signal','configuration_invalidated','watcher_error','ambiguous_fs_event','stdin_failure','unknown']);
const items=new Set(['approval','configuration','entry','unknown']);
const events=new Set(['change','rename','missing','other','unknown']);
const origins=new Set(['host','process']);
const elapsed=(start:number)=>Math.min(600000,Math.max(0,Math.floor(performance.now()-start)));
export function cancelFirst(controller:AbortController,source:string,start:number,item='unknown',event='unknown',origin='host'){
  if(controller.signal.aborted)return;
  controller.abort(Object.freeze({source:sources.has(source)?source:'unknown',elapsedMs:elapsed(start),
    item:items.has(item)?item:'unknown',event:events.has(event)?event:'unknown',origin:origins.has(origin)?origin:'process'}));
}
export function cancellationDetail(reason:unknown,start:number){
  const r=reason as any;
  if(!r||typeof r!=='object'||!sources.has(r.source)||!Number.isSafeInteger(r.elapsedMs)||r.elapsedMs<0||r.elapsedMs>600000||
    !items.has(r.item)||!events.has(r.event)||!origins.has(r.origin))return Object.freeze({source:'unknown',elapsedMs:elapsed(start),item:'unknown',event:'unknown',origin:'process'});
  return Object.freeze({source:r.source,elapsedMs:r.elapsedMs,item:r.item,event:r.event,origin:r.origin});
}
