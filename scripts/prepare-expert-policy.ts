#!/usr/bin/env node
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {prepareDailyPolicy} from './prepare-daily-policy.ts';
import {prepareExpertEvidence} from '../src/consult/expert-availability.ts';
import {policyRenewalFailures} from '../src/consult/daily-host.ts';

function args(argv:string[]){
  const out:Record<string,string>={};
  for(let i=0;i<argv.length;i++)if(argv[i].startsWith('--')){const v=argv[i+1];if(!v||v.startsWith('--'))throw Error('missing '+argv[i]);out[argv[i].slice(2)]=v;i++;}
  return out;
}
const required=(v:Record<string,string>,key:string)=>{if(typeof v[key]!=='string'||!v[key])throw Error('--'+key+' required');return v[key];};
const a=args(process.argv.slice(2));
const currentPath=resolve(required(a,'policy')),baseEvidencePath=resolve(required(a,'evidence')),
  observationPath=resolve(required(a,'observation')),evidenceOutput=resolve(required(a,'evidence-output')),
  output=resolve(required(a,'output'));
const now=Number(required(a,'now')),responseObservedAt=Number(required(a,'response-observed-at')),
  reviewObservedAt=Number(required(a,'review-observed-at')),review=required(a,'implementation-review');
if(![now,responseObservedAt,reviewObservedAt].every(Number.isSafeInteger))throw Error('time arguments invalid');
const current=JSON.parse(readFileSync(currentPath,'utf8'));
const base=JSON.parse(readFileSync(baseEvidencePath,'utf8'));
const observation=JSON.parse(readFileSync(observationPath,'utf8'));
const refreshed=prepareExpertEvidence(current,base,observation,now);
const prepared=prepareDailyPolicy(refreshed.evidence,{responseObservedAt,implementationReview:review,
  reviewObservedAt,now,cooperativeAuthorized:true});
const failures=policyRenewalFailures(prepared.policy,current,{refresh:true});
if(failures.length)throw Error('continuity preflight failed: '+failures.join(', '));
// Create-only: never replace installed policy or an earlier candidate.
writeFileSync(evidenceOutput,JSON.stringify(refreshed.evidence,null,2),{encoding:'utf8',flag:'wx'});
writeFileSync(output,JSON.stringify(prepared.policy),{encoding:'utf8',flag:'wx'});
process.stdout.write(JSON.stringify({evidence:evidenceOutput,policy:output,policyDigest:prepared.policyDigest,
  expiresAt:prepared.expiresAt,doctorRemainingMs:prepared.doctorRemainingMs,continuity:'PASS',installedPolicyUntouched:true})+'\n');
