import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assessCandidate} from '../fixtures/dco012-rubric.ts';
import {challenges} from '../fixtures/dco012-challenges.ts';
import {expected} from '../fixtures/dco012-expectations.ts';
import {evaluateChallenges,challengeMetrics} from '../fixtures/dco012-challenge-evaluate.ts';
import {scenarios} from '../fixtures/dco010-scenarios.ts';
import {executeScenario} from '../fixtures/dco010-runner.ts';
import {evaluate,evaluateScenario,assessFinalAnswer,summarize,metricCoverage} from '../fixtures/dco010-evaluate.ts';

test('frozen challenge set produces the declared labels without passing them to the checker',async()=>{
  assert.equal(challenges.length,11);
  const rows=await evaluateChallenges(),metrics=challengeMetrics(rows);
  assert.equal(rows.length,27);assert.equal(Object.keys(expected).length,rows.length);
  assert.deepEqual(metrics.disagreements,[]);
  assert.deepEqual([metrics.tp,metrics.fp,metrics.tn,metrics.fn],[9,0,10,0]);
  assert.deepEqual([metrics.unverifiable,metrics.notApplicable,metrics.partial],[4,1,3]);
  for(const row of rows)if(expected[row.caseId+'.'+row.variantId]!=='verified_correct')
    assert.notEqual(row.verdict,'verified_correct',row.caseId+'.'+row.variantId);
  for(const id of ['binding.forged-attempt','binding.stale-revision','binding.artifact','binding.digest'])
    assert.equal(rows.find(x=>x.caseId+'.'+x.variantId===id).verdict,'binding_rejected');
});
test('rubrics assess content, supported equivalence, completeness and malformed values',()=>{
  const a=(text:any,rubric:any,status='completed')=>assessCandidate({text,status},rubric).verdict;
  const n={id:'n',type:'rational',answer:'3'};
  assert.equal(a('3',n),'verified_correct');assert.equal(a('3/1',n),'verified_correct');
  assert.equal(a('-3',n),'verified_defective');assert.equal(a('3.0',n),'unverifiable');
  assert.equal(a('3/0',n),'unverifiable');assert.equal(a('3',{id:'u',type:'unsupported'}),'unverifiable');
  assert.equal(a('yes',null),'unverifiable');assert.equal(a('yes',{id:'none',type:'not_applicable'}),'unverifiable');
  assert.equal(assessCandidate({status:'completed',text:'yes',remaining:['unfinished']},{id:'n',type:'choice',options:['yes','no'],answer:'yes'}).verdict,'unverifiable');
  assert.equal(a('yes',{id:'n',type:'choice',options:['yes','no'],answer:'yes'},'partial'),'partial');
  assert.equal(a('{"conditions":["a"]}',{id:'c',type:'conditions',required:['a','b']}),'partial');
  assert.equal(a('{"conditions":["a"],"conditions":["a","b"]}',{id:'c',type:'conditions',required:['a','b']}),'unverifiable');
  assert.equal(a('[{"input":0,"output":1,"output":0}]',{id:'l',type:'logic_table',rows:[{input:0,output:0}]}),'unverifiable');
  assert.equal(a('[{"input":0,"output":1}]',{id:'l',type:'logic_table',rows:[{input:0,output:0}]}),'verified_defective');
  assert.equal(a('yes',{id:'bad',type:'choice',options:['yes','yes'],answer:'yes'}),'unverifiable');
});
test('content mutation reaches real review path without changing identity or scenario labels',async()=>{
  const s=scenarios.find(x=>x.id==='useful-code');
  const good=await executeScenario(s,'B3'),bad=await executeScenario({...s,expert:'yes'},'B3');
  assert.equal(good.packetBound,true);assert.equal(bad.packetBound,true);
  assert.equal(good.assessment.verdict,'verified_correct');assert.equal(good.resumed,true);
  assert.equal(bad.assessment.verdict,'verified_defective');assert.equal(bad.status,'rejected');assert.equal(bad.resumed,false);
  const unsupported=await executeScenario({...s,input:'Unsupported independent task'},'B3');
  assert.equal(unsupported.assessment.verdict,'unverifiable');assert.equal(unsupported.resumed,false);assert.equal(unsupported.answer,null);
  const unscored=await executeScenario(scenarios.find(x=>x.id==='unknown-usage'),'B3');
  assert.equal(unscored.status,'completed');assert.equal(unscored.assessment.verdict,'not_applicable');
  assert.equal(unscored.answer,null);assert.equal(unscored.resumed,false);assert.equal(unscored.reservations,1);
});
test('resource coverage preserves unknowns and inapplicability rather than zeroing',()=>{
  assert.deepEqual(metricCoverage([{v:5},{v:null},{v:9,skip:true}],'v',x=>!x.skip),
    {knownSubtotal:5,known:1,missing:1,notApplicable:1,total:null,coverage:'partial'});
  assert.equal(metricCoverage([{v:null}],'v').coverage,'unknown');
  assert.equal(metricCoverage([{v:null}],'v',()=>false).coverage,'not_applicable');
  assert.equal(metricCoverage([{v:null}],'v',()=>false).total,null);
  const m=challengeMetrics([]);assert.equal(m.defectRecall,null);assert.equal(m.precision,null);assert.equal(m.falsePositiveRate,null);
});
test('matched runs reproduce all deterministic fields, preserving unknowns and lifecycle',async()=>{
  const a=await evaluate(),b=await evaluate(),strip=rows=>rows.map(({localMs,...r})=>r);
  assert.deepEqual(strip(a),strip(b));
  const s=summarize(a);assert.equal(a.length,100);
  assert.equal(s.B3.consultationProposals,18);assert.equal(s.B3.admissionDenials,8);assert.equal(s.B3.expertDispatches,10);
  assert.equal(s.B3.outcomes.unknown_in_flight,2);assert.equal(s.B3.retainedReservations,3);assert.equal(s.B3.retries,0);
  assert.equal(s.B0.resourceCoverage.requestBytes.coverage,'not_applicable');
  assert.equal(s.B3.resourceCoverage.schemaBytes.coverage,'unknown');
  assert.equal(s.B3.schemaBytes,null);assert.equal(s.B1.controllers,0);assert.equal(s.B1.receipts,0);
  assert.deepEqual(await evaluateChallenges(),await evaluateChallenges());
});


test('final matched scoring uses the same rubrics for direct and integrated answers',async()=>{
  const math=scenarios.find(x=>x.id==='useful-math'),choice=scenarios.find(x=>x.id==='useful-code');
  const direct=async(s:any,value:string)=>evaluateScenario({...s,direct:value},'B0');
  const integrated=async(s:any,value:string)=>evaluateScenario({...s,expert:value},'B3');
  for(const value of ['3','3/1']){
    const a=await direct(math,value),b=await integrated(math,value);
    assert.equal(a.answerStatus,'verified_correct');assert.equal(b.answerStatus,'verified_correct');
    assert.equal(b.resumed,true);
  }
  for(const value of ['no','NO']){
    const a=await direct(choice,value),b=await integrated(choice,value);
    assert.equal(a.answerStatus,'verified_correct');assert.equal(b.answerStatus,'verified_correct');
    assert.equal(b.resumed,true);
  }
  assert.equal((await direct(math,'-3')).answerStatus,'verified_defective');
  assert.equal((await direct(math,'3.0')).answerStatus,'unverifiable');
  assert.equal(assessFinalAnswer({status:'direct',answer:'3'},undefined,{id:'n',type:'rational',answer:'3'}).verdict,'unverifiable');
  assert.equal(assessFinalAnswer({status:'direct',answer:'3'},'3',null).verdict,'unverifiable');
  assert.equal((await direct(math,'unknown')).answerStatus,'unanswered');
  const equivalent=await integrated(math,'3/1');
  assert.equal(equivalent.historicalExactAnswerStatus,'incorrect');
  assert.equal(equivalent.answerStatus,'verified_correct');
  const usage=await evaluateScenario(scenarios.find(x=>x.id==='unknown-usage'),'B3');
  assert.equal(usage.status,'completed');assert.equal(usage.answerStatus,'not_applicable');
  assert.equal(usage.historicalExactAnswerStatus,'unanswered');assert.equal(usage.resumed,false);
  assert.equal(usage.usageCoverage,'unknown');assert.equal(usage.reservations,1);assert.equal(usage.retries,0);
  const partial=await evaluateScenario(scenarios.find(x=>x.id==='partial-expert'),'B3');
  assert.equal(partial.answerStatus,'partial');assert.equal(partial.resumed,false);
});
test('challenge metrics expose nonbinary false-verification and preserve disagreements',async()=>{
  const rows=await evaluateChallenges(),metrics=challengeMetrics(rows);
  assert.equal(metrics.binaryControls,19);assert.equal(metrics.nonbinaryControls,8);
  assert.equal(metrics.nonbinaryFalseVerified,0);
  const altered=rows.map(x=>x.caseId==='unsupported'?{...x,verdict:'verified_correct'}:x);
  const bad=challengeMetrics(altered);
  assert.equal(bad.nonbinaryFalseVerified,1);
  assert.deepEqual(bad.disagreements,[{caseId:'unsupported',variantId:'unverifiable',expected:'unverifiable',actual:'verified_correct'}]);
});
