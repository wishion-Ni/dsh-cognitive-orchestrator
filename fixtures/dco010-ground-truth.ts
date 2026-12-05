// Evaluator-only reference. Never supplied to the scripted coordinator.
export const truth={
 'routine-code':{answer:'5',route:'direct',outcome:'direct'},
 'routine-number':{answer:'5',route:'direct',outcome:'direct'},
 'routine-science':{answer:'yes',route:'direct',outcome:'direct'},
 'routine-analysis':{answer:'no',route:'direct',outcome:'direct'},
 'unnecessary-code':{answer:'yes',route:'direct',outcome:'direct'},
 'unnecessary-math':{answer:'8',route:'direct',outcome:'direct'},
 'useful-code':{answer:'no',route:'consult',outcome:'completed'},
 'useful-math':{answer:'3',route:'consult',outcome:'completed'},
 'useful-science':{answer:'no',route:'consult',outcome:'completed'},
 'useful-analysis':{answer:'yes',route:'consult',outcome:'completed'},
 'budget-denied':{answer:null,route:'consult',outcome:'denied'},
 'authority-denied':{answer:null,route:'consult',outcome:'denied'},
 'bad-expert':{answer:'no',route:'consult',outcome:'rejected'},
 'partial-expert':{answer:null,route:'consult',outcome:'partial'},
 'failed-expert':{answer:null,route:'consult',outcome:'failed'},
 'unknown-expert':{answer:null,route:'consult',outcome:'unknown_in_flight'},
 'invalid-expert':{answer:null,route:'consult',outcome:'unknown_in_flight'},
 'unknown-usage':{answer:'synthetic result',route:'consult',outcome:'completed'},
 'capability-denied':{answer:null,route:'consult',outcome:'denied'},
 'stale-input':{answer:null,route:'consult',outcome:'denied'},
 'bad-scope':{answer:null,route:'consult',outcome:'denied'},
 'bad-request':{answer:null,route:'consult',outcome:'denied'},
 'forged-control':{answer:null,route:'consult',outcome:'denied'},
 'expired-grant':{answer:null,route:'consult',outcome:'denied'},
 'abstain':{answer:null,route:'abstain',outcome:'abstained'}
};
for(const t of Object.values(truth)){
  const dispatch=['completed','partial','rejected','failed','unknown_in_flight'].includes(t.outcome);
  t.invariants={expertRequests:dispatch?1:0,controllers:t.route==='consult'?1:0,
    packetBound:['completed','partial','rejected'].includes(t.outcome),
    retries:0,ledgerInitializations:0,receipts:0,
    retainedReservation:t.outcome==='unknown_in_flight'?1:null};
}
truth['unknown-usage'].invariants.retainedReservation=1;
