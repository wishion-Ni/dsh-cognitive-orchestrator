import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {operatorScopeDigest,validateOperatorBundle} from '../src/consult/operator-evidence.ts';
import {manualArgv} from '../src/consult/manual-manifest.ts';

const now=Date.now(),sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const flags=['policyAdopted','resourceAuthorized','nativeRoute','configurationReviewed','noTools','retentionApproved',
 'noMaterialConflict','residualRiskAuthorized','allocationAuthorized','manualApproved','implementationReviewed','disclosureAuthorized'];
const configuration={version:1,entries:[{synthetic:true}],externalSources:['windows-registry','server-managed'].map(kind=>({
 kind,assertion:'operator-attested',evidenceDigest:'e'.repeat(64),observedAt:now-2000}))};
const a:any={version:1,mode:'observation',resourceDigest:'a'.repeat(64),grantDigest:'b'.repeat(64),inputDigest:'c'.repeat(64),
 allocationDigest:'d'.repeat(64),configurationDigest:sha(JSON.stringify(configuration)),coverageDigest:'e'.repeat(64),
 implementationDigest:'7'.repeat(64),argvDigest:sha(JSON.stringify(manualArgv('sonnet'))),sessionDigest:'2'.repeat(64),dshConfigDigest:'3'.repeat(64),
 executableDigest:'2d475c75332dfeb351a5b3596afdef2d9c9a221364b8c975c52bf350a3f62886',
 grantId:'grant',taskId:'task',coordinatorProvider:'route',coordinatorModel:'model',executable:'C:\\INERT\\claude.exe',executableVersion:'2.1.334',model:'sonnet',
 dshExecutable:null,dshExecutableDigest:null,dshExecutableVersion:null,dshAsarDigest:null,dshProfileDigest:null,
 issuedAt:now-1000,expiresAt:now+60000,responseCompatibilityVerified:false,responseEvidenceDigest:null,
 economicEvidence:{kind:'owner_attested_quota_stop',resourceDigest:'a'.repeat(64),route:'native_team_subscription',
 assertion:'allowance_exhaustion_stops_without_extra_charge',source:'resource_user',sourceDigest:'9'.repeat(64),confirmedAt:now-7200000,
 observedAt:null,scope:'ordinary_public_safe_p0',limitations:'Synthetic confirmation is not a billing guarantee.',state:'current'}};
for(const k of flags)a[k]=true;
let bundle:any;
function rebuild(){
 const scopeDigest=operatorScopeDigest(a),attestations=flags.map(kind=>({kind,summary:'Synthetic reviewed evidence description.',
  referenceDigest:'f'.repeat(64),scopeDigest,observedAt:now-2000}));
 bundle={approval:a,configuration,attestations};
}
function contents(path:any){
 const p=String(path);if(p.endsWith('manual-approval.json'))return JSON.stringify(a);
 if(p.endsWith('manual-configuration.json'))return JSON.stringify(configuration);
 if(p.endsWith('manual-evidence.json'))return JSON.stringify(bundle);
 throw Error('unexpected file');
}
let configCalls=0,archiveCalls=0,archiveDigest='8'.repeat(64),hostEnvironmentDigest='1'.repeat(64);
mock.module('../src/providers/manual-process.ts',{namedExports:{realModeEnabled:(mode:unknown)=>mode==='observation'||mode==='manual'}});
mock.module('../src/consult/windows-private-root.ts',{namedExports:{
 resolveWindowsHostFolders:()=>({profile:'C:\\INERT',appData:'C:\\INERT',localAppData:'C:\\INERT',programData:'C:\\INERT',programFiles:'C:\\INERT'}),
 verifyWindowsPrivateRoot:()=>{}
}});
mock.module('../src/consult/config-evidence.ts',{namedExports:{manualExecutionEnvironment:()=>({cwd:'C:\\INERT\\work',temp:'C:\\INERT\\temp',env:{}}),manualEnvironmentDigest:()=>hostEnvironmentDigest,validateConfigurationSources:()=>true,verifyConfigurationEvidence:()=>{configCalls++;throw Error('SYNTHETIC_CONFIG_GATE');}}});
mock.module('../src/consult/file-integrity.ts',{namedExports:{digestStableFile:()=>'5'.repeat(64),digestDshArchive:()=>{archiveCalls++;return archiveDigest;}}});
mock.module('../src/consult/code-integrity.ts',{namedExports:{implementationDigest:()=>'7'.repeat(64)}});
mock.module('../src/consult/manual-record.ts',{namedExports:{ManualAttemptRecord:class{}}});
mock.module('node:fs',{namedExports:{
 existsSync:()=>false,realpathSync:(p:any)=>p,
 readFileSync:(p:any)=>contents(p),
 lstatSync:(p:any)=>({size:Buffer.byteLength(contents(p)),mtimeMs:1,ctimeMs:1,isSymbolicLink:()=>false})
}});
const {loadFixedManualHost}=await import('../src/consult/manual-host.ts');

test('fixed observation host validates economic evidence before further host work',()=>{
 rebuild();assert.doesNotThrow(()=>validateOperatorBundle(bundle,now));
 assert.throws(()=>loadFixedManualHost('observation'),/SYNTHETIC_CONFIG_GATE/);assert.equal(configCalls,1);
 a.economicEvidence.state='revoked';rebuild();
 assert.throws(()=>loadFixedManualHost('observation'),/preparation denied/);assert.equal(configCalls,1);
 a.economicEvidence.state='contradicted';rebuild();
 assert.throws(()=>loadFixedManualHost('observation'),/preparation denied/);assert.equal(configCalls,1);
});

test('manual host uses the shared archive identity before proceeding',()=>{
 a.mode='manual';a.dshExecutable='C:\\INERT\\dsh.exe';a.dshExecutableDigest='5'.repeat(64);
 a.dshExecutableVersion='0.2.2-rc.5';a.dshAsarDigest='8'.repeat(64);a.dshProfileDigest='6'.repeat(64);
 a.responseCompatibilityVerified=true;a.responseEvidenceDigest='9'.repeat(64);
 archiveDigest='0'.repeat(64);rebuild();const before=archiveCalls;
 assert.throws(()=>loadFixedManualHost('manual'),/DSH identity denied/);assert.equal(archiveCalls,before+1);
 archiveDigest='8'.repeat(64);rebuild();let message='';try{loadFixedManualHost('manual');}catch(e){message=(e as Error).message;}
 assert.equal(archiveCalls,before+2);assert.notEqual(message,'DSH identity denied');
});

test('manual host binds approved environment to the current host environment',()=>{
 a.mode='manual';a.dshExecutable='C:\\INERT\\dsh.exe';a.dshExecutableDigest='5'.repeat(64);
 a.dshExecutableVersion='0.2.2-rc.5';a.dshAsarDigest='8'.repeat(64);a.dshProfileDigest='6'.repeat(64);
 a.responseCompatibilityVerified=true;a.responseEvidenceDigest='9'.repeat(64);a.environmentDigest='1'.repeat(64);
 archiveDigest='8'.repeat(64);hostEnvironmentDigest='2'.repeat(64);rebuild();
 assert.throws(()=>loadFixedManualHost('manual'),/manual environment denied/);
 hostEnvironmentDigest='1'.repeat(64);rebuild();let message='';try{loadFixedManualHost('manual');}catch(e){message=(e as Error).message;}
 assert.notEqual(message,'manual environment denied');
});
