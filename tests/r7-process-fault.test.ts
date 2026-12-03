import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,realpathSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fixture} from '../fixtures/synthetic.ts';
import {DurableOfflineCoordinator} from '../src/durable.ts';
import {createR7SyntheticBackend,r7Identity} from '../src/providers/r7-synthetic.ts';

for(const mode of ['exception','fallback'])test('R7 '+mode+' cannot infer local quiescence from a settled promise',()=>{
 const p=mkdtempSync(join(tmpdir(),'dco-r7-fault-'));
 try{
  const child=spawnSync(process.execPath,['--no-warnings','--experimental-test-module-mocks','tests/r7-process-fault-child.cjs',mode,p],{encoding:'utf8',timeout:15000});
  assert.equal(child.status,0,child.stderr);assert.match(child.stdout,/unresolved retained/);
  const f=fixture();Object.assign(f.options.host,r7Identity);Object.assign(f.options.grant,r7Identity);
  const {mockOnly,...capability}=f.options.capability;f.options.capability={...capability,provider:r7Identity.provider,adapterVersion:r7Identity.adapterVersion,syntheticProcessOnly:true} as any;
  const backend=createR7SyntheticBackend(mode==='fallback'?'hang':'normal'),d=new DurableOfflineCoordinator(p,{...f.options,syntheticBackend:backend},null,null,'resume');
  const s=d.snapshot();assert.ok(['cancelled','unknown_in_flight'].includes(s.items[0].phase));assert.equal(s.reservations,1);
  assert.throws(()=>d.submit(f.request),/unresolved/);assert.equal(backend.invocations,0);d.close();
 }finally{assert.equal(lstatSync(p).isSymbolicLink(),false);const actual=realpathSync(p),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-r7-fault-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});}
});
