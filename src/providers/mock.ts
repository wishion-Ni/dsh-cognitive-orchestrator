
import { validateResult } from '../contracts.ts';
export function syntheticUsage(kind='reported') {
  return kind==='unknown'
    ? {source:'unknown',unit:'tokens',observedAt:'2026-01-01T00:00:00.000Z',coverage:'unknown',inputTokens:null,outputTokens:null,reasoningTokens:null,estimatedCost:null,actualBilling:null}
    : {source:'reported',unit:'tokens',observedAt:'2026-01-01T00:00:00.000Z',coverage:'complete',inputTokens:10,outputTokens:8,reasoningTokens:3,estimatedCost:null,actualBilling:null};
}
export function syntheticResult(status='completed', opts={}) {
  const result={status,text:opts.text??'synthetic result',usage:syntheticUsage(opts.usage??'reported'),effects:opts.effects??'none',quiescence:opts.quiescence??'confirmed',remaining:opts.remaining??[],retryable:opts.retryable??false};
  validateResult(result); return result;
}
export class MockProvider {
  scenario; invocations=0; pending=[];
  constructor(scenario='success') { if(!['success','known_failure','before_send','ambiguous','unknown_usage','manual','unquiet','partial','timeout'].includes(scenario))throw Error('unknown mock scenario');this.scenario=scenario; }
  start(packet) {
    this.invocations++;
    if(this.scenario==='before_send') return {sent:false,result:Promise.resolve(null),dispose:()=>false};
    let result;
    if(['manual','timeout'].includes(this.scenario)) result=new Promise(resolve=>{this.pending.push(resolve);});
    else {
      let r= this.scenario==='known_failure' ? syntheticResult('failed',{retryable:true})
        : this.scenario==='ambiguous' ? syntheticResult('unknown',{usage:'unknown',effects:'unknown',quiescence:'unknown'})
        : this.scenario==='unknown_usage' ? syntheticResult('completed',{usage:'unknown'})
        : this.scenario==='unquiet' ? syntheticResult('completed',{quiescence:'unknown',effects:'unknown'})
        : this.scenario==='partial' ? syntheticResult('partial',{remaining:['finish remaining synthetic work']})
        : syntheticResult('completed');
      result=Promise.resolve(r);
    }
    return {sent:true,result,dispose:()=>false};
  }
  isQuiescent() { return this.pending.length===0; }
  resolve(result=syntheticResult()) { if(!this.pending.length)throw Error('no pending mock');let resolve=this.pending.shift();resolve(result); }
}
