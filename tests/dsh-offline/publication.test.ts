import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OfflineController} from '../../src/run.ts';
import {createDcoProvider} from '../../src/dsh/provider.ts';
import {createDcoToolPlugin} from '../../src/dsh/tool.ts';
import {syntheticResult} from '../../src/providers/mock.ts';
import {fixture} from '../../fixtures/synthetic.ts';

async function candidate(text,remaining=[]) {
  const f=fixture('manual'),c=new OfflineController(f.options),p=c.submit(f.request);
  c.resolveMock(syntheticResult(remaining.length?'partial':'completed',{text,remaining}));
  const r=await p;return {c,r};
}
test('candidate limit includes huge remaining work and manifest',async()=>{let {c,r}=await candidate('x',['a'.repeat(9000)]);assert.throws(()=>c.projectCandidate(r.logicalId,r.attemptId),/too large/);});
test('candidate limit accepts exactly 8192 serialized UTF-8 bytes and rejects 8193',async()=>{let x=await candidate('x'),small=x.c.projectCandidate(x.r.logicalId,x.r.attemptId),overhead=Buffer.byteLength(JSON.stringify(small))-1;let a=await candidate('x'.repeat(8192-overhead));assert.equal(Buffer.byteLength(JSON.stringify(a.c.projectCandidate(a.r.logicalId,a.r.attemptId))),8192);let b=await candidate('x'.repeat(8193-overhead));assert.throws(()=>b.c.projectCandidate(b.r.logicalId,b.r.attemptId),/too large/);});
test('JSON escapes and UTF-8 bytes count toward candidate limit',async()=>{let x=await candidate('"\\\n'.repeat(1500));assert.throws(()=>x.c.projectCandidate(x.r.logicalId,x.r.attemptId),/too large/);let y=await candidate('界'.repeat(100));assert.ok(Buffer.byteLength(JSON.stringify(y.c.projectCandidate(y.r.logicalId,y.r.attemptId)))<8192);});

async function gatedTool(change,postChange=()=>{}) {
  const f=fixture(),agent={},abort=new AbortController();let c,release,entered;
  const atDispose=new Promise(r=>{entered=r}),gate=new Promise(r=>{release=r});
  const owned=createDcoProvider(()=>c=new OfflineController(f.options));owned.bindParent(agent);
  const wrapper={async start(req){let h=await owned.toolProvider.start(req);return {...h,async dispose(){entered();await gate;await h.dispose();}}}};
  let tool;createDcoToolPlugin(wrapper,x=>x)({tools:{register(x){tool=x;}}});
  const exec={agent,signal:abort.signal,token:Symbol('test')}, result=tool.execute({request:JSON.stringify(f.request)},exec);
  await atDispose;change({c,abort,f});release();const receipt=await result;assert.deepEqual(receipt,{ready:true});postChange({c,abort,f});const final=tool.finalizeContent(exec,{isError:false});return {text:final[0].text};
}
for(const [label,change] of [
 ['cancel',({abort})=>abort.abort()],
 ['revoke',({c})=>c.revoke()],
 ['input change',({c})=>c.changeInput('note','changed')],
 ['version change',({c})=>c.changeBaseline('new-revision')],
])test('post-dispose publication rejects '+label,async()=>{await assert.rejects(gatedTool(change));});
test('post-dispose unchanged candidate may be published',async()=>{let out=await gatedTool(()=>{});assert.equal(JSON.parse(out.text).text,'synthetic result');});

for(const [label,change] of [['cancel',({abort})=>abort.abort()],['revoke',({c})=>c.revoke()],['input',({c})=>c.changeInput('note','changed')],['revision',({c})=>c.changeBaseline('new')]])test('host finalizer suppresses candidate after '+label,async()=>{const out=JSON.parse((await gatedTool(()=>{},change)).text);assert.equal(out.status,'quarantined');assert.equal(out.accepted,false);assert.equal(out.text,undefined);});
