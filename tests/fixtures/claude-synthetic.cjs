'use strict';
// Hand-authored synthetic process. Never contacts a provider.
const mode = process.argv[2];
const parts = [];
process.stdin.on('data', chunk => parts.push(chunk));
process.stdin.on('end', () => {
  const input = Buffer.concat(parts).toString('utf8');
  const result = mode === 'boundary' ? JSON.stringify({input,argv:process.argv.slice(1),cwd:process.cwd(),env:Object.keys(process.env).sort()}) : input;
  const body = JSON.stringify({type:'result',subtype:'success',is_error:false,stop_reason:'end_turn',terminal_reason:'completed',result,num_turns:1,
    usage:{input_tokens:3,cache_creation_input_tokens:2,cache_read_input_tokens:1,output_tokens:4,reasoning_tokens:1},duration_ms:12,duration_api_ms:8});
  if (mode === 'hang') { setTimeout(() => process.stdout.write(body), 1000); return; }
  if (mode === 'overflow-out') { process.stdout.write('x'.repeat(65537)); return; }
  if (mode === 'overflow-err') { process.stderr.write('x'.repeat(16385)); return; }
  if (mode === 'invalid-utf8') { process.stdout.write(Buffer.from([0xff])); return; }
  if (mode === 'exit-nonzero') { process.stdout.write(body); process.exitCode = 7; return; }
  if (mode === 'stderr') process.stderr.write('synthetic diagnostic');
  const bytes = Buffer.from(body);
  if (mode === 'split') { for (const byte of bytes) process.stdout.write(Buffer.from([byte])); return; }
  process.stdout.write(bytes);
});
