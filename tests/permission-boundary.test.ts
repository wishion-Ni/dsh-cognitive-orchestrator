import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,realpathSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {spawnSync} from 'node:child_process';

test('synthetic cwd alone does not prevent access outside cwd or subprocess creation',()=>{
 const root=mkdtempSync(join(tmpdir(),'dco007-boundary-'));
 try{
  const inner=join(root,'inside'),outer=join(root,'outside.txt');mkdirSync(inner);writeFileSync(outer,'synthetic only');
  const code="const fs=require('node:fs'),cp=require('node:child_process');const text=fs.readFileSync(process.argv[1],'utf8');const c=cp.spawnSync(process.execPath,['-e','process.stdout.write(\\\"child\\\")'],{env:{SystemRoot:process.env.SystemRoot}});process.stdout.write(JSON.stringify({outside:text,child:c.stdout.toString(),status:c.status}))";
  const result=spawnSync(process.execPath,['-e',code,outer],{cwd:inner,env:{SystemRoot:process.env.SystemRoot},encoding:'utf8',timeout:10000});
  assert.equal(result.status,0);assert.deepEqual(JSON.parse(result.stdout),{outside:'synthetic only',child:'child',status:0});
 }finally{assert.equal(lstatSync(root).isSymbolicLink(),false);const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco007-boundary-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});}
});
