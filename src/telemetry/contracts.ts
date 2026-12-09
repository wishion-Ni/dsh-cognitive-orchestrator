export type UsageValues={
  inputTokens:number|null;
  outputTokens:number|null;
  cacheReadTokens:number|null;
  cacheWriteTokens:number|null;
  reasoningTokens:number|null;
  totalTokens:number|null;
};
export type UsageCoverage='complete'|'partial'|'missing';
export type FieldCoverage='complete'|'known_subtotal'|'missing';
export type TurnUsage={
  usage:UsageValues;
  known:UsageValues;
  fieldCoverage:Record<keyof UsageValues,FieldCoverage>;
  coverage:UsageCoverage;
  attempts:number;
  sampled:number;
  invalid:number;
  retries:number;
  routes:Array<{provider:string;model:string}>;
  attribution:'single'|'mixed'|'unknown';
};

const isCount=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const optionalCount=(value:unknown):number|null|undefined=>{
  if(value===undefined||value===null)return null;
  return isCount(value)?value:undefined;
};
const safeSum=(values:readonly number[]):number|null=>{
  let total=0;
  for(const value of values){total+=value;if(!Number.isSafeInteger(total))return null;}
  return total;
};
const emptyUsage=():UsageValues=>({inputTokens:null,outputTokens:null,cacheReadTokens:null,
  cacheWriteTokens:null,reasoningTokens:null,totalTokens:null});
const emptyFieldCoverage=():Record<keyof UsageValues,FieldCoverage>=>({
  inputTokens:'missing',outputTokens:'missing',cacheReadTokens:'missing',
  cacheWriteTokens:'missing',reasoningTokens:'missing',totalTokens:'missing'});

/** Normalize one provider usage sample without inventing absence as zero. */
export function normalizeUsage(value:unknown):UsageValues|null{
  if(value===null||typeof value!=='object'||Array.isArray(value))return null;
  const record=value as Record<string,unknown>;
  const allowed=new Set(['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','reasoningTokens','totalTokens']);
  if(Object.keys(record).some(key=>!allowed.has(key)))return null;
  const input=optionalCount(record.inputTokens),output=optionalCount(record.outputTokens);
  const cacheRead=optionalCount(record.cacheReadTokens),cacheWrite=optionalCount(record.cacheWriteTokens);
  const reasoning=optionalCount(record.reasoningTokens),total=optionalCount(record.totalTokens);
  if(input===undefined||output===undefined||cacheRead===undefined||cacheWrite===undefined||
    reasoning===undefined||total===undefined||input===null||output===null)return null;
  if(reasoning!==null&&reasoning>output)return null;
  if(total!==null){
    const prompt=total-output;
    if(!Number.isSafeInteger(prompt)||prompt<0)return null;
    const knownPrompt=safeSum([input,...cacheRead===null?[]:[cacheRead],...cacheWrite===null?[]:[cacheWrite]]);
    if(knownPrompt!==null&&prompt<knownPrompt)return null;
    if(cacheRead!==null&&cacheWrite!==null&&prompt!==knownPrompt)return null;
  }
  return {inputTokens:input,outputTokens:output,cacheReadTokens:cacheRead,cacheWriteTokens:cacheWrite,
    reasoningTokens:reasoning,totalTokens:total};
}

function usageFromStream(stream:unknown):UsageValues|null{
  if(!Array.isArray(stream))return null;
  for(let index=stream.length-1;index>=0;index--){
    const record=stream[index];
    if(!record||typeof record!=='object')continue;
    if((record as any).type==='chunk'&&(record as any).chunk?.type==='usage')
      return normalizeUsage((record as any).chunk.usage);
    if((record as any).type==='usage')return normalizeUsage((record as any).usage);
  }
  return null;
}
export function usageOfEvent(event:any):UsageValues|null{
  if(!event||typeof event!=='object')return null;
  if(event.type==='assistant/message')return normalizeUsage(event.data?.usage)??usageFromStream(event.data?.stream);
  if(event.type==='assistant/attempt')return usageFromStream(event.data?.stream);
  return null;
}

type ExactAttempt={inputTokens:number;outputTokens:number;totalTokens:number;cacheReadTokens?:number;
  cacheWriteTokens?:number;reasoningTokens?:number;provider?:string;model?:string};
type ExactTurn={attempts:ExactAttempt[];routes:Array<{provider:string;model:string}>};

function exactNormalize(value:unknown):ExactAttempt|null{
  const usage=normalizeUsage(value);
  if(!usage||usage.inputTokens===null||usage.outputTokens===null)return null;
  let total=usage.totalTokens;
  if(total===null){
    if(usage.cacheReadTokens===null||usage.cacheWriteTokens===null)return null;
    const derived=safeSum([usage.inputTokens,usage.cacheReadTokens,usage.cacheWriteTokens,usage.outputTokens]);
    if(derived===null)return null;
    total=derived;
  }
  return {inputTokens:usage.inputTokens,outputTokens:usage.outputTokens,totalTokens:total,
    ...usage.cacheReadTokens===null?{}:{cacheReadTokens:usage.cacheReadTokens},
    ...usage.cacheWriteTokens===null?{}:{cacheWriteTokens:usage.cacheWriteTokens},
    ...usage.reasoningTokens===null?{}:{reasoningTokens:usage.reasoningTokens}};
}

function messageRoute(event:any):{provider:string;model:string}|null{
  const source=event?.data?.message?.source;
  return typeof source?.provider==='string'&&typeof source?.model==='string'&&source.provider&&source.model
    ?{provider:source.provider,model:source.model}:null;
}

/** Conservative local port of the native turn-attempt state machine. */
function exactTurn(events:readonly any[]):ExactTurn|undefined{
  let state:{kind:'idle'}|{kind:'open';turn:number;step:number;sample?:UsageValues}|{kind:'settled';turn:number;step:number;by:'message'|'retry'}|{kind:'finishClosed';turn:number;step:number}={kind:'idle'};
  const attempts:ExactAttempt[]=[];
  let turn:number|undefined,sawEnd=false,invalid=false,retries=0;
  const close=(route:{provider:string;model:string}|null):boolean=>{
    if(state.kind!=='open'||state.sample===undefined)return false;
    const exact=exactNormalize(state.sample);
    if(!exact)return false;
    if(route){exact.provider=route.provider;exact.model=route.model;}
    attempts.push(exact);return true;
  };
  for(const event of events){
    if(invalid)break;
    if(event.type==='turn/start'){
      if(turn!==undefined||state.kind!=='idle')invalid=true;else turn=event.data.turn;continue;
    }
    if(turn===undefined){invalid=true;break;}
    if(event.type==='turn/end'){
      if(event.data.turn!==turn||state.kind!=='idle'||sawEnd)invalid=true;else sawEnd=true;continue;
    }
    if(sawEnd){invalid=true;break;}
    if(event.type==='step/start'){
      if(event.data.turn!==turn||state.kind!=='idle')invalid=true;
      else state={kind:'open',turn,step:event.data.step};
      continue;
    }
    if(event.type==='llm/retry-started'){
      retries++;
      if(event.data.turn!==turn||state.kind!=='settled'||state.by!=='retry'||state.turn!==event.data.turn||state.step!==event.data.step)invalid=true;
      else state={kind:'open',turn,step:event.data.step};
      continue;
    }
    if(event.type==='assistant/attempt'){
      if(event.data.turn!==turn||state.kind!=='open'||state.turn!==event.data.turn||state.step!==event.data.step){invalid=true;continue;}
      const sample=usageFromStream(event.data.stream)??state.sample;
      state={kind:'open',turn,step:event.data.step,...sample===undefined?{}:{sample}};
      if(!close(null))invalid=true;else state={kind:'finishClosed',turn,step:event.data.step};
      continue;
    }
    if(event.type==='assistant/message'){
      if(event.data.turn!==turn||state.kind!=='open'||state.turn!==event.data.turn||state.step!==event.data.step){invalid=true;continue;}
      const sample=event.data.usage??usageFromStream(event.data.stream);
      if(sample!==undefined)state={...state,sample};
      const route=messageRoute(event);
      if(!close(route))invalid=true;else state={kind:'settled',turn,step:event.data.step,by:'message'};
      continue;
    }
    if(event.type==='llm/retry'){
      retries++;
      if(event.data.turn!==turn||state.kind==='idle'||state.turn!==event.data.turn||state.step!==event.data.step){invalid=true;continue;}
      if(state.kind==='settled'||(state.kind==='open'&&!close(null)))invalid=true;
      if(!invalid)state={kind:'settled',turn,step:event.data.step,by:'retry'};
      continue;
    }
    if(event.type==='step/end'){
      if(event.data.turn!==turn||state.kind==='idle'||state.turn!==event.data.turn||state.step!==event.data.step){invalid=true;continue;}
      if(state.kind==='open'&&!close(null))invalid=true;
      if(!invalid)state={kind:'idle'};
    }
  }
  if(invalid||!sawEnd||state.kind!=='idle'||attempts.length===0)return undefined;
  const unique=new Map<string,{provider:string;model:string}>();
  for(const attempt of attempts)if(attempt.provider&&attempt.model)
    unique.set(attempt.provider+'\0'+attempt.model,{provider:attempt.provider,model:attempt.model});
  return {attempts,routes:[...unique.values()]};
}

function collectSamples(events:readonly any[]):{samples:UsageValues[];ambiguous:boolean}{
  const samples:UsageValues[]=[],seen=new Set<string>();
  let ambiguous=false;
  for(const event of events){
    if(event?.type!=='assistant/attempt'&&event?.type!=='assistant/message')continue;
    const sample=usageOfEvent(event);
    if(!sample)continue;
    let key:string|null=null;
    if(Number.isSafeInteger(event.seq))key='seq:'+event.seq;
    else if(Number.isSafeInteger(event.data?.turn)&&Number.isSafeInteger(event.data?.step))
      key='attempt:'+event.data.turn+':'+event.data.step+':'+event.type;
    if(key===null){ambiguous=true;continue;}
    if(seen.has(key)){ambiguous=true;continue;}
    seen.add(key);samples.push(sample);
  }
  return {samples,ambiguous};
}
function knownUsage(samples:readonly UsageValues[]):{known:UsageValues;fieldCoverage:Record<keyof UsageValues,FieldCoverage>}{
  const known=emptyUsage(),coverage=emptyFieldCoverage();
  for(const key of ['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','reasoningTokens','totalTokens'] as const){
    const values=samples.map(sample=>sample[key]).filter((value):value is number=>value!==null);
    if(values.length===0)continue;
    known[key]=safeSum(values);coverage[key]='known_subtotal';
  }
  return {known,fieldCoverage:coverage};
}

export function foldTurnUsage(events:readonly any[]):TurnUsage{
  const exact=exactTurn(events);
  const retries=events.filter(event=>event?.type==='llm/retry').length;
  if(exact){
    const usage=emptyUsage();
    for(const key of ['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','reasoningTokens','totalTokens'] as const){
      const values=exact.attempts.map(attempt=>attempt[key]);
      usage[key]=values.every((value):value is number=>typeof value==='number')?safeSum(values):null;
    }
    const fieldCoverage=emptyFieldCoverage();
    for(const key of Object.keys(fieldCoverage) as Array<keyof UsageValues>)
      if(usage[key]!==null)fieldCoverage[key]='complete';
    const allRouted=exact.attempts.every(attempt=>attempt.provider&&attempt.model);
    return {usage,known:{...usage},fieldCoverage,coverage:'complete',attempts:exact.attempts.length,
      sampled:exact.attempts.length,invalid:0,retries,routes:exact.routes,
      attribution:!allRouted?'unknown':exact.routes.length>1?'mixed':'single'};
  }
  const {samples,ambiguous}=collectSamples(events);
  const slots=events.filter(event=>event?.type==='step/start'||event?.type==='llm/retry-started').length;
  const knownFields=ambiguous?{known:emptyUsage(),fieldCoverage:emptyFieldCoverage()}:knownUsage(samples);
  const {known,fieldCoverage}=knownFields;
  const routes=new Map<string,{provider:string;model:string}>();
  for(const event of events){
    const source=event?.data?.message?.source??event?.data;
    if(typeof source?.provider==='string'&&typeof source?.model==='string'&&source.provider&&source.model)
      routes.set(source.provider+'\0'+source.model,{provider:source.provider,model:source.model});
  }
  return {usage:emptyUsage(),known,fieldCoverage,coverage:samples.length===0?'missing':'partial',
    attempts:slots,sampled:samples.length,invalid:Math.max(0,slots-samples.length),retries,
    routes:[...routes.values()],attribution:routes.size>1?'mixed':routes.size===1?'single':'unknown'};
}
