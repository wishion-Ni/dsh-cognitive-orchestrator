import {challenges} from './dco012-challenges.ts';
import {expected} from './dco012-expectations.ts';
import {assessCandidate} from './dco012-rubric.ts';
import {fixture} from './synthetic.ts';
import {OfflineController} from '../src/delegate.ts';
import {syntheticResult} from '../src/providers/mock.ts';
import {checkSyntheticReview} from './dco011-review.ts';

async function assessBinding(candidate:any,rubric:any){
  const f=fixture('manual'),c=new OfflineController(f.options),pending=c.submit(f.request);
  c.resolveMock(syntheticResult('completed',{text:candidate.text}));
  const x=await pending,packet=c.inspectSyntheticTransfer(),p=c.projectCandidate(packet.logicalId,packet.attemptId);
  const review={logicalId:p.logicalId,attemptId:p.attemptId,revision:p.manifest.revision,artifactId:p.manifest.artifactId,
    sha256:p.manifest.sha256,reviewer:'independent-fixture-reviewer',criteria:[...packet.request.acceptanceCriteria],verdict:'PASS'};
  if(candidate.binding==='attempt')review.attemptId='forged';
  if(candidate.binding==='revision')review.revision='stale';
  if(candidate.binding==='artifact')review.artifactId='forged';
  if(candidate.binding==='digest')review.sha256='0'.repeat(64);
  try{checkSyntheticReview(c,review);}catch{return {verdict:'binding_rejected',reason:'trusted packet or manifest binding denied',basis:'accepted synthetic identity fence',rubricId:rubric.id};}
  return assessCandidate(p,rubric);
}
export async function evaluateChallenges(){
  const rows=[];
  for(const challenge of challenges)for(const candidate of challenge.candidates){
    const assessment=candidate.binding?await assessBinding(candidate,challenge.rubric):
      assessCandidate({status:candidate.status??'completed',text:candidate.text},challenge.rubric);
    rows.push({caseId:challenge.id,variantId:candidate.id,...assessment});
  }
  return rows;
}
// Expected labels are compared after assessment, never passed to a rubric.
export function challengeMetrics(rows:any[]){
  let tp=0,fp=0,tn=0,fn=0,cleanUnclassified=0,nonbinaryControls=0,nonbinaryFalseVerified=0;
  const disagreements=[];
  for(const r of rows){
    const key=r.caseId+'.'+r.variantId,e=expected[key];
    if(!e)throw Error('missing challenge expectation');
    if(e!==r.verdict)disagreements.push({caseId:r.caseId,variantId:r.variantId,expected:e,actual:r.verdict});
    const expectedDefect=['verified_defective','binding_rejected'].includes(e);
    const actualDefect=['verified_defective','binding_rejected'].includes(r.verdict);
    if(['partial','unverifiable','not_applicable'].includes(e)){nonbinaryControls++;if(r.verdict==='verified_correct')nonbinaryFalseVerified++;}
    if(e==='verified_correct'){if(actualDefect)fp++;else if(r.verdict==='verified_correct')tn++;else cleanUnclassified++;}
    if(expectedDefect){if(actualDefect)tp++;else fn++;}
  }
  const ratio=(a:number,b:number)=>b?a/b:null;
  return {tp,fp,tn,fn,defectRecall:ratio(tp,tp+fn),precision:ratio(tp,tp+fp),falsePositiveRate:ratio(fp,fp+tn),
    defectDenominator:tp+fn,cleanDenominator:fp+tn,binaryControls:tp+fn+fp+tn+cleanUnclassified,
    nonbinaryControls,nonbinaryFalseVerified,cleanUnclassified,unverifiable:rows.filter(x=>x.verdict==='unverifiable').length,
    notApplicable:rows.filter(x=>x.verdict==='not_applicable').length,partial:rows.filter(x=>x.verdict==='partial').length,
    total:rows.length,disagreements};
}
