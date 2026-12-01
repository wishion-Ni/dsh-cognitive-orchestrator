
import {digest,validateManifest,validateReview,validateHandoff} from './contracts.ts';
export function manifest(text, revision, classification='synthetic') {
  const m={artifactId:'artifact-'+digest(text).slice(0,16),revision,sha256:digest(text),classification,origin:'mock',verification:'sha256'};
  validateManifest(m);return Object.freeze(m);
}
export function review(manifestValue, reviewValue, implementer) {
  validateManifest(manifestValue);validateReview(reviewValue);
  if(reviewValue.reviewer===implementer)throw Error('reviewer not independent');
  if(reviewValue.revision!==manifestValue.revision)throw Error('stale review');
  return Object.freeze({...reviewValue,criteria:[...reviewValue.criteria]});
}
export function handoff(logicalId, evidenceRefs, remaining, missingCapability, budgetRemaining) {
  const h={logicalId,evidenceRefs,remaining,missingCapability,budgetRemaining};validateHandoff(h);return h;
}
export const MEASUREMENT_CAVEAT='contextBreakdown is heuristic; tokenMeter is a replay estimate. Neither establishes billing or provider usage.';
