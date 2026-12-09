import {isAbsolute,join,resolve,sep} from 'node:path';
import {performance} from 'node:perf_hooks';
import {TelemetryStore} from '../telemetry/store.ts';
import {foldTurnUsage} from '../telemetry/contracts.ts';
import {setTelemetryStore} from '../telemetry/current.ts';

export const inject=['sessions'];

function localRoot(){
  const local=process.env.LOCALAPPDATA;
  return typeof local==='string'&&isAbsolute(local)?join(local,'DCO','telemetry'):null;
}
function trustedRoot(requested:unknown){
  const guard=!!(globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild;
  const local=localRoot();
  if(typeof requested==='string'&&isAbsolute(requested)){
    if(guard)return requested;
    if(local&&(resolve(requested).toLowerCase()===resolve(local).toLowerCase()||
      resolve(requested).toLowerCase().startsWith(resolve(local).toLowerCase()+sep)))return requested;
    return '';
  }
  return local??'';
}

type ToolState={name:string;wall:number;mono:number};
type TurnState={
  sessionKey:string;turn:number;startWall:number;startMono:number;events:any[];
  tools:Map<string,ToolState>;provider:string|null;model:string|null;toolCalls:number;overflow:boolean;
};
const MAX_TURN_EVENTS=512;

function projectedUsageStream(stream:unknown){
  if(!Array.isArray(stream))return [];
  for(let index=stream.length-1;index>=0;index--){
    const record=stream[index] as any;
    if(record?.type==='chunk'&&record.chunk?.type==='usage')return [{type:'chunk',chunk:{type:'usage',usage:record.chunk.usage}}];
    if(record?.type==='usage')return [{type:'chunk',chunk:{type:'usage',usage:record.usage}}];
  }
  return [];
}
/** Bounded lifecycle/usage projection; never message text, tool payloads or raw streams. */
function projectEvent(event:any){
  const seq=Number.isSafeInteger(event?.seq)?event.seq:undefined;
  const base=seq===undefined?{type:event.type}:{type:event.type,seq};
  const turn=event?.data?.turn,step=event?.data?.step;
  if(event.type==='turn/start')return {...base,data:{turn}};
  if(event.type==='turn/end')return {...base,data:{turn,reason:{kind:event.data?.reason?.kind,
    error:{code:event.data?.reason?.error?.code??null}}}};
  if(event.type==='step/start'||event.type==='step/end'||event.type==='llm/retry'||event.type==='llm/retry-started')
    return {...base,data:{turn,step}};
  if(event.type==='assistant/attempt')return {...base,data:{turn,step,stream:projectedUsageStream(event.data?.stream)}};
  if(event.type==='assistant/message')return {...base,data:{turn,step,usage:event.data?.usage??undefined,
    stream:projectedUsageStream(event.data?.stream),message:{source:{provider:event.data?.message?.source?.provider,
      model:event.data?.message?.source?.model}}}};
  return null;
}

/**
 * Independent observational host plugin. It subscribes to the post-commit
 * session feed, writes only small privacy-reduced records, and never returns a
 * value, throws into the caller, or touches the canonical execution ledger.
 */
export function apply(ctx:any,config:{root?:string}={}){
  const root=trustedRoot(config?.root);
  const guard=!!(globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild;
  const store=new TelemetryStore(root,{verifyAcl:!guard});
  setTelemetryStore(store);
  const turns=new WeakMap<object,TurnState>();

  const observe=(session:any,event:any):void=>{
    try{
      if(!session?.id||!event||typeof event.type!=='string')return;
      let state=turns.get(session);
      if(event.type==='turn/start'){
        state={sessionKey:store.sessionKey(String(session.id)),turn:Number(event.data?.turn)||0,
          startWall:typeof event.time==='number'?event.time:Date.now(),startMono:performance.now(),events:[],
          tools:new Map(),provider:null,model:null,toolCalls:0,overflow:false};
        turns.set(session,state);
        const projected=projectEvent(event);if(projected)state.events.push(projected);
        return;
      }
      if(!state)return;
      const projected=projectEvent(event);
      if(projected){
        if(state.events.length>=MAX_TURN_EVENTS)state.overflow=true;
        else state.events.push(projected);
      }
      if(event.type==='request/context'){
        if(typeof event.data?.provider==='string')state.provider=event.data.provider;
        if(typeof event.data?.model==='string')state.model=event.data.model;
      }
      if(event.type==='request/header'){
        const config=event.data?.header?.config;
        if(typeof config?.provider==='string')state.provider=config.provider;
        if(typeof config?.model==='string')state.model=config.model;
      }
      if(event.type==='tool/call'&&typeof event.data?.callId==='string'){
        state.tools.set(event.data.callId,{name:typeof event.data.name==='string'?event.data.name:'unknown',
          wall:typeof event.time==='number'?event.time:Date.now(),mono:performance.now()});
      }
      if(event.type==='tool/result'&&typeof event.data?.message?.toolCallId==='string'){
        state.toolCalls++;
        const callId=event.data.message.toolCallId,call=state.tools.get(callId);
        const at=typeof event.time==='number'?event.time:Date.now();
        store.recordTool({sessionKey:state.sessionKey,turn:state.turn,at,callId,
          name:call?.name??'unknown',wallDurationMs:call?Math.max(0,at-call.wall):null,
          observedDurationMs:call?Math.max(0,performance.now()-call.mono):null,
          outcome:event.data.message?.isError?'error':'completed',
          errorCode:typeof event.data?.error?.code==='string'?event.data.error.code:null});
        state.tools.delete(callId);
      }
      if(event.type==='turn/end'){
        let folded=foldTurnUsage(state.events);
        if(state.overflow)folded={...folded,usage:{inputTokens:null,outputTokens:null,cacheReadTokens:null,
          cacheWriteTokens:null,reasoningTokens:null,totalTokens:null},known:{inputTokens:null,outputTokens:null,
          cacheReadTokens:null,cacheWriteTokens:null,reasoningTokens:null,totalTokens:null},
          fieldCoverage:{inputTokens:'missing',outputTokens:'missing',cacheReadTokens:'missing',cacheWriteTokens:'missing',
            reasoningTokens:'missing',totalTokens:'missing'},coverage:'partial',routes:[],attribution:'unknown'};
        const at=typeof event.time==='number'?event.time:Date.now();
        let context:any=null;
        try{
          const meter=ctx.get('tokenMeter');
          const pressure=meter?.contextPressure?.(session);
          const measured=meter?.measure?.(session);
          const baselineKind=typeof measured?.baseline?.kind==='string'?measured.baseline.kind:'unknown';
          const source=baselineKind==='usage'?'provider_anchor':baselineKind==='estimated'?'estimate':
            baselineKind==='none'?'none':'unknown';
          if(pressure||measured)context={pressureTokens:pressure?.pressureTokens??null,contextWindow:pressure?.contextWindow??null,
            measureTotalTokens:typeof measured?.totalTokens==='number'?measured.totalTokens:null,baselineKind,source};
        }catch{}
        let sessionUsage:any=null;
        try{
          const usage=ctx.get('sessionProjections')?.stateOf?.(session,'tokenUsage');
          if(usage)sessionUsage={inputTokens:usage.uncachedInputTokens??null,outputTokens:usage.outputTokens??null,
            cacheReadTokens:usage.cacheReadTokens??null,cacheWriteTokens:usage.cacheWriteTokens??null,
            reasoningTokens:null,totalTokens:null};
        }catch{}
        for(const [callId,call] of state.tools){
          store.recordTool({sessionKey:state.sessionKey,turn:state.turn,at,callId,name:call.name,
            wallDurationMs:null,observedDurationMs:null,outcome:'unknown',errorCode:null});
        }
        const reason=event.data?.reason;
        store.recordTurn({sessionKey:state.sessionKey,turn:state.turn,at,startedAt:state.startWall,
          durationMs:Math.max(0,performance.now()-state.startMono),wallDurationMs:Math.max(0,at-state.startWall),
          provider:state.provider,model:state.model,usage:folded.usage,coverage:folded.coverage,
          knownUsage:folded.known,fieldCoverage:folded.fieldCoverage,routes:folded.routes,attribution:folded.attribution,
          attempts:folded.attempts,sampled:folded.sampled,invalidSamples:folded.invalid,retries:folded.retries,
          toolCalls:state.toolCalls,
          outcome:typeof reason?.kind==='string'?reason.kind:'unknown',
          errorCode:typeof reason?.error?.code==='string'?reason.error.code:null,
          context,sessionUsage});
        turns.delete(session);
      }
    }catch{}
  };

  const off=ctx.on?.('session/event',(session:any,event:any)=>observe(session,event));
  const dispose=()=>{try{off?.();}catch{}setTelemetryStore(undefined);};
  if(typeof ctx.effect==='function')ctx.effect(()=>dispose);
  return dispose;
}
