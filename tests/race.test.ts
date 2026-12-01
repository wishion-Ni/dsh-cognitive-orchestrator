
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OfflineController} from '../src/run.ts';
import {syntheticResult} from '../src/providers/mock.ts';
import {fixture} from '../fixtures/synthetic.ts';

test('late reconciled A cannot fence, displace or overcharge newer B',async()=>{
  const f=fixture('manual'),c=new OfflineController(f.options);
  const pendingA=c.submit(f.request);
  assert.equal(c.cancel(),true);
  const a=await pendingA;
  assert.equal(a.status,'cancelled');

  // resolveMock synchronously removes the pending resolver and queues A's callback.
  c.resolveMock(syntheticResult('completed',{text:'late candidate A'}));
  c.reconcileSynthetic({quiescence:'confirmed',effects:'none'});

  // No await here: B must be admitted before A's queued callback runs.
  const pendingB=c.submit({...f.request,objective:'distinct candidate B'});
  const before=c.snapshot();
  assert.equal(before.inFlight,true);
  assert.equal(before.currentPhase,'running');
  assert.equal(before.providerCalls,2);
  assert.equal(before.attempts,2);
  assert.equal(before.delegations,2);
  assert.equal(before.reservations,2);
  assert.equal(before.unknownUsage,1);

  await Promise.resolve();
  const after=c.snapshot();
  for(const key of ['inFlight','currentPhase','providerCalls','attempts','delegations','reservations','unknownUsage'])
    assert.equal(after[key],before[key],key+' changed by stale A callback');
  assert.deepEqual(after.quarantine,[{logicalId:a.logicalId,attemptId:a.attemptId,reason:'late_after_reconciliation'}]);

  c.resolveMock(syntheticResult('completed',{text:'valid candidate B'}));
  const b=await pendingB;
  assert.equal(b.status,'completed');
  assert.notEqual(b.logicalId,a.logicalId);
  assert.equal(c.integrate(b.logicalId).integrated,true);
  const done=c.snapshot();
  assert.equal(done.inFlight,false);
  assert.equal(done.providerCalls,2);
  assert.equal(done.attempts,2);
  assert.equal(done.delegations,2);
  assert.equal(done.reservations,1);
  assert.equal(done.unknownUsage,1);
  assert.equal(done.quarantine.length,1);
  assert.equal(done.events.filter(e=>e.type==='dispatching').length,2);
  assert.equal(done.events.filter(e=>e.type==='completed').length,1);
});
