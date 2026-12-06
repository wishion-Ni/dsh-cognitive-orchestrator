import {canonical,digest,strict} from '../contracts.ts';

// Fixture-only contract: it issues no capability and cannot authorize a real
// ledger, executable, resource or observer. Real bootstrap remains unavailable.
export const bootstrapEvidence = Object.freeze({
  owner:'approved',resource:'authorized',migration:'authorized',execution:'single-approved',
  economic:'credits-disabled-no-paid-fallback',authentication:'subscription-route',
  configuration:'no-tools-private',safety:'current',localStop:'established',
  overlap:'authorized',allocation:'cumulative-authorized'
});

export function syntheticBootstrapManifest(packet:any,binding:any,state:any,grant:any){
  const source=state?.migration?.source,prior=source?.attempts?.[0];
  if(state?.version!==2||!source||source.version!==1||source.attempts.length!==1||
    state.attempts.length!==1||canonical(state.attempts[0])!==canonical(prior)||
    state.rootBinding!==source.rootBinding||state.capacity!==source.capacity||
    !Array.isArray(state.migration.references)||state.migration.references.length<2||
    !grant.retained.some((x:any)=>x.attempt===prior.id&&x.allocation===prior.allocation)||
    grant.overlap!==true||state.capacity<prior.allocation+1||prior.phase!=='closed'||
    prior.launchConsumed!==true||prior.localClosure!=='observed'||prior.outcome!=='unknown'||prior.resultDigest!==null||
    !['remote','effects','usage','billing'].every(k=>prior[k]==='unknown'))throw Error('bootstrap history denied');
  return {purpose:'synthetic-private-schema-bootstrap',resource:'inert-resource',route:'pinned-inert-fixture',observer:'synthetic-private',
    attempt:packet.attemptId,packetDigest:digest(packet),bindingDigest:digest(binding),rootBinding:state.rootBinding,
    stateDigest:digest(state),sourceDigest:digest(source),referencesDigest:digest(state.migration.references),
    priorAttempt:prior.id,priorAllocation:prior.allocation,capacity:state.capacity,newAllocation:1,maxLaunches:1};
}

export function validateSyntheticBootstrap(contract:any,expected:any,deadline:number){
  strict(contract,['manifest','evidence'],'synthetic bootstrap contract');
  if(canonical(contract.manifest)!==canonical(expected))throw Error('bootstrap manifest mismatch');
  const kinds=Object.keys(bootstrapEvidence),records=contract.evidence,now=Date.now(),manifestDigest=digest(expected);
  if(!Array.isArray(records)||records.length!==kinds.length||new Set(records.map(x=>x?.kind)).size!==kinds.length)
    throw Error('bootstrap evidence incomplete');
  for(const kind of kinds){
    const e=records.find(x=>x?.kind===kind);
    strict(e,['kind','assertion','manifestDigest','resource','source','observedAt','expiresAt'],'synthetic bootstrap evidence');
    if(e.assertion!==bootstrapEvidence[kind]||e.manifestDigest!==manifestDigest||e.resource!=='inert-resource'||e.source!=='synthetic-fixture'||
      !Number.isSafeInteger(e.observedAt)||!Number.isSafeInteger(e.expiresAt)||e.observedAt>now||now>=e.expiresAt||
      e.expiresAt-e.observedAt>3600000||deadline>e.expiresAt)throw Error('bootstrap evidence denied');
  }
}
