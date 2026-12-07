import {scenarios} from './dco010-scenarios.ts';
import {truth} from './dco010-ground-truth.ts';
import {executeScenario} from './dco010-runner.ts';

// Grading references are read after the coordinator fixture has completed.
export function classifyAnswer(answer,reference){
  if(reference===null)return 'not_scored';
  if(answer===null||answer===undefined||typeof answer==='string'&&!answer.trim())return 'unanswered';
  return answer===reference?'correct':'incorrect';
}
export async function evaluate(){
  const rows=[];
  for(const arm of ['B0','B1','B2','B3'])for(const s of scenarios){
    const r=await executeScenario(s,arm),t=truth[s.id];
    if(!t)throw Error('missing evaluator reference');
    const answerStatus=classifyAnswer(r.answer,t.answer);
    rows.push({...r,heldOut:s.heldOut,expectedRoute:t.route,expectedOutcome:t.outcome,
      answerStatus,answerAssessment:{result:answerStatus,referenceId:'legacy-answer-'+s.id,
        basis:'author-created synthetic reference',reason:t.answer===null?'no substantive reference':
          answerStatus==='unanswered'?'no integrated answer':'exact reference comparison'},
      correct:answerStatus==='correct'?true:answerStatus==='incorrect'?false:null,
      routeCorrect:r.decision===t.route,
      unnecessary:r.decision==='consult'&&t.route==='direct',
      missed:r.decision==='direct'&&t.route==='consult',
      expectedOutcomeMet:arm==='B3'?r.status===t.outcome:null,
      resourceSource:{counters:'synthetic-scripted',requestBytes:'observed-local-serialization',
        inputBytes:'observed-local-serialization',schemaBytes:'unknown',usage:r.usageSource,
        realTokens:'unknown',quota:'unknown',billing:'unknown',latency:'local-only'}});
  }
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
      answerCorrect:a.filter(x=>x.answerStatus==='correct').length,answerIncorrect:a.filter(x=>x.answerStatus==='incorrect').length,
      answerUnanswered:a.filter(x=>x.answerStatus==='unanswered').length,answerNotScored:a.filter(x=>x.answerStatus==='not_scored').length,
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
