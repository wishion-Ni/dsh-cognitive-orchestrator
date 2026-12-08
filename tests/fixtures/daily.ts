import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {canonical} from '../../src/contracts.ts';
import {DAILY_ATTESTATION_KINDS} from '../../src/consult/daily-policy.ts';

export const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
export const shaFile=(p:string)=>sha(readFileSync(p));
export const fixturePath=fileURLToPath(new URL('./claude-synthetic.cjs',import.meta.url));

export function dailyPolicy(now=Date.now(),overrides:any={}){
  const executable=process.execPath,resourceDigest=sha('daily-test-resource');
  return {
    version:1,resourceDigest,nativeRoute:'native_team_subscription',provider:'official-claude-code',
    adapterVersion:'official-cli-2.1.334',executable,executableDigest:shaFile(executable),executableVersion:'2.1.334',
    model:'claude-sonnet-4-6',coordinatorProvider:'deepseek-account',coordinatorModel:'deepseek-flash',
    classification:'public-safe',ownerDomain:'personal',scopes:['read'],baseline:'e4bf60fd5ff8ad93a4b2c02d2c72dce53027ad18',
    maxContextBytes:32768,maxDeadlineMs:60000,maxAttemptsPerSession:3,
    responseCompatibility:{verified:true,resultDigest:sha('response'),observedAt:now-2000,executableDigest:shaFile(executable),
      resourceDigest,state:'current',scope:'ordinary_public_safe_p0'},
    economicEvidence:{kind:'owner_attested_quota_stop',resourceDigest,route:'native_team_subscription',
      assertion:'allowance_exhaustion_stops_without_extra_charge',source:'resource_user',sourceDigest:sha('owner'),
      confirmedAt:now-2000,observedAt:null,scope:'ordinary_public_safe_p0',
      limitations:'Synthetic daily test is not a billing guarantee.',state:'current'},
    attestations:DAILY_ATTESTATION_KINDS.map(kind=>({kind,summary:'Stable daily test attestation for '+kind+' is current for this scope.',
      referenceDigest:sha(kind),observedAt:now-2000})),
    issuedAt:now-1000,expiresAt:now+3590000,...overrides,
  };
}

export function dailyContext(cwd:string,sessionId='session-daily-test-1'){
  const selection={provider:'deepseek-account',model:'deepseek-flash'};
  const tools=[{name:'read',description:'Read a file',parameters:{type:'object'}},{name:'glob',description:'Find files',parameters:{}}];
  const providers=[{id:'deepseek-account'}];
  const retention=[['sessionPersistence',true],['sessionQuery',true],['sessionProjections',true],['storage',true],['attachment',false]];
  const expected={selection,tools,providers,retention};
  return {sessionId,cwd,selection,tools,providers,retention,expected,config:canonical(expected)};
}
