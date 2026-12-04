import {createHash} from 'node:crypto';
import {openSync,readSync,closeSync,fstatSync,lstatSync} from 'node:fs';
import {join,win32} from 'node:path';
import {p0Argv,P0_EXECUTABLE_SHA256,P0_INPUT_SHA256,P0_LIMITS} from './p0-manifest.ts';
import {resolveWindowsHostRoot} from './windows-private-root.ts';

// Structural verification is not authority issuance. Only the future
// host-private loader may treat a record as an operator attestation after
// verifying root, ownership, ACL, lifecycle, identity and current evidence.
const digest=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const keys=['version','purpose','attemptId','approvalId','resourceDigest','authorityEvidenceDigest','riskEvidenceDigest',
  'authenticationEvidenceDigest','configurationDigest','executablePath','executablePathDigest','executableDigest','privateRootDigest',
  'disclosureDigest','inputDigest','argvDigest','limitsDigest','model','subscriptionRoute','executionApproval','issuedAt','expiresAt'];
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function validateOperatorRecord(record:unknown,now:number){
  if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).sort().join(',')!==[...keys].sort().join(','))throw Error('operator record denied');
  const r=record as Record<string,any>;
  if(r.version!==1||r.purpose!=='private-p0'||typeof r.attemptId!=='string'||typeof r.approvalId!=='string'||!uuid.test(r.attemptId)||!uuid.test(r.approvalId)||
    !['resourceDigest','authorityEvidenceDigest','riskEvidenceDigest','authenticationEvidenceDigest','configurationDigest',
      'executablePathDigest','privateRootDigest','disclosureDigest'].every(k=>typeof r[k]==='string'&&digest.test(r[k]))||
    typeof r.executablePath!=='string'||!win32.isAbsolute(r.executablePath)||! /^[A-Za-z]:\\/.test(r.executablePath)||
    win32.normalize(r.executablePath)!==r.executablePath||win32.basename(r.executablePath).toLowerCase()!=='claude.exe'||
    /[\x00-\x1f]/.test(r.executablePath)||r.executablePathDigest!==hash(r.executablePath)||
    r.executableDigest!==P0_EXECUTABLE_SHA256||r.inputDigest!==P0_INPUT_SHA256||r.subscriptionRoute!=='subscription'||
    r.executionApproval!=='approved'||!Number.isSafeInteger(now)||!Number.isSafeInteger(r.issuedAt)||!Number.isSafeInteger(r.expiresAt)||
    r.issuedAt>now||r.expiresAt<=now||r.expiresAt-r.issuedAt>3600000)throw Error('operator record denied');
  let argv:readonly string[];try{argv=p0Argv(r.model);}catch{throw Error('operator record denied');}
  if(r.argvDigest!==hash(argv)||r.limitsDigest!==hash(P0_LIMITS))throw Error('operator record denied');
  return Object.freeze({...r});
}

// Read only the fixed host approval file after the private-root check. The
// returned attestation is still not an execution capability. Canonical JSON
// rejects duplicate fields and makes the stored bytes unambiguous. No account
// configuration, authentication cache or credential file is read here.
function readHostOperatorRecord(){
  const root=resolveWindowsHostRoot().root,path=join(root,'approval.json'),before=lstatSync(path);
  if(before.size<2||before.size>16384||before.isSymbolicLink()||!before.isFile())throw Error('operator record denied');
  const fd=openSync(path,'r');let bytes:Buffer;
  try{
    const open=fstatSync(fd);if(!open.isFile()||open.size!==before.size)throw Error('operator record denied');
    const buffer=Buffer.alloc(16385);let length=0,n:number;
    while(length<buffer.length&&(n=readSync(fd,buffer,length,buffer.length-length,null))>0)length+=n;
    if(length!==before.size||length>16384)throw Error('operator record denied');bytes=buffer.subarray(0,length);
  }finally{closeSync(fd);}
  let value:unknown,source:string;
  try{source=new TextDecoder('utf-8',{fatal:true}).decode(bytes);value=JSON.parse(source);}catch{throw Error('operator record denied');}
  if(JSON.stringify(value)!==source)throw Error('operator record denied');
  const record=validateOperatorRecord(value,Date.now()),after=lstatSync(path);
  const verified=resolveWindowsHostRoot().root;
  if(verified.toLowerCase()!==root.toLowerCase()||record.privateRootDigest!==hash(root)||before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs)throw Error('operator record denied');
  return Object.freeze({root,record});
}
export function loadHostOperatorRecord(){
  try{return readHostOperatorRecord();}catch{throw Error('operator record denied');}
}
