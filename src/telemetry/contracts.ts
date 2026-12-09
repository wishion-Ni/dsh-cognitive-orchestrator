export type UsageValues={
  inputTokens:number|null;
  outputTokens:number|null;
  cacheReadTokens:number|null;
  cacheWriteTokens:number|null;
  reasoningTokens:number|null;
  totalTokens:number|null;
};

export type UsageCoverage='complete'|'partial'|'missing';

export type TurnUsage={
  usage:UsageValues;
  coverage:UsageCoverage;
  attempts:number;
  sampled:number;
  invalid:number;
  retries:number;
  routes:Array<{provider:string;model:string}>;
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

/** Read one attempt's provider usage without treating a missing sample as zero. */
export function usageOfEvent(event:any):UsageValues|null{
  if(!event||typeof event!=='object')return null;
  if(event.type==='assistant/message')return normalizeUsage(event.data?.usage)??usageFromStream(event.data?.stream);
  if(event.type==='assistant/attempt')return usageFromStream(event.data?.stream);
  return null;
}

function allOrNull(samples:readonly UsageValues[],key:keyof UsageValues):number|null{
  const values=samples.map(sample=>sample[key]);
  if(values.length===0||values.some(value=>value===null))return null;
  return safeSum(values as number[]);
}

/** Fold one complete turn's durable attempt events into explicit coverage and usage. */
export function foldTurnUsage(events:readonly any[]):TurnUsage{
  const samples:UsageValues[]=[];
  const routes=new Map<string,{provider:string;model:string}>();
  const messageSteps=new Set<string>();
  for(const event of events)if(event?.type==='assistant/message')
    messageSteps.add(String(event.data?.turn)+'\0'+String(event.data?.step));
  let attempts=0,invalid=0,retries=0;
  for(const event of events){
    if(event?.type==='llm/retry')retries++;
    if(event?.type==='assistant/message'||event?.type==='assistant/attempt'){
      const sample=usageOfEvent(event);
      // Some native runs also emit an empty attempt settlement for a step that
      // already has a final assistant message. It is not a second billed
      // attempt, so do not turn it into partial coverage.
      if(event.type==='assistant/attempt'&&sample===null&&
        messageSteps.has(String(event.data?.turn)+'\0'+String(event.data?.step)))continue;
      attempts++;
      if(sample===null)invalid++;
      else samples.push(sample);
    }
    if(event?.type==='assistant/message'){
      const source=event.data?.message?.source;
      if(typeof source?.provider==='string'&&typeof source?.model==='string'&&source.provider&&source.model){
        routes.set(source.provider+'\0'+source.model,{provider:source.provider,model:source.model});
      }
    }
    if(event?.type==='request/context'){
      const data=event.data;
      if(typeof data?.provider==='string'&&typeof data?.model==='string'&&data.provider&&data.model){
        routes.set(data.provider+'\0'+data.model,{provider:data.provider,model:data.model});
      }
    }
  }
  const usage=emptyUsage();
  for(const key of ['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','reasoningTokens','totalTokens'] as const){
    usage[key]=allOrNull(samples,key);
  }
  if(usage.totalTokens===null&&usage.inputTokens!==null&&usage.outputTokens!==null&&
    usage.cacheReadTokens!==null&&usage.cacheWriteTokens!==null){
    usage.totalTokens=safeSum([usage.inputTokens,usage.cacheReadTokens,usage.cacheWriteTokens,usage.outputTokens]);
  }
  const coverage:UsageCoverage=attempts===0||samples.length===0?'missing':
    samples.length===attempts&&invalid===0?'complete':'partial';
  if(coverage!=='complete')usage.totalTokens=null;
  return {usage,coverage,attempts,sampled:samples.length,invalid,retries,routes:[...routes.values()]};
}
