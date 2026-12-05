
import {digest,validateManifest,validateReview,validateHandoff} from './contracts.ts';
export function manifest(text, revision, classification='synthetic', origin='mock') {
  if(!['mock','r7-synthetic-subprocess'].includes(origin))throw Error('unsupported synthetic manifest origin');
  const m={artifactId:'artifact-'+digest(text).slice(0,16),revision,sha256:digest(text),classification,origin,verification:'sha256'};
  validateManifest(m);return Object.freeze(m);
}
export function review(manifestValue, reviewValue, implementer, identity) {
  validateManifest(manifestValue);validateReview(reviewValue);
  if(reviewValue.reviewer===implementer)throw Error('reviewer not independent');
  if(reviewValue.revision!==manifestValue.revision||reviewValue.artifactId!==manifestValue.artifactId||reviewValue.sha256!==manifestValue.sha256||reviewValue.logicalId!==identity.logicalId||reviewValue.attemptId!==identity.attemptId)throw Error('review candidate mismatch');
  return Object.freeze({...reviewValue,criteria:Object.freeze([...reviewValue.criteria])});
}
export function handoff(logicalId, evidenceRefs, remaining, missingCapability, budgetRemaining) {
  const h={logicalId,evidenceRefs,remaining,missingCapability,budgetRemaining};validateHandoff(h);return h;
}
export const MEASUREMENT_CAVEAT='contextBreakdown is heuristic; tokenMeter is a replay estimate. Neither establishes billing or provider usage.';
