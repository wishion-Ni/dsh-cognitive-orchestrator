
import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
let reads=0,checks=0;
mock.module('../src/consult/windows-private-root.ts',{namedExports:{
 resolveWindowsHostFolders:()=>({localAppData:'C:\\INERT-SETUP'}),
 verifyWindowsPrivateRoot:()=>{checks++;}
}});
mock.module('../src/consult/file-integrity.ts',{namedExports:{digestStableFile:()=>'',digestDshArchive:()=>''}});
mock.module('../src/consult/code-integrity.ts',{namedExports:{implementationDigest:()=>''}});
mock.module('../src/dsh/manual-profile.ts',{namedExports:{manualProfileArtifacts:()=>({})}});
mock.module('node:fs',{namedExports:{
 existsSync:()=>false,
 lstatSync:()=>{reads++;throw Error('must not read record');},
 readFileSync:()=>{reads++;throw Error('must not read record');},
 realpathSync:()=>{reads++;throw Error('must not read record');}
}});
const {loadSetupAuthority}=await import('../src/dsh/setup-authority.ts');
test('setup cannot inspect or create anything without the retained disable marker',()=>{
 assert.throws(()=>loadSetupAuthority(),/setup denied/);
 assert.equal(checks,1);assert.equal(reads,0);
});
