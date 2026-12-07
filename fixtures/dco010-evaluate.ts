import {scenarios} from './dco010-scenarios.ts';
import {truth} from './dco010-ground-truth.ts';
import {executeScenario} from './dco010-runner.ts';
import {assessCandidate} from './dco012-rubric.ts';
import {rubricForInput} from './dco012-references.ts';

// The old exact comparator is retained only as the historical reporting axis.
export function classifyAnswer(answer,reference){
  if(reference===null)return 'not_scored';
  if(answer===null||answer===undefined||typeof answer==='string'&&!answer.trim())return 'unanswered';
  return answer===reference?'correct':'incorrect';
}

export function assessFinalAnswer(result:any,reference:any,rubric:any){
  // Applicability is assessed even when there is deliberately no integrated answer.
  if(rubric?.type==='not_applicable')return assessCandidate({status:'completed',text:''},rubric);
  if(result.status==='partial')return {verdict:'partial',reason:'incomplete handoff',
    basis:'synthetic lifecycle',rubricId:rubric?.id??null};
  if(reference===undefined)return {verdict:'unverifiable',reason:'missing evaluator reference',
    basis:'author-created synthetic reference',rubricId:rubric?.id??null};
  if(reference===null)return {verdict:'not_scored',reason:'no substantive reference',
    basis:'author-created synthetic reference',rubricId:rubric?.id??null};
  if(result.answer===null||result.answer===undefined||typeof result.answer==='string'&&!result.answer.trim())
    return {verdict:'unanswered',reason:'no integrated or direct answer',
      basis:'synthetic lifecycle',rubricId:rubric?.id??null};
  return assessCandidate({status:'completed',text:result.answer},rubric);
}

// Candidate creation completes before any evaluator reference is read.
export async function evaluateScenario(s:any,arm:string){
  const r=await executeScenario(s,arm),t=truth[s.id];
  if(!t)throw Error('missing evaluator reference');
  const historicalExactAnswerStatus=classifyAnswer(r.answer,t.answer);
  const answerAssessment=assessFinalAnswer(r,t.answer,rubricForInput(s.input));
  const answerStatus=answerAssessment.verdict;
  return {...r,heldOut:s.heldOut,expectedRoute:t.route,expectedOutcome:t.outcome,
    answerStatus,answerAssessment,historicalExactAnswerStatus,
    historicalReferenceId:'legacy-answer-'+s.id,
    correct:answerStatus==='verified_correct'?true:answerStatus==='verified_defective'?false:null,
    routeCorrect:r.decision===t.route,
    unnecessary:r.decision==='consult'&&t.route==='direct',
    missed:r.decision==='direct'&&t.route==='consult',
    expectedOutcomeMet:arm==='B3'?r.status===t.outcome:null,
    resourceSource:{counters:'synthetic-scripted',requestBytes:'observed-local-serialization',
      inputBytes:'observed-local-serialization',schemaBytes:'unknown',usage:r.usageSource,
      realTokens:'unknown',quota:'unknown',billing:'unknown',latency:'local-only'}};
}
export async function evaluate(){
  const rows=[];
  for(const arm of ['B0','B1','B2','B3'])for(const s of scenarios)rows.push(await evaluateScenario(s,arm));
  return rows;
}
// Null is unknown unless the metric is explicitly inapplicable to that row.
export function metricCoverage(rows:any[],key:string,applicable=(x:any)=>true){
  let knownSubtotal=0,known=0,missing=0,notApplicable=0;
  for(const row of rows){
    if(!applicable(row)){notApplicable++;continue;}
    const v=row[key];
    if(typeof v==='number'&&Number.isFinite(v)){knownSubtotal+=v;known++;}
    else missing++;
  }
  return {knownSubtotal,known,missing,notApplicable,total:missing||!known?null:knownSubtotal,
    coverage:missing?(known?'partial':'unknown'):(known?'complete':'not_applicable')};
}
export function summarize(rows){
  return Object.fromEntries(['B0','B1','B2','B3'].map(arm=>{
    const a=rows.filter(x=>x.arm===arm);
    const counts=['coordinatorRequests','consultationProposals','admissionDenials','expertDispatches','expertRequests',
      'controllers','ledgers','receipts','retries','rework','manualInterventions','attempts','reservations','unknownUsage'];
    const resource=Object.fromEntries(counts.map(k=>[k,metricCoverage(a,k)]));
    resource.requestBytes=metricCoverage(a,'requestBytes',x=>x.decision==='consult');
    resource.contextBytes=metricCoverage(a,'contextBytes');
    resource.schemaBytes=metricCoverage(a,'schemaBytes');
    const total=(k:string)=>resource[k].total;
    const local=metricCoverage(a,'localMs');
    return [arm,{scenarios:a.length,heldOut:a.filter(x=>x.heldOut).length,
      answerCorrect:a.filter(x=>x.answerStatus==='verified_correct').length,answerIncorrect:a.filter(x=>x.answerStatus==='verified_defective').length,
      answerUnanswered:a.filter(x=>x.answerStatus==='unanswered').length,answerNotScored:a.filter(x=>x.answerStatus==='not_scored').length,
      answerUnverifiable:a.filter(x=>x.answerStatus==='unverifiable').length,answerPartial:a.filter(x=>x.answerStatus==='partial').length,
      answerNotApplicable:a.filter(x=>x.answerStatus==='not_applicable').length,
      historicalExact:{correct:a.filter(x=>x.historicalExactAnswerStatus==='correct').length,incorrect:a.filter(x=>x.historicalExactAnswerStatus==='incorrect').length,
        unanswered:a.filter(x=>x.historicalExactAnswerStatus==='unanswered').length,notScored:a.filter(x=>x.historicalExactAnswerStatus==='not_scored').length,
        total:a.length},
      routeCorrect:a.filter(x=>x.routeCorrect).length,unnecessary:a.filter(x=>x.unnecessary).length,missed:a.filter(x=>x.missed).length,
      outcomes:Object.fromEntries([...new Set(a.map(x=>x.status))].sort().map(s=>[s,a.filter(x=>x.status===s).length])),
      assessments:Object.fromEntries([...new Set(a.filter(x=>x.assessment).map(x=>x.assessment.verdict))].sort().map(s=>[s,a.filter(x=>x.assessment?.verdict===s).length])),
      coordinatorRequests:total('coordinatorRequests'),consultationProposals:total('consultationProposals'),
      admissionDenials:total('admissionDenials'),expertDispatches:total('expertDispatches'),expertRequests:total('expertRequests'),
      controllers:total('controllers'),ledgers:total('ledgers'),receipts:total('receipts'),
      delegationRequestBytes:total('requestBytes'),inputBytes:total('contextBytes'),schemaBytes:total('schemaBytes'),
      retries:total('retries'),rework:total('rework'),manualInterventions:total('manualInterventions'),
      syntheticAttempts:total('attempts'),retainedReservations:total('reservations'),settledUnknownUsage:total('unknownUsage'),
      unknownCoverage:a.filter(x=>x.usageCoverage==='unknown').length,
      resourceCoverage:resource,localMs:local.total===null?null:Number(local.total.toFixed(3))}];
  }));
}
