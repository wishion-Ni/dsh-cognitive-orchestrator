import {createHash} from 'node:crypto';
import {p0Argv,P0_EXECUTABLE_SHA256,P0_INPUT_SHA256,P0_LIMITS} from './p0-manifest.ts';

// Structural verification is not authority issuance. Only the future
// host-private loader may treat a record as an operator attestation after
// verifying root, ownership, ACL, lifecycle, identity and current evidence.
const digest=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const keys=['version','purpose','attemptId','approvalId','resourceDigest','authorityEvidenceDigest','riskEvidenceDigest',
  'authenticationEvidenceDigest','configurationDigest','executablePathDigest','executableDigest','privateRootDigest',
  'disclosureDigest','inputDigest','argvDigest','limitsDigest','model','subscriptionRoute','executionApproval','issuedAt','expiresAt'];
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function validateOperatorRecord(record:unknown,now:number){
  if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).sort().join(',')!==[...keys].sort().join(','))throw Error('operator record denied');
  const r=record as Record<string,any>;
  if(r.version!==1||r.purpose!=='private-p0'||!uuid.test(r.attemptId)||!uuid.test(r.approvalId)||
    !['resourceDigest','authorityEvidenceDigest','riskEvidenceDigest','authenticationEvidenceDigest','configurationDigest',
      'executablePathDigest','privateRootDigest','disclosureDigest'].every(k=>typeof r[k]==='string'&&digest.test(r[k]))||
    r.executableDigest!==P0_EXECUTABLE_SHA256||r.inputDigest!==P0_INPUT_SHA256||r.subscriptionRoute!=='subscription'||
    r.executionApproval!=='approved'||!Number.isSafeInteger(now)||!Number.isSafeInteger(r.issuedAt)||!Number.isSafeInteger(r.expiresAt)||
    r.issuedAt>now||r.expiresAt<=now||r.expiresAt-r.issuedAt>3600000)throw Error('operator record denied');
  let argv:readonly string[];try{argv=p0Argv(r.model);}catch{throw Error('operator record denied');}
  if(r.argvDigest!==hash(argv)||r.limitsDigest!==hash(P0_LIMITS))throw Error('operator record denied');
  return Object.freeze({...r});
}
