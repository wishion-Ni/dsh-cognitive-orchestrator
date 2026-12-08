import {test,mock} from 'node:test';
import assert from 'node:assert/strict';


let roots=0,reads=0;
mock.module('../src/providers/manual-process.ts',{namedExports:{realModeEnabled:(mode:unknown)=>mode==='observation'||mode==='manual'}});
mock.module('../src/consult/windows-private-root.ts',{namedExports:{
 resolveWindowsHostFolders:()=>{roots++;return {localAppData:'C:\\INERT-DCO-TEST'};},
 verifyWindowsPrivateRoot:()=>{}
}});
mock.module('../src/consult/config-evidence.ts',{namedExports:{manualExecutionEnvironment:()=>({cwd:'C:\\INERT\\work',temp:'C:\\INERT\\temp',env:{}}),manualEnvironmentDigest:()=>'',validateConfigurationSources:()=>true,verifyConfigurationEvidence:()=>{}}});
mock.module('../src/consult/file-integrity.ts',{namedExports:{digestStableFile:()=>'',digestDshArchive:()=>''}});
mock.module('../src/consult/code-integrity.ts',{namedExports:{implementationDigest:()=>''}});
mock.module('../src/consult/manual-record.ts',{namedExports:{ManualAttemptRecord:class{}}});
mock.module('../src/consult/manual-manifest.ts',{namedExports:{manualArgv:()=>[]}});
mock.module('node:fs',{namedExports:{realpathSync:()=>'',existsSync:(path:any)=>String(path).endsWith('manual.disabled'),
 lstatSync:()=>{reads++;throw Error('must not inspect approval');},
 readFileSync:()=>{reads++;throw Error('must not read approval');}}});
const {loadFixedManualHost}=await import('../src/consult/manual-host.ts');

test('disabled marker fences Manual and observation before approval, record or executable reads',()=>{
 assert.throws(()=>loadFixedManualHost('manual'),/manual host disabled/);assert.equal(roots,1);assert.equal(reads,0);
 assert.throws(()=>loadFixedManualHost('observation'),/manual host disabled/);
 assert.equal(roots,2);assert.equal(reads,0);
});
