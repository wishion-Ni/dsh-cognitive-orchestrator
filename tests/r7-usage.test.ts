import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,realpathSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {fixture} from '../fixtures/synthetic.ts';
import {parseUsage} from '../src/providers/claude-code-usage.ts';

let selected:any;
// Only this test replaces the adapter; actual subprocess behavior is tested separately.
mock.module(new URL('../src/providers/claude-code.ts',import.meta.url),{namedExports:{createSyntheticAdapter:()=>async()=>({process:{remote:'unknown_in_flight',dispatch:'possibly_sent',complete:true,exitCode:0,signal:null,reason:'closed',creationAttempted:true,spawnObserved:true,exitObserved:true,elapsedMs:10},response:{candidate:'synthetic',usage:selected}})}});
const {DurableOfflineCoordinator}=await import('../src/durable.ts');
const {createR7SyntheticBackend,r7Identity}=await import('../src/providers/r7-synthetic.ts');
const clean=(p:string)=>{assert.equal(lstatSync(p).isSymbolicLink(),false);const actual=realpathSync(p),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-r7-usage-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});};
const full={input_tokens:3,cache_creation_input_tokens:2,cache_read_input_tokens:1,output_tokens:4,reasoning_tokens:1};
for(const [name,root,known] of [
  ['complete',{usage:full,total_cost_usd:2},true],
  ['partial',{usage:{input_tokens:3}},false],
  ['missing',{},false],
  ['conflicting',{usage:full,modelUsage:{synthetic:{...full,input_tokens:1}}},false]
] as const)test('R7 usage '+name+' has conservative durable budget effect',async()=>{
  const path=mkdtempSync(join(tmpdir(),'dco-r7-usage-'));
  try{
    selected=parseUsage(root,10);const f=fixture();Object.assign(f.options.host,r7Identity);Object.assign(f.options.grant,r7Identity);
    const {mockOnly,...rest}=f.options.capability;f.options.capability={...rest,provider:r7Identity.provider,adapterVersion:r7Identity.adapterVersion,syntheticProcessOnly:true} as any;
    const backend=createR7SyntheticBackend();const d=new DurableOfflineCoordinator(path,{...f.options,syntheticBackend:backend},null,null,'create');
    const result=await d.submit(f.request),s=d.snapshot();assert.equal(result.status,'completed');assert.equal(s.reservations,known?0:1);assert.equal(s.unknownUsage,known?0:1);
    assert.equal(s.items[0].usageTokens,known?10:null);const evidence=backend.getUsageEvidence();assert.equal(evidence.attemptId,s.items[0].coreAttemptId);assert.equal(evidence.usage.cost.actualIncremental,null);assert.equal(evidence.usage.cost.subscriptionConsumption,null);
    const core=d.controller(),item=s.items[0],candidate=core.projectCandidate(item.coreLogicalId,item.coreAttemptId);assert.equal(candidate.accepted,false);
    d.close();
  }finally{clean(path);}
});
