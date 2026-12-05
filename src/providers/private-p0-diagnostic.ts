// Host-private, deliberately disabled preparation. No subprocess, credential,
// storage or DSH API is imported: claims supplied by a caller cannot admit P0.
// The reviewed R6/R7 and R8.4 components remain synthetic-only.
const argvPrefix=Object.freeze([
  '--print','--output-format','json','--tools','','--disallowedTools','mcp__*',
  '--strict-mcp-config','--no-session-persistence','--model'
]);
const manifest=Object.freeze({
  status:'disabled',
  executableVersion:'2.1.334',
  // Historical file observation; no current child identity is asserted.
  executableSha256:'2d475c75332dfeb351a5b3596afdef2d9c9a221364b8c975c52bf350a3f62886',
  executablePath:null,resource:null,model:null,configuration:null,authorization:null,
  argvPrefix,
  input:'Return exactly P0_OK.',
  inputSha256:'206cbdfe6828bab8992a4d71e92e2df8b090318bb44718c12a0ec7d472d6f543',
  limits:Object.freeze({inputBytes:8192,stdoutBytes:65536,stderrBytes:16384,deadlineMs:60000,launches:1}),
  // This value is a planned observation deadline, not an implemented stop.
  plannedCleanupDeadlineMs:1000
});

const blockers=Object.freeze([
  'resource_and_risk_authority_unverified',
  'subscription_route_and_configuration_unverified',
  'private_root_and_client_persistence_unverified',
  'real_durable_boundary_unavailable',
  'model_unselected',
  'implementation_review_and_p0_authorization_required'
]);

// Manifest inspection cannot establish executable identity, account authority,
// safe configuration, durable state or permission to launch.
export function privateP0Manifest(){return manifest;}
export function privateP0Readiness(){return Object.freeze({ready:false,blockers});}

// No call can dispatch, even when supplied apparently positive evidence.
// This is not a real launcher or a representation of a completed attempt.
export async function runPrivateP0(){
  return Object.freeze({status:'blocked',processCreation:'not_attempted',localClosure:'not_started',
    executionExit:'unknown',logicalCompletion:'unknown',remoteQuiescence:'unknown',
    remoteEffects:'unknown',usage:'unknown',journalPersistence:'not_attempted',launchCount:0});
}
