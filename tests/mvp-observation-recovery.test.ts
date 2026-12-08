
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

function run(scenario:string){
 const r=spawnSync(process.execPath,['--no-warnings','--experimental-test-module-mocks','tests/fixtures/mvp-observation-recovery.cjs',scenario],{shell:false,encoding:'utf8',timeout:5000});
 assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
}
test('observation archive preserves the evidence before removing preparation',()=>{
 const r=run('archive-observation');assert.equal(r.ok,true);assert.equal(r.archived,true);assert.equal(r.active,false);assert.equal(r.marker,true);assert.equal(r.writes,1);assert.equal(r.unlinks,3);assert.equal(r.launches,0);
});
test('observation archive remains available when Manual is enabled',()=>{
 const r=run('archive-observation-both');assert.equal(r.ok,true);assert.equal(r.archived,true);assert.equal(r.active,false);assert.equal(r.marker,true);assert.equal(r.launches,0);
});
test('Manual recovery is available only when Manual is enabled',()=>{
 const r=run('recover-manual-both');assert.equal(r.ok,true);assert.equal(r.checks,2);assert.equal(r.marker,false);assert.equal(r.launches,0);
});
test('disabled Manual evidence cannot be archived or recovered',()=>{
 const a=run('archive-manual');assert.equal(a.ok,false);assert.equal(a.active,true);assert.equal(a.marker,true);assert.equal(a.writes,0);assert.equal(a.unlinks,0);
 for(const mode of ['manual','unknown-mode']){const r=run('recover-'+mode);assert.equal(r.ok,false);assert.equal(r.marker,true);assert.equal(r.unlinks,0);assert.equal(r.launches,0);}
 const unknown=run('archive-unknown-mode');assert.equal(unknown.ok,false);assert.equal(unknown.active,true);assert.equal(unknown.unlinks,0);
});
test('observation recovery rechecks retained state before removing the fence',()=>{
 const r=run('recover-observation');assert.equal(r.ok,true);assert.equal(r.checks,2);assert.equal(r.digestChecks,2);assert.equal(r.marker,false);assert.equal(r.unlinks,1);assert.equal(r.launches,0);
});
test('stale implementation is denied before confirmation and preserves the fence',()=>{
 const r=run('recover-old-implementation');assert.equal(r.ok,false);assert.equal(r.confirmed,false);assert.equal(r.digestChecks,1);assert.equal(r.checks,0);assert.equal(r.marker,true);assert.equal(r.unlinks,0);assert.equal(r.launches,0);
});
test('implementation change during confirmation preserves the fence',()=>{
 const r=run('recover-implementation-race');assert.equal(r.ok,false);assert.equal(r.confirmed,true);assert.equal(r.digestChecks,2);assert.equal(r.checks,1);assert.equal(r.marker,true);assert.equal(r.unlinks,0);assert.equal(r.launches,0);
});
test('stale evidence, unresolved state, and changed state preserve the fence',()=>{
 for(const scenario of ['recover-stale','recover-unresolved','recover-race','recover-active','archive-unresolved']){const r=run(scenario);assert.equal(r.ok,false,scenario);assert.equal(r.marker,true,scenario);assert.equal(r.unlinks,0,scenario);assert.equal(r.launches,0,scenario);}
});
