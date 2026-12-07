import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scenarios} from '../fixtures/dco010-scenarios.ts';
import {truth} from '../fixtures/dco010-ground-truth.ts';
import {executeScenario} from '../fixtures/dco010-runner.ts';
import {evaluate,summarize} from '../fixtures/dco010-evaluate.ts';

test('matched public fixtures have separate author-created references and a held-out subset',()=>{
  assert.ok(scenarios.length>=16);
  assert.equal(new Set(scenarios.map(s=>s.id)).size,scenarios.length);
  assert.ok(scenarios.filter(s=>s.heldOut).length>=4);
  assert.deepEqual(new Set(scenarios.map(s=>s.domain)),new Set(['programming','numerical','science','analysis']));
  for(const s of scenarios){assert.ok(truth[s.id]);assert.ok(s.input&&s.decision&&s.criteria.length);
    assert.equal(Object.hasOwn(s,'reference'),false);assert.equal(Object.hasOwn(s,'expectedOutcome'),false);}
});
test('scripted adaptive loop meets each scenario expected outcome',async()=>{
  for(const s of scenarios){const r=await executeScenario(s,'B3');assert.equal(r.status,truth[s.id].outcome,s.id);
    const expected=truth[s.id].invariants;
    assert.equal(r.expertRequests,expected.expertRequests,s.id);assert.equal(r.controllers,expected.controllers,s.id);
    assert.equal(r.packetBound,expected.packetBound,s.id);assert.equal(r.retries,expected.retries,s.id);
    assert.equal(r.ledgers,expected.ledgerInitializations,s.id);assert.equal(r.receipts,expected.receipts,s.id);
    if(expected.retainedReservation!==null)assert.equal(r.reservations,expected.retainedReservation,s.id);
    if(r.status==='direct'||r.status==='abstained'){
      assert.equal(r.coordinatorRequests,1);assert.equal(r.controllers,0);assert.equal(r.expertRequests,0);
      assert.equal(r.ledgers,0);assert.equal(r.receipts,0);
    }
    if(r.status==='denied'){assert.equal(r.expertRequests,0);assert.equal(r.attempts,0);}
    if(r.status==='completed'&&s.id!=='unknown-usage'){assert.equal(r.packetBound,true);assert.equal(r.resumed,true);assert.equal(r.answer,truth[s.id].answer);}
    if(s.id==='unknown-usage'){assert.equal(r.status,'completed');assert.equal(r.assessment.verdict,'not_applicable');assert.equal(r.resumed,false);assert.equal(r.answer,null);}
    if(r.status==='partial'){assert.equal(r.packetBound,true);assert.deepEqual(r.handoff,['finish remaining synthetic work']);assert.equal(r.resumed,false);}
    if(r.status==='rejected'){assert.equal(r.packetBound,true);assert.equal(r.defectDetected,true);assert.equal(r.independentReview,'REVISE');assert.equal(r.resumed,false);assert.equal(r.answer,null);}
    if(r.status==='unknown_in_flight'){assert.equal(r.expertRequests,1);assert.equal(r.reservations,1);assert.equal(r.usageSource,'unknown');assert.equal(r.retries,0);}
  }
});
test('four matched arms retain failures, unknowns and designated held-out rows',async()=>{
  const rows=await evaluate(),sum=summarize(rows);
  assert.equal(rows.length,scenarios.length*4);
  for(const arm of ['B0','B1','B2','B3'])assert.equal(rows.filter(x=>x.arm===arm).length,scenarios.length);
  assert.equal(sum.B0.coordinatorRequests,scenarios.length);assert.equal(sum.B1.coordinatorRequests,scenarios.length);
  assert.equal(sum.B0.expertRequests,0);assert.equal(sum.B1.expertRequests,0);
  assert.equal(sum.B1.controllers,0);assert.equal(sum.B1.ledgers,0);assert.equal(sum.B1.receipts,0);
  assert.ok(sum.B2.unnecessary>0);assert.equal(sum.B3.unnecessary,0);
  assert.equal(sum.B3.outcomes.unknown_in_flight,2);assert.equal(sum.B3.outcomes.failed,1);
  assert.equal(sum.B3.retainedReservations,3);assert.equal(sum.B3.schemaBytes,null);
  assert.equal(sum.B3.unknownCoverage,3);assert.equal(sum.B3.settledUnknownUsage,1);
  assert.ok(rows.filter(x=>x.arm==='B3'&&x.heldOut).every(x=>x.expectedOutcomeMet));
});
test('independent fixture check responds to changed expert content',async()=>{
  const planted=scenarios.find(x=>x.id==='bad-expert');
  const wrong=await executeScenario(planted,'B3'),correct=await executeScenario({...planted,expert:'no'},'B3');
  assert.equal(wrong.status,'rejected');assert.equal(wrong.independentReview,'REVISE');assert.equal(wrong.resumed,false);
  assert.equal(correct.status,'completed');assert.equal(correct.answer,'no');assert.equal(correct.resumed,true);
});
test('each authority, scope, input and request failure has the expected boundary',async()=>{
  const expected={'budget-denied':'budget or review reserve exhausted','authority-denied':'unverified auth',
    'capability-denied':'scope denied','stale-input':'input changed','bad-scope':'scope denied',
    'bad-request':'invalid mode','forged-control':'DelegationRequest: missing, unknown, or invalid fields',
    'expired-grant':'expired/revoked/stale'};
  for(const [id,reason] of Object.entries(expected)){
    const r=await executeScenario(scenarios.find(s=>s.id===id),'B3');
    assert.equal(r.denialReason,reason,id);assert.equal(r.expertRequests,0,id);
  }
});
