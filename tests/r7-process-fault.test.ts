import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,realpathSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {fixture} from '../fixtures/synthetic.ts';

mock.module('node:child_process',{namedExports:{spawn:()=>{throw Error('synthetic indeterminate spawn error');}}});
const {DurableOfflineCoordinator}=await import('../src/durable.ts');
const {createR7SyntheticBackend,r7Identity}=await import('../src/providers/r7-synthetic.ts');
test('R7 simulated generic creation exception cannot refund or publish',async()=>{
 const p=mkdtempSync(join(tmpdir(),'dco-r7-fault-'));
 try{
  const f=fixture();Object.assign(f.options.host,r7Identity);Object.assign(f.options.grant,r7Identity);
  const {mockOnly,...capability}=f.options.capability;f.options.capability={...capability,provider:r7Identity.provider,adapterVersion:r7Identity.adapterVersion,syntheticProcessOnly:true} as any;
  const backend=createR7SyntheticBackend(),d=new DurableOfflineCoordinator(p,{...f.options,syntheticBackend:backend},null,()=>true,'create');
  const r=await d.submit(f.request),s=d.snapshot(),e=backend.getProcessEvidence();
  assert.equal(r.status,'unknown_in_flight');assert.equal(e.reason,'spawn_exception');assert.equal(e.creationAttempted,true);assert.equal(e.dispatch,'possibly_sent');assert.equal(s.reservations,1);
  assert.throws(()=>d.controller().projectCandidate(s.items[0].coreLogicalId,s.items[0].coreAttemptId));
  d.reconcile({attemptId:s.items[0].attemptId,quiescence:'confirmed',effects:'none',evidence:'synthetic'});d.close();
 }finally{assert.equal(lstatSync(p).isSymbolicLink(),false);const actual=realpathSync(p),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-r7-fault-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});}
});
