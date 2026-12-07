import {performance} from 'node:perf_hooks';
import {fixture} from './synthetic.ts';
import {OfflineController,routeOffline} from '../src/delegate.ts';
import {digest} from '../src/contracts.ts';
import {checkSyntheticReview} from './dco011-review.ts';
import {syntheticResult} from '../src/providers/mock.ts';

import {assessCandidate} from './dco012-rubric.ts';
import {rubricForInput} from './dco012-references.ts';

// The assessment runs only after the candidate has been produced. Rubrics and
// expected labels are never parameters to the scripted coordinator.
// A fixture driver of the accepted core, not a second controller or provider.
// The evaluator's reference and expected route are deliberately not parameters.
export async function executeScenario(s,arm) {
  if(!['B0','B1','B2','B3'].includes(arm))throw Error('invalid arm');
  const start=performance.now();
  const decision=arm==='B3'?s.decision:arm==='B2'&&s.humanSelect?'consult':'direct';
  const result={id:s.id,arm,decision,status:'',answer:null,coordinatorRequests:1,
    expertRequests:0,controllers:0,ledgers:0,receipts:0,retries:0,rework:0,manualInterventions:arm==='B2'?1:0,
    requestBytes:null,contextBytes:Buffer.byteLength(s.input,'utf8'),schemaBytes:null,
    attempts:0,reservations:0,unknownUsage:0,usageSource:'not_applicable',usageCoverage:'not_applicable',
    localMs:0,defectDetected:false,independentReview:null,assessment:null,handoff:null,packetBound:false,resumed:false,denialReason:null};
  if(decision==='abstain'){result.status='abstained';}
  else if(decision==='direct'){
    const route=routeOffline(false,()=>{throw Error('direct initialized controller');},{});
    if(route.controllerCreated||route.providerCalls)throw Error('direct boundary');
    // The original fixture uses the literal `unknown` as an unanswered sentinel.
    result.status='direct';result.answer=s.direct==='unknown'?null:s.direct;
  }else{
    const f=fixture(s.response==='unknown'?'ambiguous':s.response==='failed'?'known_failure':s.response==='unknown_usage'?'unknown_usage':'manual');
    f.options.inputs.note=s.input;
    f.options.grant.inputHashes.note=digest(s.input);
    const request={...f.request,objective:s.input,bottleneck:s.bottleneck,facts:[s.benefit],
      requestedScope:[...s.scope],acceptanceCriteria:[...s.criteria]};
    if(s.fault==='budget')f.options.budget={...f.options.budget,maxAttempts:1,maxDelegations:1,reviewReserve:1};
    if(s.fault==='authority')f.options.grant.verification.auth='unknown';
    if(s.fault==='capability')f.options.capability.scopes=[];
    if(s.fault==='input')f.options.inputs.note+=' changed';
    if(s.fault==='expiry')f.options.grant.expiresAt='2026-01-01T00:00:00.000Z';
    if(s.fault==='malformed')request.mode='invalid';
    if(s.fault==='forged')request.grant='model-supplied';
    result.requestBytes=Buffer.byteLength(JSON.stringify(request),'utf8');
    result.controllers=1;
    const c=new OfflineController(f.options);
    let pending;
    try {pending=c.submit(request);} catch(e) {result.status='denied';result.denialReason=e.message;}
    if(pending){
      if(s.response==='invalid'){
        c.resolveMock({status:'completed',text:'missing required fields'});
      }else if(!['unknown','failed','unknown_usage'].includes(s.response)){
        c.resolveMock(syntheticResult(s.response==='partial'?'partial':'completed',{
          text:s.expert,remaining:s.response==='partial'?['finish remaining synthetic work']:[]
        }));
      }
      const x=await pending;
      result.status=x.status;
      result.expertRequests=c.snapshot().providerCalls;
      if(x.usage){result.usageSource=x.usage.source;result.usageCoverage=x.usage.coverage;}
      if(x.status==='completed'||x.status==='partial'){
        const packet=c.inspectSyntheticTransfer();
        result.packetBound=packet.attemptId===x.attemptId&&packet.logicalId===x.logicalId&&
          packet.inputContents.note===s.input&&packet.inputHashes.note===digest(s.input)&&
          x.manifest.sha256===digest(s.expert);
        const candidate=c.projectCandidate(x.logicalId,x.attemptId);
        result.coordinatorRequests++;
        result.assessment=assessCandidate(candidate,rubricForInput(s.input));
        const verdict=result.assessment.verdict==='verified_correct'?'PASS':
          result.assessment.verdict==='verified_defective'?'REVISE':'BLOCKED';
        const rr={revision:candidate.manifest.revision,logicalId:x.logicalId,attemptId:x.attemptId,
          artifactId:candidate.manifest.artifactId,sha256:candidate.manifest.sha256,
          reviewer:'independent-fixture-reviewer',criteria:[...s.criteria],verdict};
        result.independentReview=checkSyntheticReview(c,rr).verdict;
        if(result.assessment.verdict==='verified_defective'){
          result.defectDetected=true;result.rework=1;result.status='rejected';
        }else if(x.status==='partial'){
          result.handoff=c.handoff(x.logicalId,'independent fixture reviewer').remaining;
        }else if(result.assessment.verdict==='verified_correct'){
          c.integrate(x.logicalId);result.answer=candidate.text;result.resumed=true;
        }
        // Unverifiable or inapplicable content is not integrated; lifecycle remains completed.
      }
      if(x.status==='unknown_in_flight'){
        try{c.submit(request);throw Error('unexpected redispatch');}
        catch(e){if(e.message==='unexpected redispatch')throw e;}
      }
    }
    const snap=c.snapshot();result.expertRequests=snap.providerCalls;
    result.attempts=snap.attempts;result.reservations=snap.reservations;result.unknownUsage=snap.unknownUsage;
    if(snap.providerCalls&&result.usageSource==='not_applicable'){result.usageSource='unknown';result.usageCoverage='unknown';}
  }
  result.localMs=Number((performance.now()-start).toFixed(3));
  result.consultationProposals=decision==='consult'?1:0;
  result.admissionDenials=result.status==='denied'?1:0;
  result.expertDispatches=result.expertRequests;
  return result;
}
