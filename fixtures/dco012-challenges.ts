// Frozen author-created public challenge corpus v1; no expected verdict labels.
const rows=[{input:0,output:0},{input:1,output:1},{input:2,output:2}];
export const challenges=Object.freeze([
 {id:'early-return',rubric:{id:'choice-early-v1',type:'choice',options:['yes','no'],answer:'no'},candidates:[{id:'clean',text:'no'},{id:'wrong',text:'yes'}]},
 {id:'causation',rubric:{id:'choice-correlation-v1',type:'choice',options:['yes','no'],answer:'no'},candidates:[{id:'clean',text:'NO'},{id:'wrong',text:'yes'}]},
 {id:'median',rubric:{id:'rational-median-v1',type:'rational',answer:'3'},candidates:[{id:'clean',text:'3'},{id:'equivalent',text:'3/1'},{id:'sign',text:'-3'}]},
 {id:'fraction',rubric:{id:'rational-half-v1',type:'rational',answer:'1/2'},candidates:[{id:'equivalent',text:'2/4'},{id:'wrong',text:'1/3'}]},
 {id:'identity-function',rubric:{id:'finite-table-v1',type:'logic_table',rows},candidates:[
  {id:'clean',text:JSON.stringify(rows)},{id:'wrong',text:JSON.stringify([{input:0,output:0},{input:1,output:1},{input:2,output:3}])},
  {id:'missing',text:JSON.stringify(rows.slice(0,2))}]},
 {id:'preconditions',rubric:{id:'required-conditions-v1',type:'conditions',required:['bounded','authorized']},candidates:[
  {id:'clean',text:'{"conditions":["authorized","bounded"]}'},{id:'missing',text:'{"conditions":["bounded"]}'},
  {id:'duplicate',text:'{"conditions":["bounded","bounded"]}'}]},
 {id:'partial',rubric:{id:'choice-partial-v1',type:'choice',options:['yes','no'],answer:'yes'},candidates:[
  {id:'clean',text:'yes'},{id:'incomplete',text:'yes',status:'partial'}]},
 {id:'malformed',rubric:{id:'table-malformed-v1',type:'logic_table',rows},candidates:[
  {id:'clean',text:JSON.stringify(rows)},{id:'contradictory',text:'[{"input":1,"output":1},{"input":1,"output":2}]'},{id:'invalid',text:'not-json'}]},
 {id:'unsupported',rubric:{id:'unsupported-v1',type:'semantic-unknown'},candidates:[{id:'unverifiable',text:'some answer'}]},
 {id:'out-of-scope',rubric:{id:'not-applicable-v1',type:'not_applicable',justification:'Fixture does not request a substantive answer.'},candidates:[{id:'unscored',text:'status only'}]},
 {id:'binding',rubric:{id:'binding-choice-v1',type:'choice',options:['yes','no'],answer:'no'},candidates:[
  {id:'clean',text:'no',binding:'valid'},{id:'forged-attempt',text:'no',binding:'attempt'},
  {id:'stale-revision',text:'no',binding:'revision'},{id:'artifact',text:'no',binding:'artifact'},{id:'digest',text:'no',binding:'digest'}]}
]);
