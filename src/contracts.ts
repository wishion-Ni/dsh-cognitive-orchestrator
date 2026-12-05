
import { createHash } from 'node:crypto';
export type DelegationRequest = { mode: string; objective: string; bottleneck: string; facts: string[]; inputRefs: string[]; requestedScope: string[]; acceptanceCriteria: string[] };
export type Verification = {source:string;checkedAt:string;validUntil:string;entitlement:string;auth:string;billing:string;organizationAuthorized:string};
export type ResourceGrant = {id:string;taskId:string;resourceId:string;ownerDomain:string;purpose:string;provider:string;adapterVersion:string;audience:string;classification:string;scopes:string[];inputHashes:Record<string,string>;expiresAt:string;revoked:boolean;verification:Verification};
export type CapabilityAttestation = {provider:string;adapterVersion:string;evidence:string;checkedAt:string;validUntil:string;scopes:string[];disclosure:string} & ({mockOnly:true}|{syntheticProcessOnly:true});
export type Budget = {maxDelegations:number;maxAttempts:number;maxDepth:number;maxContextBytes:number;deadline:string;reviewReserve:number};
export type TaskPacket = {taskId:string;baseline:string;logicalId:string;attemptId:string;resourceId:string;provider:string;adapterVersion:string;grantId:string;inputHashes:Record<string,string>;inputContents:Record<string,string>;reviewTarget:Record<string,string>|null;reviewContent:string|null;effectiveScope:string[];deadline:string;request:DelegationRequest};
export type Usage = {source:string;unit:string;observedAt:string;coverage:string;inputTokens:number|null;outputTokens:number|null;reasoningTokens:number|null;estimatedCost:number|null;actualBilling:number|null};
export type RunResult = {status:string;text:string;usage:Usage;effects:string;quiescence:string;remaining:string[];retryable:boolean};
export type EvidenceManifest = {artifactId:string;revision:string;sha256:string;classification:string;origin:string;verification:string};
export type ReviewResult = {revision:string;logicalId:string;attemptId:string;artifactId:string;sha256:string;reviewer:string;criteria:string[];verdict:string};
export type HandoffPacket = {logicalId:string;evidenceRefs:string[];remaining:string[];missingCapability:string;budgetRemaining:number};
export function strict(v, keys, label) { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || keys.some(k=>!Object.hasOwn(v,k))) throw Error(label+': missing, unknown, or invalid fields'); }
export function str(v,n) { if (typeof v!=='string'||!v.trim()) throw Error(n+': expected string'); }
export function strings(v,n,nonempty=false) { if (!Array.isArray(v)||(nonempty&&!v.length)) throw Error(n+': expected array'); for (const x of v) str(x,n); if(new Set(v).size!==v.length) throw Error(n+': duplicate'); }
export function natural(v,n) { if(!Number.isSafeInteger(v)||v<0) throw Error(n+': invalid integer'); }
export function instant(v,n) { str(v,n); if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v) throw Error(n+': invalid UTC instant'); }
export function canonical(v) { if(Array.isArray(v)) return '['+v.map(canonical).join(',')+']'; if(v&&typeof v==='object') return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'; let x=JSON.stringify(v); if(x===undefined) throw Error('non-canonical value'); return x; }
export function digest(v) { return createHash('sha256').update(typeof v==='string'?v:canonical(v),'utf8').digest('hex'); }
// Shared by core allocation and durable exact-attempt checks; keep the original
// identity representation so existing Mock ledgers remain compatible.
export function logicalRequestIdentity({taskId,baseline,request,resourceId,provider,adapterVersion,grantId,inputHashes,reviewTarget=null}) {
  return digest({taskId,baseline,request,resourceId,provider,version:adapterVersion,grantId,inputHashes,reviewTarget});
}
export function validateRequest(r) { strict(r,['mode','objective','bottleneck','facts','inputRefs','requestedScope','acceptanceCriteria'],'DelegationRequest'); if(!['consult','investigate','solve','critique','review'].includes(r.mode)) throw Error('invalid mode'); str(r.objective,'objective');str(r.bottleneck,'bottleneck'); strings(r.facts,'facts');strings(r.inputRefs,'inputRefs');strings(r.requestedScope,'requestedScope');strings(r.acceptanceCriteria,'acceptanceCriteria',true); }
export function validateBudget(b) { strict(b,['maxDelegations','maxAttempts','maxDepth','maxContextBytes','deadline','reviewReserve'],'Budget');for(const k of ['maxDelegations','maxAttempts','maxDepth','maxContextBytes','reviewReserve']) natural(b[k],k);instant(b.deadline,'deadline');if(b.reviewReserve>b.maxAttempts||b.reviewReserve>b.maxDelegations)throw Error('review reserve exceeds cap'); }
export function validateGrant(g) { strict(g,['id','taskId','resourceId','ownerDomain','purpose','provider','adapterVersion','audience','classification','scopes','inputHashes','expiresAt','revoked','verification'],'ResourceGrant');for(const k of ['id','taskId','resourceId','ownerDomain','purpose','provider','adapterVersion','audience','classification'])str(g[k],k);if(!['personal','organization','synthetic'].includes(g.ownerDomain))throw Error('invalid owner');strings(g.scopes,'scopes');instant(g.expiresAt,'expiry');if(typeof g.revoked!=='boolean')throw Error('invalid revoked');if(!g.inputHashes||typeof g.inputHashes!=='object'||Array.isArray(g.inputHashes))throw Error('invalid hashes');for(const [k,v] of Object.entries(g.inputHashes)){str(k,'ref');if(typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))throw Error('invalid hash');}strict(g.verification,['source','checkedAt','validUntil','entitlement','auth','billing','organizationAuthorized'],'verification');str(g.verification.source,'source');instant(g.verification.checkedAt,'checkedAt');instant(g.verification.validUntil,'validUntil');for(const k of ['entitlement','auth','billing','organizationAuthorized'])if(!['verified','unknown','denied','not_applicable'].includes(g.verification[k]))throw Error('invalid verification'); }
export function validateCapability(c) {
  const synthetic=c?.syntheticProcessOnly===true;
  strict(c,['provider','adapterVersion','evidence','checkedAt','validUntil',synthetic?'syntheticProcessOnly':'mockOnly','scopes','disclosure'],'CapabilityAttestation');
  for(const k of ['provider','adapterVersion','evidence'])str(c[k],k);instant(c.checkedAt,'checkedAt');instant(c.validUntil,'validUntil');strings(c.scopes,'scopes');
  if((!synthetic&&c.mockOnly!==true)||c.disclosure!=='verified')throw Error('capability not verified for synthetic use');
}
export function validateUsage(u) {
  strict(u,['source','unit','observedAt','coverage','inputTokens','outputTokens','reasoningTokens','estimatedCost','actualBilling'],'usage');
  if(!['unknown','estimated','reported','actual'].includes(u.source)||u.unit!=='tokens')throw Error('invalid usage');
  instant(u.observedAt,'timestamp');
  if(!['complete','partial','unknown'].includes(u.coverage))throw Error('invalid coverage');
  for(const k of ['inputTokens','outputTokens','reasoningTokens','estimatedCost','actualBilling'])if(u[k]!==null&&(typeof u[k]!=='number'||!Number.isFinite(u[k])||u[k]<0))throw Error('invalid usage value');
  for(const k of ['inputTokens','outputTokens','reasoningTokens'])if(u[k]!==null&&!Number.isSafeInteger(u[k]))throw Error('invalid token count');
  if(u.coverage==='complete'&&(u.inputTokens===null||u.outputTokens===null))throw Error('complete usage requires input and output');
  if(u.reasoningTokens!==null&&(u.outputTokens===null||u.reasoningTokens>u.outputTokens))throw Error('reasoning must be in output');
  if(u.source!=='actual'&&u.actualBilling!==null)throw Error('billing is not actual');
  if(u.source==='unknown'&&(u.coverage!=='unknown'||[u.inputTokens,u.outputTokens,u.reasoningTokens,u.estimatedCost,u.actualBilling].some(x=>x!==null)))throw Error('unknown values invented');
}
export function usageTotal(u) { validateUsage(u);return u.coverage==='complete'&&u.inputTokens!==null&&u.outputTokens!==null?u.inputTokens+u.outputTokens:null; }
export function validateResult(r) { strict(r,['status','text','usage','effects','quiescence','remaining','retryable'],'RunResult');if(typeof r.retryable!=='boolean'||(r.retryable&&r.status!=='failed'))throw Error('invalid retry classification');if(!['completed','failed','partial','unknown'].includes(r.status)||typeof r.text!=='string')throw Error('invalid result');validateUsage(r.usage);if(!['none','unknown'].includes(r.effects)||!['confirmed','unknown'].includes(r.quiescence))throw Error('invalid effects');strings(r.remaining,'remaining'); }
export function validateManifest(m) { strict(m,['artifactId','revision','sha256','classification','origin','verification'],'EvidenceManifest');for(const k of ['artifactId','revision','classification','origin','verification'])str(m[k],k);if(typeof m.sha256!=='string'||!/^[a-f0-9]{64}$/.test(m.sha256))throw Error('invalid hash'); }
export function validateReview(r) {
  strict(r,['revision','logicalId','attemptId','artifactId','sha256','reviewer','criteria','verdict'],'ReviewResult');
  for(const k of ['revision','logicalId','attemptId','artifactId','reviewer'])str(r[k],k);
  if(typeof r.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.sha256))throw Error('invalid review digest');
  strings(r.criteria,'criteria',true);
  if(!['PASS','CONDITIONAL_PASS','REVISE','REPLAN','BLOCKED'].includes(r.verdict))throw Error('invalid verdict');
}
export function validateHandoff(h) { strict(h,['logicalId','evidenceRefs','remaining','missingCapability','budgetRemaining'],'HandoffPacket');str(h.logicalId,'logicalId');strings(h.evidenceRefs,'evidenceRefs');strings(h.remaining,'remaining',true);str(h.missingCapability,'capability');natural(h.budgetRemaining,'budget'); }

export function validatePacket(p) {
  strict(p,['taskId','baseline','logicalId','attemptId','resourceId','provider','adapterVersion','grantId','inputHashes','inputContents','reviewTarget','reviewContent','effectiveScope','deadline','request'],'TaskPacket');
  for(const k of ['taskId','baseline','logicalId','attemptId','resourceId','provider','adapterVersion','grantId'])str(p[k],k);
  strings(p.effectiveScope,'effectiveScope');instant(p.deadline,'deadline');validateRequest(p.request);
  for(const obj of [p.inputHashes,p.inputContents])if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('invalid input snapshot');
  if(p.reviewTarget!==null){strict(p.reviewTarget,['logicalId','attemptId','artifactId','sha256','revision'],'review target');for(const [k,v] of Object.entries(p.reviewTarget))str(v,k);if(!/^[a-f0-9]{64}$/.test(p.reviewTarget.sha256)||typeof p.reviewContent!=='string'||digest(p.reviewContent)!==p.reviewTarget.sha256)throw Error('invalid review target content');}else if(p.reviewContent!==null)throw Error('unexpected review content');
  const refs=[...p.request.inputRefs].sort();
  if(canonical(Object.keys(p.inputHashes).sort())!==canonical(refs)||canonical(Object.keys(p.inputContents).sort())!==canonical(refs))throw Error('snapshot references mismatch');
  for(const ref of refs){if(typeof p.inputContents[ref]!=='string'||typeof p.inputHashes[ref]!=='string'||digest(p.inputContents[ref])!==p.inputHashes[ref])throw Error('input snapshot digest mismatch');}
}
