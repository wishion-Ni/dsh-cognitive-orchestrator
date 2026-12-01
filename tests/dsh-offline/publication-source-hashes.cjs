'use strict';
// Read only installed package source bytes under the existing preloaded guard.
const assert=require('node:assert/strict');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
const fs=require('node:fs'),crypto=require('node:crypto');
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
for(const name of [
  'dsh-tools/src/pipeline.ts','dsh-tools/src/batch.ts','dsh-tools/src/contracts.ts',
  'dsh-session/src/index.ts','dsh-session/src/surface.ts',
  'dsh-agent-loop/src/agent.ts','dsh-agent/src/runtime-types.ts','dsh-llm/src/index.ts',
  'dsh-compaction-basic/src/region.ts','dsh-compaction-basic/src/summarizer.ts',
  'dsh-llm-retry/src/index.ts',
]) {
  const sha256=crypto.createHash('sha256').update(fs.readFileSync(base+name)).digest('hex');
  console.log(JSON.stringify({source:name,sha256}));
}
