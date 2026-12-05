import {createHash} from 'node:crypto';
import {openSync,readSync,closeSync,fstatSync,lstatSync} from 'node:fs';
import {join,win32} from 'node:path';
import {p0Argv,P0_EXECUTABLE_SHA256,P0_INPUT_SHA256,P0_LIMITS} from './p0-manifest.ts';
import {resolveWindowsHostRoot,resolveWindowsHostFolders} from './windows-private-root.ts';
import {verifyConfigurationEvidence} from './config-evidence.ts';
import {validateContinuationDecision} from './continuation.ts';

// Structural verification is not authority issuance. Only the future
// host-private loader may treat a record as an operator attestation after
// verifying root, ownership, ACL, lifecycle, identity and current evidence.
const digest=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const keys=['version','purpose','attemptId','approvalId','resourceDigest','authorityGeneration','authorityEvidenceDigest','riskEvidenceDigest',
  'authenticationEvidenceDigest','clientStorageEvidenceDigest','configurationDigest','configurationCoverageDigest','executablePath','executablePathDigest','executableDigest','privateRootDigest',
  'disclosureDigest','inputDigest','argvDigest','limitsDigest','model','subscriptionRoute','authorityDecision','riskDecision',
  'authenticationDecision','configurationDecision','storageDecision','clientStorageDecision','executionApproval','ledgerLifecycle','issuedAt','expiresAt'];
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const controlKeys=['version','purpose','attemptId','approvalId','resourceDigest','authorityEvidenceDigest','authenticationEvidenceDigest',
  'authorityGeneration','configurationDigest','configurationCoverageDigest','disclosureDigest','privateRootDigest','executablePathDigest','model',
  'inputDigest','argvDigest','limitsDigest','executableDigest','subscriptionRoute','usageCredits','paidFallback','resourceAuthority','observedAt','expiresAt'];
function verifyOfficialControl(r:Record<string,any>,now:number){
  const e=r.economicControl;
  if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).sort().join(',')!==[...controlKeys].sort().join(',')||
    e.version!==1||e.purpose!=='private-p0'||e.usageCredits!=='operator-attested-disabled'||e.paidFallback!=='prohibited'||
    e.resourceAuthority!=='operator-attested-control-reliance' || e.subscriptionRoute!=='subscription'||
    r.model!=='claude-sonnet-5-5'||
    !['attemptId','approvalId','resourceDigest','authorityEvidenceDigest','authenticationEvidenceDigest','authorityGeneration','configurationDigest',
      'configurationCoverageDigest','disclosureDigest','privateRootDigest','executablePathDigest','model','inputDigest','argvDigest','limitsDigest','executableDigest','subscriptionRoute'].every(k=>e[k]===r[k])||
    !Number.isSafeInteger(e.observedAt)||!Number.isSafeInteger(e.expiresAt)||e.observedAt>r.issuedAt||e.observedAt>now||
    e.expiresAt<=now||e.expiresAt!==r.expiresAt||e.expiresAt-e.observedAt>3600000||r.riskEvidenceDigest!==hash(e))throw Error('operator record denied');
}
export function validateOperatorRecord(record:unknown,now:number){
  if(!record||typeof record!=='object'||Array.isArray(record))throw Error('operator record denied');
  const r=record as Record<string,any>;
  const expectedKeys=[...keys,...(r.riskDecision==='operator-verified-credits-disabled'?['economicControl']:[]),
    ...(Object.hasOwn(r,'continuation')?['continuation']:[])];
  if(Object.keys(record).sort().join(',')!==[...expectedKeys].sort().join(','))throw Error('operator record denied');
  if(r.version!==1||r.purpose!=='private-p0'||!Number.isSafeInteger(r.authorityGeneration)||r.authorityGeneration<1||
    typeof r.attemptId!=='string'||typeof r.approvalId!=='string'||!uuid.test(r.attemptId)||!uuid.test(r.approvalId)||
    !['resourceDigest','authorityEvidenceDigest','riskEvidenceDigest','authenticationEvidenceDigest','clientStorageEvidenceDigest','configurationDigest','configurationCoverageDigest',
      'executablePathDigest','privateRootDigest','disclosureDigest'].every(k=>typeof r[k]==='string'&&digest.test(r[k]))||
    typeof r.executablePath!=='string'||!win32.isAbsolute(r.executablePath)||! /^[A-Za-z]:\\/.test(r.executablePath)||
    win32.normalize(r.executablePath)!==r.executablePath||win32.basename(r.executablePath).toLowerCase()!=='claude.exe'||
    /[\x00-\x1f]/.test(r.executablePath)||r.executablePathDigest!==hash(r.executablePath)||
    r.executableDigest!==P0_EXECUTABLE_SHA256||r.inputDigest!==P0_INPUT_SHA256||r.subscriptionRoute!=='subscription'||
    r.authorityDecision!=='operator-verified'||
    !['operator-accepted','operator-verified-credits-disabled'].includes(r.riskDecision)||
    r.authenticationDecision!=='operator-verified-child-route'||
    r.configurationDecision!=='operator-verified'||r.clientStorageDecision!=='operator-verified-private'||
    r.storageDecision!=='operator-verified-private-nonsync'||!['create','resume'].includes(r.ledgerLifecycle)||
    (r.ledgerLifecycle==='create'?r.executionApproval!=='not-authorized':r.executionApproval!=='approved')||
    !Number.isSafeInteger(now)||!Number.isSafeInteger(r.issuedAt)||!Number.isSafeInteger(r.expiresAt)||
    r.issuedAt>now||r.expiresAt<=now||r.expiresAt-r.issuedAt>3600000)throw Error('operator record denied');
  let argv:readonly string[];try{argv=p0Argv(r.model);}catch{throw Error('operator record denied');}
  if(r.argvDigest!==hash(argv)||r.limitsDigest!==hash(P0_LIMITS))throw Error('operator record denied');
  if(r.riskDecision==='operator-verified-credits-disabled')verifyOfficialControl(r,now);
  const continuation=Object.hasOwn(r,'continuation')?validateContinuationDecision(r.continuation,r,now):undefined;
  return Object.freeze({...r,...(r.economicControl?{economicControl:Object.freeze({...r.economicControl})}:{}),...(continuation?{continuation}:{})});
}

// Read only the fixed host approval file after the private-root check. The
// returned attestation is still not an execution capability. Canonical JSON
// rejects duplicate fields and makes the stored bytes unambiguous. No account
// configuration, authentication cache or credential file is read here.
function readCanonicalFile(root:string,name:'approval.json'|'configuration.json'){
  const path=join(root,name),before=lstatSync(path);
  if(before.size<2||before.size>16384||before.isSymbolicLink()||!before.isFile())throw Error('operator record denied');
  const fd=openSync(path,'r');let bytes:Buffer;
  try{
    const open=fstatSync(fd);if(!open.isFile()||open.size!==before.size)throw Error('operator record denied');
    const buffer=Buffer.alloc(16385);let length=0,n:number;
    while(length<buffer.length&&(n=readSync(fd,buffer,length,buffer.length-length,null))>0)length+=n;
    if(length!==before.size||length>16384)throw Error('operator record denied');bytes=buffer.subarray(0,length);
  }finally{closeSync(fd);}
  const value=parseCanonicalPrivateJson(bytes);
  const after=lstatSync(path);
  if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs)throw Error('operator record denied');
  return value;
}
export function parseCanonicalPrivateJson(bytes:Buffer){
  if(!Buffer.isBuffer(bytes)||bytes.length<2||bytes.length>16384)throw Error('operator record denied');
  let value:unknown,source:string;
  try{source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);value=JSON.parse(source);}catch{throw Error('operator record denied');}
  if(JSON.stringify(value)!==source)throw Error('operator record denied');return value;
}
function readHostOperatorRecord(){
  const root=resolveWindowsHostRoot('inspect').root,record=validateOperatorRecord(readCanonicalFile(root,'approval.json'),Date.now());
  const configuration=readCanonicalFile(root,'configuration.json'),folders=resolveWindowsHostFolders();
  verifyConfigurationEvidence(configuration,[folders.profile,folders.appData,folders.localAppData,folders.programData,root],record.configurationDigest,
    {model:record.model,argvDigest:record.argvDigest,coverageDigest:record.configurationCoverageDigest,managedRoot:join(folders.programFiles,'ClaudeCode'),programFilesRoot:folders.programFiles,now:Date.now(),approvalIssuedAt:record.issuedAt,requireExternalSources:true});
  const verified=resolveWindowsHostRoot('inspect').root;
  if(verified.toLowerCase()!==root.toLowerCase()||record.privateRootDigest!==hash(root))throw Error('operator record denied');
  return Object.freeze({root,record,configuration,folders});
}
export function loadHostOperatorRecord(){
  try{return readHostOperatorRecord();}catch{throw Error('operator record denied');}
}
