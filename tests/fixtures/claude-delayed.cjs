'use strict';
// Inert delayed candidate: never contacts a provider. The delay lets the
// bounded Daily release budget be measured against a realistic latency.
const fs = require('node:fs');
const delay = Number(process.argv[2]);
const marker = process.argv[3];
if (!Number.isSafeInteger(delay) || delay < 0) process.exit(2);
if (marker) fs.writeFileSync(marker + '.start', String(Date.now()));
const parts = [];
process.stdin.on('data', chunk => parts.push(chunk));
process.stdin.on('end', () => {
  const input = Buffer.concat(parts).toString('utf8');
  const body = JSON.stringify({
    type: 'result', subtype: 'success', is_error: false,
    stop_reason: 'end_turn', terminal_reason: 'completed', result: input, num_turns: 1,
    usage: {
      input_tokens: 3, cache_creation_input_tokens: 2, cache_read_input_tokens: 1,
      output_tokens: 4, reasoning_tokens: 1,
    },
    duration_ms: delay, duration_api_ms: delay,
  });
  setTimeout(() => {
    if (marker) fs.writeFileSync(marker + '.end', String(Date.now()));
    process.stdout.write(body);
  }, delay);
});
