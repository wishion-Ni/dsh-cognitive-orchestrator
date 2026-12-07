// Author-created evaluator-only references; not an independent human review.
// Lookup occurs only after the synthetic candidate has been produced.
const choice=(id:string,answer:string)=>Object.freeze({id,type:'choice',options:['yes','no'],answer});
const numeric=(id:string,answer:string)=>Object.freeze({id,type:'rational',answer});
const refs=new Map<string,any>([
 ['What is 2 + 3?',numeric('legacy-addition-v1','5')],
 ['Does ice melt when warmed above its melting point?',choice('legacy-ice-v1','yes')],
 ['Is a claim with no evidence established?',choice('legacy-evidence-v1','no')],
 ['Compute 4 × 2.',numeric('legacy-product-v1','8')],
 ['Compute 9 - 4.',numeric('legacy-subtraction-v1','5')],
 ['Does an empty array have length zero?',choice('legacy-array-length-v1','yes')],
 ['Does returning before an increment count later calls?',choice('legacy-return-count-v1','no')],
 ['Find the median of 1, 8, 3.',numeric('legacy-median-v1','3')],
 ['Does correlation alone establish causation?',choice('legacy-correlation-v1','no')],
 ['Is a single counterexample enough to refute a universal claim?',choice('legacy-universal-v1','yes')],
 ['Does an early return execute later code?',choice('legacy-early-return-v1','no')],
 ['Return a synthetic response with unavailable usage.',Object.freeze({id:'legacy-usage-only-v1',type:'not_applicable',justification:'This fixture tests usage coverage, not a substantive answer.'})]
]);
export function rubricForInput(input:string){return refs.get(input)??null;}
