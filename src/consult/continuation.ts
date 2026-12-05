import {createHash} from 'node:crypto';

// A structural check is not an authority issuer. Real authority comes only
// from the private host record and the existing host-owned capability.
const h=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const digest=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const keys=['version','purpose','priorAttemptId','priorAttemptDigest','expectedStateDigest','rootBinding','resourceDigest','privateRootDigest',
  'previousCapacity','priorAllocation','newCapacity','newAllocation','newAttemptId','approvalId','authorityGeneration',
  'inputDigest','argvDigest','limitsDigest','executableDigest','executablePathDigest','model','subscriptionRoute','configurationDigest','configurationCoverageDigest',
  'authorityEvidenceDigest','authenticationEvidenceDigest','clientStorageEvidenceDigest','riskEvidenceDigest','disclosureDigest','policyEvidenceDigest','overlapAuthorityEvidenceDigest',
  'allocationAuthorityEvidenceDigest','localStopEvidenceDigest','integrityEvidenceDigest','policyDecision','overlapDecision','allocationDecision','localStopDecision','integrityDecision',
  'observedAt','issuedAt','expiresAt'];
export function validateContinuationDecision(value:unknown,record:Record<string,any>,now:number,fixture=false){
  const d=value as Record<string,any>;
  if(!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).sort().join(',')!==[...keys].sort().join(',')||
    d.version!==1||d.purpose!=='private-p0-linked-continuation'||!uuid.test(d.priorAttemptId)||!uuid.test(d.newAttemptId)||d.priorAttemptId===d.newAttemptId||
    !['priorAttemptDigest','expectedStateDigest','rootBinding','privateRootDigest','inputDigest','argvDigest','limitsDigest','executableDigest','executablePathDigest',
      'configurationDigest','configurationCoverageDigest','authorityEvidenceDigest','authenticationEvidenceDigest','clientStorageEvidenceDigest','riskEvidenceDigest','disclosureDigest','policyEvidenceDigest',
      'overlapAuthorityEvidenceDigest','allocationAuthorityEvidenceDigest','localStopEvidenceDigest','integrityEvidenceDigest'].every(k=>typeof d[k]==='string'&&digest.test(d[k]))||
    !(typeof d.resourceDigest==='string'&&(digest.test(d.resourceDigest)||(fixture&&d.resourceDigest==='inert-resource')))||
    d.previousCapacity!==1||d.priorAllocation!==1||d.newCapacity!==2||d.newAllocation!==1||
    d.policyDecision!=='owner-adopted-r13-b2'||d.overlapDecision!=='operator-verified-permitted'||d.allocationDecision!=='operator-verified-additional-allocation'||
    d.localStopDecision!=='operator-verified-local-stop'||d.integrityDecision!=='operator-verified-no-conflict'||d.subscriptionRoute!=='subscription'||
    record.riskDecision!=='operator-verified-credits-disabled'||record.ledgerLifecycle!=='resume'||record.executionApproval!=='approved'||
    d.newAttemptId!==record.attemptId||d.approvalId!==record.approvalId||d.authorityGeneration!==record.authorityGeneration||
    !['resourceDigest','privateRootDigest','inputDigest','argvDigest','limitsDigest','executableDigest','executablePathDigest','model','subscriptionRoute',
      'configurationDigest','configurationCoverageDigest','authorityEvidenceDigest','authenticationEvidenceDigest','clientStorageEvidenceDigest','riskEvidenceDigest','disclosureDigest'].every(k=>d[k]===record[k])||
    d.rootBinding!==h({root:record.privateRootDigest,resource:record.resourceDigest})||
    !Number.isSafeInteger(now)||!Number.isSafeInteger(d.observedAt)||!Number.isSafeInteger(d.issuedAt)||!Number.isSafeInteger(d.expiresAt)||
    d.observedAt>d.issuedAt||d.issuedAt>record.issuedAt||record.issuedAt>now||d.expiresAt!==record.expiresAt||
    d.expiresAt<=now||d.expiresAt-d.observedAt>3600000)throw Error('continuation denied');
  return Object.freeze({...d});
}
