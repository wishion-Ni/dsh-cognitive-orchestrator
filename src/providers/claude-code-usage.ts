type JsonObject = Record<string, unknown>;
const obj = (v:unknown):v is JsonObject => v !== null && typeof v === 'object' && !Array.isArray(v);
const count = (v:unknown):number|null => {
  if (v === undefined) return null;
  if (!Number.isSafeInteger(v) || (v as number) < 0) throw Error('invalid usage count');
  return v as number;
};
const duration = (v:unknown):number|null => {
  if (v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw Error('invalid duration or cost');
  return v;
};
const add = (...v:(number|null)[]) => v.some(n=>n===null) ? null : v.reduce<number>((a,n)=>a+n!,0);

// Synthetic v1: input excludes both caches; reasoning is contained in output.
export function parseUsage(root:JsonObject, elapsedMs:number) {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) throw Error('invalid launcher duration');
  const parse = (v:unknown) => {
    if (!obj(v)) throw Error('invalid usage');
    const allowed = new Set(['input_tokens','cache_creation_input_tokens','cache_read_input_tokens','output_tokens','reasoning_tokens']);
    if(Object.keys(v).some(k=>!allowed.has(k)))throw Error('unsupported usage field');
    const input=count(v.input_tokens), creation=count(v.cache_creation_input_tokens), read=count(v.cache_read_input_tokens), output=count(v.output_tokens), reasoning=count(v.reasoning_tokens);
    if(reasoning!==null && output!==null && reasoning>output)throw Error('reasoning exceeds output');
    const fullInput=add(input,creation,read), total=add(fullInput,output);
    if ((fullInput!==null && !Number.isSafeInteger(fullInput)) || (total!==null && !Number.isSafeInteger(total))) throw Error('usage overflow');
    return {input,cacheCreation:creation,cacheRead:read,fullInput,output,reasoning,total};
  };
  const top = root.usage === undefined ? null : parse(root.usage);
  let models:Record<string,ReturnType<typeof parse>>|null=null;
  if(root.modelUsage !== undefined){
    if(!obj(root.modelUsage))throw Error('invalid model usage');
    models=Object.create(null);
    for(const [name,value] of Object.entries(root.modelUsage)) {if(!name || name.length>128)throw Error('invalid model');models![name]=parse(value);}
  }
  // Iterations and per-model entries can overlap the top level and each other.
  // Do not add them; report unverifiable coverage explicitly.
  if(root.iterations !== undefined) {
    if(!Array.isArray(root.iterations))throw Error('invalid iterations');
    for(const item of root.iterations) {
      if(!obj(item) || Object.keys(item).some(k=>k!=='usage') || item.usage===undefined)throw Error('invalid iteration');
      parse(item.usage);
    }
  }
  let quality = 'top_level_only';
  if(!top)quality='top_level_missing';
  if(models || root.iterations !== undefined)quality='overlap_or_coverage_unknown';
  if(top && models && Object.keys(models).length){
    for(const key of ['input','cacheCreation','cacheRead','output','reasoning'] as const){
      const values=Object.values(models).map(m=>m[key]);
      if(top[key]!==null && values.every(n=>n!==null)){
        const sum=add(...values); if(sum!==null && (!Number.isSafeInteger(sum) || sum!==top[key]))quality='source_conflict';
      }
    }
  }
  return {version:'synthetic-usage-v1',tokens:top,models,quality,
    latency:{launcherMs:elapsedMs,cliMs:duration(root.duration_ms),apiMs:duration(root.duration_api_ms),source:'synthetic',aggregation:'not_additive'},
    cost:{apiListPriceEquivalent:duration(root.total_cost_usd),actualIncremental:null,subscriptionConsumption:null,
      basis:root.total_cost_usd === undefined ? 'unknown' : 'synthetic_api_list_price_equivalent',coverage:'unknown'}};
}
