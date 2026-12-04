import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import childProcess from 'node:child_process';
import {privateP0Manifest,privateP0Readiness,runPrivateP0} from '../src/providers/private-p0-diagnostic.ts';

test('disabled P0 manifest fixes candidate argv and historical identity without claiming admission',()=>{
  const m=privateP0Manifest();
  assert.equal(m.status,'disabled');assert.equal(m.executableVersion,'2.1.334');
  assert.equal(m.executablePath,null);assert.equal(m.resource,null);assert.equal(m.model,null);
  assert.equal(m.configuration,null);assert.equal(m.authorization,null);
  assert.deepEqual(m.argvPrefix,['--print','--output-format','json','--tools','','--disallowedTools','mcp__*','--strict-mcp-config','--no-session-persistence','--model']);
  assert.equal(Buffer.byteLength(m.input,'utf8'),21);
  assert.equal(createHash('sha256').update(m.input,'utf8').digest('hex'),m.inputSha256);
  assert.deepEqual(m.limits,{inputBytes:8192,stdoutBytes:65536,stderrBytes:16384,deadlineMs:60000,launches:1});
  assert.ok(Object.isFrozen(m)&&Object.isFrozen(m.argvPrefix)&&Object.isFrozen(m.limits));
});

test('claims and repeat calls cannot create a process, reserve resources or release output',async(t)=>{
  let attempts=0;
  for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'] as const){
    t.mock.method(childProcess,name,(()=>{attempts++;throw Error('unexpected process creation');}) as never);
  }
  assert.equal(privateP0Readiness().ready,false);assert.ok(Object.isFrozen(privateP0Readiness().blockers));
  const run=runPrivateP0 as (...args:unknown[])=>ReturnType<typeof runPrivateP0>;
  for(const claim of [undefined,{authorized:true,billing:'safe',resource:'real',model:'model',command:'claude.exe'}]){
    const result=await run(claim);
    assert.deepEqual(result,{status:'blocked',processCreation:'not_attempted',localClosure:'not_started',executionExit:'unknown',logicalCompletion:'unknown',remoteQuiescence:'unknown',remoteEffects:'unknown',usage:'unknown',journalPersistence:'not_attempted',launchCount:0});
    assert.equal('candidate' in result,false);assert.equal('stdout' in result,false);assert.equal('release' in result,false);
  }
  assert.equal(attempts,0);
});
