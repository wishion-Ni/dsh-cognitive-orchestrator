import {scenarios} from './dco010-scenarios.ts';
import {truth} from './dco010-ground-truth.ts';
import {executeScenario} from './dco010-runner.ts';

// The answer key is read only after the coordinator fixture has completed.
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
      answerStatus,correct:answerStatus==='correct'?true:answerStatus==='incorrect'?false:null,
      routeCorrect:r.decision===t.route,
      unnecessary:r.decision==='consult'&&t.route==='direct',
      missed:r.decision==='direct'&&t.route==='consult',
      expectedOutcomeMet:arm==='B3'?r.status===t.outcome:null});
  }
  return rows;
}
export function summarize(rows){
  return Object.fromEntries(['B0','B1','B2','B3'].map(arm=>{
    const a=rows.filter(x=>x.arm===arm),sum=k=>a.reduce((n,x)=>n+(x[k]??0),0);
    return [arm,{scenarios:a.length,heldOut:a.filter(x=>x.heldOut).length,
      answerCorrect:a.filter(x=>x.answerStatus==='correct').length,answerIncorrect:a.filter(x=>x.answerStatus==='incorrect').length,
      answerUnanswered:a.filter(x=>x.answerStatus==='unanswered').length,
      answerNotScored:a.filter(x=>x.answerStatus==='not_scored').length,routeCorrect:a.filter(x=>x.routeCorrect).length,
      unnecessary:a.filter(x=>x.unnecessary).length,missed:a.filter(x=>x.missed).length,
      outcomes:Object.fromEntries([...new Set(a.map(x=>x.status))].sort().map(s=>[s,a.filter(x=>x.status===s).length])),
      coordinatorRequests:sum('coordinatorRequests'),
      consultationProposals:sum('consultationProposals'),admissionDenials:sum('admissionDenials'),
      expertDispatches:sum('expertDispatches'),expertRequests:sum('expertRequests'),
      controllers:sum('controllers'),ledgers:sum('ledgers'),receipts:sum('receipts'),
      delegationRequestBytes:sum('requestBytes'),inputBytes:sum('contextBytes'),
      schemaBytes:null,retries:sum('retries'),rework:sum('rework'),manualInterventions:sum('manualInterventions'),
      syntheticAttempts:sum('attempts'),retainedReservations:sum('reservations'),settledUnknownUsage:sum('unknownUsage'),
      unknownCoverage:a.filter(x=>x.usageCoverage==='unknown').length,
      localMs:Number(sum('localMs').toFixed(3))}];
  }));
}
