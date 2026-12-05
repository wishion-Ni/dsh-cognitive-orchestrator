import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../fixtures/synthetic.ts';
import {OfflineController} from '../src/run.ts';
import {syntheticResult} from '../src/providers/mock.ts';
import {validateRequest} from '../src/contracts.ts';
import {checkSyntheticReview} from '../fixtures/dco011-review.ts';
import {classifyAnswer,evaluate,summarize} from '../fixtures/dco010-evaluate.ts';
import {createManagedDcoToolPlugin} from '../src/dsh/managed-tool.ts';

async function candidate(){
  const f=fixture('manual'),c=new OfflineController(f.options),pending=c.submit(f.request);
  c.resolveMock(syntheticResult('completed',{text:'no'}));
  const x=await pending,packet=c.inspectSyntheticTransfer();
  const proposal={revision:x.manifest.revision,logicalId:x.logicalId,attemptId:x.attemptId,
    artifactId:x.manifest.artifactId,sha256:x.manifest.sha256,reviewer:'independent-fixture',
    criteria:[...packet.request.acceptanceCriteria],verdict:'REVISE'};
  return {c,x,packet,proposal};
}
test('review target comes from the trusted current controller packet and candidate',async()=>{
  const {c,proposal}=await candidate();
  assert.equal(checkSyntheticReview(c,proposal).verdict,'REVISE');
  for(const [k,v] of Object.entries({logicalId:'forged-logical',attemptId:'forged-attempt',
    artifactId:'forged-artifact',sha256:'0'.repeat(64),revision:'other-revision',reviewer:'implementer'})){
    assert.throws(()=>checkSyntheticReview(c,{...proposal,[k]:v}),k);
  }
  assert.throws(()=>checkSyntheticReview(c,{...proposal,criteria:['unrelated criterion']}));
  c.changeInput('note','changed after dispatch');
  assert.throws(()=>checkSyntheticReview(c,proposal));
});
test('existing request modes retain exact host authority, scope and budget boundaries',async()=>{
  let tool;
  createManagedDcoToolPlugin({startManaged(){}},x=>x,()=>undefined).apply({tools:{register:x=>{tool=x;}}});
  assert.deepEqual(Object.keys(tool.parameters),['request']);
  assert.equal(tool.parameters.request.type,'string');assert.equal(tool.parameters.request.required,true);
  for(const mode of ['consult','critique','review','solve']){
    const f=fixture(),request={...f.request,mode};
    assert.doesNotThrow(()=>validateRequest(request));
    assert.throws(()=>validateRequest({...request,grant:'forged'}));
    const allowed=new OfflineController(f.options),completed=await allowed.submit(request);
    assert.equal(completed.status,'completed');
    assert.equal(allowed.inspectSyntheticTransfer().request.mode,mode);
    const c=new OfflineController(f.options);
    assert.throws(()=>c.submit({...request,requestedScope:['write']}));
    assert.equal(c.snapshot().providerCalls,0);
  }
  const f=fixture();f.options.budget={...f.options.budget,maxAttempts:1,maxDelegations:1,reviewReserve:1};
  const c=new OfflineController(f.options);assert.throws(()=>c.submit(f.request));assert.equal(c.snapshot().providerCalls,0);
});
test('grading separates unanswered, incorrect, correct and unscored',()=>{
  assert.equal(classifyAnswer(null,'5'),'unanswered');
  assert.equal(classifyAnswer('','5'),'unanswered');
  assert.equal(classifyAnswer('4','5'),'incorrect');
  assert.equal(classifyAnswer('5','5'),'correct');
  assert.equal(classifyAnswer(null,null),'not_scored');
});
test('existing synthetic cases separate proposal, denial and actual mock dispatch',async()=>{
  const rows=await evaluate(),sum=summarize(rows),b3=rows.filter(x=>x.arm==='B3');
  assert.equal(b3.length,25);
  assert.equal(sum.B3.consultationProposals,18);
  assert.equal(sum.B3.admissionDenials,8);
  assert.equal(sum.B3.expertDispatches,10);
  assert.equal(sum.B3.consultationProposals,sum.B3.admissionDenials+sum.B3.expertDispatches);
  for(const id of ['budget-denied','authority-denied','bad-scope','stale-input']){
    const r=b3.find(x=>x.id===id);assert.equal(r.consultationProposals,1);assert.equal(r.admissionDenials,1);assert.equal(r.expertDispatches,0);
  }
  const partial=b3.find(x=>x.id==='partial-expert'),unknown=b3.find(x=>x.id==='unknown-expert');
  assert.equal(partial.status,'partial');assert.equal(partial.resumed,false);assert.ok(partial.handoff.length);
  assert.equal(unknown.status,'unknown_in_flight');assert.equal(unknown.reservations,1);assert.equal(unknown.retries,0);
  assert.equal(b3.find(x=>x.id==='bad-expert').answerStatus,'unanswered');
});
test('programming, scientific and analytical cases resume only with bound synthetic findings',async()=>{
  const rows=(await evaluate()).filter(x=>x.arm==='B3');
  for(const [id,answer] of [['useful-code','no'],['useful-science','no'],['useful-analysis','yes']]){
    const r=rows.find(x=>x.id===id);assert.equal(r.status,'completed');assert.equal(r.packetBound,true);
    assert.equal(r.answer,answer);assert.equal(r.resumed,true);assert.equal(r.expertDispatches,1);
  }
});
