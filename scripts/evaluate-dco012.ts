import {evaluate,summarize} from '../fixtures/dco010-evaluate.ts';
import {evaluateChallenges,challengeMetrics} from '../fixtures/dco012-challenge-evaluate.ts';
const rows=await evaluate(),summary=summarize(rows),challengeRows=await evaluateChallenges();
const timing={unit:'milliseconds',source:'local-observed',rows:rows.map(r=>({id:r.id,arm:r.arm,localMs:r.localMs})),
  arms:Object.fromEntries(Object.entries(summary).map(([arm,s]:any)=>[arm,s.localMs]))};
const deterministicRows=rows.map(({localMs,...r})=>r);
const deterministicSummary=Object.fromEntries(Object.entries(summary).map(([arm,s]:any)=>{const {localMs,...rest}=s;return [arm,rest];}));
console.log(JSON.stringify({schemaVersion:'dco012-evaluation-v2',referenceProvenance:'author-created-not-independent',
  deterministic:{summary:deterministicSummary,rows:deterministicRows,challengeRows,challengeMetrics:challengeMetrics(challengeRows)},timing},null,2));
