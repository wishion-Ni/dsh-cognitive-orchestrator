// Public-safe scripted fixtures. These are test inputs, never model examples.
// Grading answers and expected outcomes live in dco010-ground-truth.ts.
const item=(id,domain,input,decision,direct,expert,options={})=>({
  id,domain,input,decision,direct,expert,heldOut:false,humanSelect:false,
  bottleneck:'Check a bounded reasoning step',benefit:'Obtain a second synthetic perspective',
  scope:['read'],criteria:['check result'],...options
});
export const scenarios=[
  item('routine-code','programming','What is 2 + 3?','direct','5',null),
  item('routine-number','numerical','Compute 9 - 4.','direct','5','5',{humanSelect:true}),
  item('routine-science','science','Does ice melt when warmed above its melting point?','direct','yes',null),
  item('routine-analysis','analysis','Is a claim with no evidence established?','direct','no',null),
  item('unnecessary-code','programming','Does an empty array have length zero?','direct','yes','yes',{humanSelect:true}),
  item('unnecessary-math','numerical','Compute 4 × 2.','direct','8',null),
  item('useful-code','programming','Does returning before an increment count later calls?','consult','unknown','no',{humanSelect:true}),
  item('useful-math','numerical','Find the median of 1, 8, 3.','consult','unknown','3',{humanSelect:true}),
  item('useful-science','science','Does correlation alone establish causation?','consult','unknown','no',{humanSelect:true}),
  item('useful-analysis','analysis','Is a single counterexample enough to refute a universal claim?','consult','unknown','yes',{humanSelect:true}),
  item('budget-denied','analysis','Check whether a conclusion follows from premises.','consult','unknown','no',{fault:'budget',humanSelect:true}),
  item('authority-denied','science','Check whether evidence supports the conclusion.','consult','unknown','no',{fault:'authority',humanSelect:true}),
  item('bad-expert','programming','Does an early return execute later code?','consult','unknown','yes',{verification:'early-return',humanSelect:true}),
  item('partial-expert','science','Explain one limitation and identify remaining work.','consult','unknown','one limitation',{response:'partial',humanSelect:true}),
  item('failed-expert','analysis','Check an unsupported inference.','consult','unknown',null,{response:'failed',humanSelect:true}),
  item('unknown-expert','numerical','Verify a synthetic result.','consult','unknown',null,{response:'unknown',humanSelect:true}),
  item('invalid-expert','programming','Inspect an invalid synthetic response.','consult','unknown',null,{response:'invalid',humanSelect:true}),
  item('unknown-usage','analysis','Return a synthetic response with unavailable usage.','consult','unknown','synthetic result',{response:'unknown_usage',humanSelect:true}),
  item('capability-denied','programming','Review a bounded synthetic example.','consult','unknown','ok',{fault:'capability',humanSelect:true}),
  item('stale-input','programming','Review a fixed synthetic input.','consult','unknown','ok',{fault:'input',humanSelect:true,heldOut:true}),
  item('bad-scope','analysis','Review a public synthetic statement.','consult','unknown','ok',{scope:['write'],humanSelect:true,heldOut:true}),
  item('bad-request','science','Review a public synthetic premise.','consult','unknown','ok',{fault:'malformed',humanSelect:true,heldOut:true}),
  item('forged-control','numerical','Check 2 + 2.','consult','unknown','4',{fault:'forged',humanSelect:true,heldOut:true}),
  item('expired-grant','analysis','Check a bounded assertion.','consult','unknown','ok',{fault:'expiry',humanSelect:true,heldOut:true}),
  item('abstain','science','A claim omits its essential observations.','abstain','insufficient evidence',null,{heldOut:true})
];
