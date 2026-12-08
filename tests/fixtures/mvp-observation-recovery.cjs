
const {mock}=require('node:test');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');
const scenario=process.argv[2],root=join('C:\\INERT-DCO','DCO','consult-private'),manualEnabled=scenario.endsWith('-both');
const mode=scenario.includes('manual')?'manual':scenario.includes('unknown-mode')?'unknown':'observation';
const bundle={approval:{mode,implementationDigest:'a'.repeat(64)},configuration:{synthetic:true}};
const raw=JSON.stringify(bundle);
const files=new Map([[join(root,'manual.disabled'),'disabled']]);
if(scenario.startsWith('archive')||scenario==='recover-active'){
 files.set(join(root,'manual-evidence.json'),raw);
 files.set(join(root,'manual-configuration.json'),JSON.stringify(bundle.configuration));
 files.set(join(root,'manual-approval.json'),JSON.stringify(bundle.approval));
}
let writes=0,unlinks=0,records=0,checks=0,digestChecks=0,confirmed=false,out='',launches=0;
const fail=()=>{launches++;throw Error('unexpected process-related operation');};
const fakeFs={
 existsSync:p=>files.has(String(p)),
 lstatSync:p=>{const v=files.get(String(p));if(v===undefined)throw Error('missing');return {size:Buffer.byteLength(v),isSymbolicLink:()=>false,isFile:()=>true};},
 readFileSync:p=>{if(!files.has(String(p)))throw Error('missing');return files.get(String(p));},
 openSync:(p,mode)=>{if(mode!=='wx'||files.has(String(p)))throw Error('conflict');files.set(String(p),'');writes++;return String(p);},
 writeFileSync:(p,data)=>files.set(String(p),String(data)),
 fsyncSync:()=>{},closeSync:()=>{},
 unlinkSync:p=>{unlinks++;files.delete(String(p));},
 realpathSync:p=>p
};
mock.module('node:fs',{namedExports:fakeFs});
mock.module('node:process',{namedExports:{stdin:{isTTY:true},stdout:{isTTY:true,write:s=>{out+=s;}}}});
mock.module('node:readline/promises',{namedExports:{createInterface:()=>({question:async prompt=>{confirmed=true;return prompt.includes('ARCHIVE')?'ARCHIVE PREPARATION':'RECOVER MANUAL';},close(){}})}});
const mod=(p,namedExports)=>mock.module(pathToFileURL(join(process.cwd(),p)).href,{namedExports});
mod('src/providers/manual-response.ts',{scan(){}});
mod('src/providers/manual-process.ts',{REAL_MANUAL_ENABLED:manualEnabled,REAL_OBSERVATION_ENABLED:true,realModeEnabled:m=>m==='observation'||manualEnabled&&m==='manual',issueOfficialObservationCapability:fail,runOfficialObservation:fail});
mod('src/consult/windows-private-root.ts',{resolveWindowsHostFolders:()=>({localAppData:'C:\\INERT-DCO'}),verifyWindowsPrivateRoot(){}});
mod('src/consult/manual-host.ts',{loadFixedManualHost:fail});
mod('src/consult/config-evidence.ts',{manualExecutionEnvironment:fail,manualEnvironmentDigest:fail,officialClientObservationDigest:fail,officialClientProvenanceDigest:fail});
mod('src/consult/code-integrity.ts',{implementationDigest:()=>{digestChecks++;return scenario==='recover-old-implementation'||scenario==='recover-implementation-race'&&confirmed?'b'.repeat(64):'a'.repeat(64);}});
mod('src/consult/file-integrity.ts',{digestStableFile:fail,digestDshArchive:fail});
mod('src/consult/capture.ts',{captureConsultProcess:fail});
mod('src/dsh/setup-authority.ts',{loadSetupAuthority:fail,validSetupInspectionExit:fail});
mod('src/dsh/recipient-guard.ts',{parseProfileInspection:fail});
mod('src/dsh/profile-storage.ts',{prepareProfileStorage:fail});
mod('src/dsh/manual-profile.ts',{manualProfileArtifacts:fail});
mod('src/contracts.ts',{digest:fail});
mod('src/consult/manual-manifest.ts',{manualArgv:fail});
mod('src/consult/operator-evidence.ts',{manualInputDigest:fail,operatorScopeDigest:fail,STABLE_ATTESTATION_KINDS:[],attestationSetDigest:fail,
 validateOperatorBundle:()=>{if(scenario==='recover-stale')throw Error('stale');},
 validateRecovery:()=>{checks++;if(scenario==='recover-unresolved'||scenario==='recover-race'&&checks===2)throw Error('unresolved');}});
mod('src/consult/manual-record.ts',{ManualAttemptRecord:class{snapshot(){records++;return scenario==='archive-unresolved'?[{local_closure:'unknown'}]:[];}close(){}}});
const oldArgv=process.argv;
process.argv=[oldArgv[0],join(process.cwd(),'src/consult/operator.ts'),scenario.startsWith('archive')?'archive':'recover',join(root,'new.dco-evidence.json')];
files.set(join(root,'new.dco-evidence.json'),raw);
(async()=>{await import(pathToFileURL(join(process.cwd(),'src/consult/operator.ts')).href);await new Promise(r=>setTimeout(r,30));
 const ok=process.exitCode!==1;process.exitCode=0;
 process.stdout.write(JSON.stringify({ok,out,writes,unlinks,records,checks,digestChecks,confirmed,marker:files.has(join(root,'manual.disabled')),active:files.has(join(root,'manual-evidence.json')),archived:files.has(join(root,'manual-evidence-'+createHash('sha256').update(raw).digest('hex')+'.json')),launches})+'\n');
})().catch(e=>{process.stderr.write(String(e));process.exitCode=2;});
