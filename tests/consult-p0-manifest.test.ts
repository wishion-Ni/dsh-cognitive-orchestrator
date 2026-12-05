import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {p0Input,p0Argv,P0_INPUT_SHA256,P0_LIMITS} from '../src/consult/p0-manifest.ts';

test('fixed P0 input is identical to the adopted independently reviewable excerpt',()=>{
  const doc=readFileSync('docs/decisions/ADR-0009.md','utf8').replace(/\r\n/g,'\n');
  const match=doc.match(/<!-- P0_INPUT_BEGIN -->\n```text\n([\s\S]*?)\n```\n<!-- P0_INPUT_END -->/);
  assert.ok(match);const bytes=p0Input();assert.deepEqual(bytes,Buffer.from(match[1],'utf8'));assert.equal(bytes.length,986);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),P0_INPUT_SHA256);
  assert.deepEqual(P0_LIMITS,{input:2048,stdout:4096,stderr:2048,deadlineMs:60000,cleanupMs:1000});
});
test('P0 invocation preserves empty and literal arguments and never supplies a model by default',()=>{
  assert.deepEqual(p0Argv('host-selected-fixture'),['--print','--output-format','json','--tools','','--disallowedTools','mcp__*',
    '--strict-mcp-config','--no-session-persistence','--safe-mode','--model','host-selected-fixture']);
  for(const model of ['', 'a b', '--option=x', 'a\nother'])assert.throws(()=>p0Argv(model),/invalid/);
});
