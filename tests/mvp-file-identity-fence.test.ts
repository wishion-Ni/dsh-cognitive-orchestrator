import {test,mock} from 'node:test';
import assert from 'node:assert/strict';

let scenario='link',opens=0,closes=0,stats=0;
const stable=()=>({dev:1,ino:2,size:0,mtimeMs:3,ctimeMs:4,isFile:()=>true,isSymbolicLink:()=>false});
mock.module('node:fs',{namedExports:{
 lstatSync:()=>scenario==='link'?{...stable(),isSymbolicLink:()=>true}:stable(),
 realpathSync:(p:string)=>p,
 openSync:()=>{opens++;return 1;},
 readSync:()=>0,
 fstatSync:()=>{stats++;return stats===1?stable():{...stable(),mtimeMs:99};},
 closeSync:()=>{closes++;}
}});
const {digestStableFile}=await import('../src/consult/file-integrity.ts');

test('physical identity denies a symbolic link before opening',()=>{
 scenario='link';assert.throws(()=>digestStableFile('C:\\INERT\\archive'),/identity denied/);assert.equal(opens,0);
});
test('changed opened metadata denies and still closes the descriptor',()=>{
 scenario='changed';stats=0;assert.throws(()=>digestStableFile('C:\\INERT\\archive'),/identity denied/);
 assert.equal(opens,1);assert.equal(closes,1);
});
