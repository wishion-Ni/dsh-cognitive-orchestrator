import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve, basename} from 'node:path';
import {createSyntheticAdapter,parseSyntheticResponse} from '../src/providers/claude-code.ts';
import {syntheticRunner,limits,type ProcessResult} from '../src/providers/windows-process.ts';

const success=(stdout:string|Buffer,changes:Partial<ProcessResult>={}):ProcessResult=>({dispatch:'possibly_sent',complete:true,exitCode:0,signal:null,stdout:Buffer.from(stdout),stderr:Buffer.alloc(0),reason:'closed',remote:'unknown_in_flight',elapsedMs:10,creationAttempted:true,spawnObserved:true,exitObserved:true,...changes});
const payload=(more:Record<string,unknown>={})=>JSON.stringify({type:'result',subtype:'success',is_error:false,stop_reason:'end_turn',terminal_reason:'completed',result:'answer',num_turns:1,...more});
const run=(mode:string,text='test',options:{timeoutMs:number;signal?:AbortSignal}={timeoutMs:5000})=>createSyntheticAdapter(mode)({text},options);

test('T1 actual process success, complete close and separate release authority',async()=>{
  const r=await run('normal'); assert.equal(r.process.creationAttempted,true);assert.equal(r.process.spawnObserved,true);assert.equal(r.process.exitObserved,true);assert.equal(r.process.complete,true);
  assert.equal(r.process.exitCode,0);assert.equal(r.response?.candidate,'test');assert.equal(r.response?.evidence.publicationAuthorization,false);
});
test('T2 actual split UTF-8 survives byte boundaries',async()=>{const text='中文 𝑥² 🧪';const r=await run('split',text);assert.equal(r.response?.candidate,text);});
test('T2 invalid UTF-8 is rejected',async()=>{const r=await run('invalid-utf8');assert.equal(r.response,null);});
test('T3 input is stdin data and cannot change trusted launch fields',async()=>{
  const text='hello & | > $(echo untrusted) " %PATH%';const r=await run('boundary',text);const observed=JSON.parse(r.response!.candidate);
  assert.equal(observed.input,text);assert.equal(basename(observed.argv[0]),'claude-synthetic.cjs');assert.deepEqual(observed.argv.slice(1),['boundary']);
  assert.equal(resolve(observed.cwd),resolve('.'));
  const control=JSON.parse((await run('boundary','ordinary')).response!.candidate);
  assert.deepEqual(observed.env,control.env);assert.deepEqual(observed.argv,control.argv);assert.equal(observed.cwd,control.cwd);
  await assert.rejects(()=>createSyntheticAdapter('normal')({text,executable:'other'} as never,{timeoutMs:5000}),/shape/);
});
test('T4 nonzero, missing exit and unknown status cannot yield candidate',async()=>{
  const r=await run('exit-nonzero');assert.equal(r.process.exitCode,7);assert.equal(r.response,null);
  for(const changed of [{exitCode:null},{complete:false},{exitObserved:false},{exitCode:7},{dispatch:'not_sent' as const}])assert.throws(()=>parseSyntheticResponse(success(payload(),changed)));
});
test('T5 malformed and multiple JSON documents and duplicate escaped keys fail',()=>{
  for(const text of ['{','{}{}','not-json',payload()+' '+payload(),'{"type":"result","t\\u0079pe":"result"}', '{"x":{"a":1,"a":2}}'])assert.throws(()=>parseSyntheticResponse(success(text)));
});
test('F3 duplicate fields reject otherwise valid responses with passing controls',()=>{
  const control=payload({usage:{input_tokens:1,output_tokens:2}});
  assert.equal(parseSyntheticResponse(success(control)).candidate,'answer');
  const variants=[
    control.replace('"type":"result"','"type":"result","type":"result"'),
    control.replace('"input_tokens":1','"input_tokens":1,"input_tokens":1'),
    control.replace('"type":"result"','"type":"result","t\\u0079pe":"result"')
  ];
  for(const duplicate of variants){assert.notEqual(duplicate,control);assert.throws(()=>parseSyntheticResponse(success(duplicate)),/duplicate key/);}
});
test('T5 invalid types and contradictory semantics fail',()=>{
  for(const change of [{is_error:true},{type:'error'},{subtype:'error'},{stop_reason:'completed'},{terminal_reason:'end_turn'},{stop_reason:'unknown'},{terminal_reason:'unknown'},{stop_reason:undefined},{terminal_reason:undefined},{stop_reason:null},{terminal_reason:null},{num_turns:0},{num_turns:'1'},{result:1},{extra:true}]) assert.throws(()=>parseSyntheticResponse(success(payload(change))));
});
test('T6 stderr is isolated and does not contaminate JSON',async()=>{const r=await run('stderr');assert.equal(r.response?.candidate,'test');assert.equal(r.process.stderr.toString(),'synthetic diagnostic');});
test('T6 input and each stream have independent bounds',async()=>{
  const input=await run('normal','a'.repeat(limits.input+1));assert.equal(input.process.dispatch,'not_sent');assert.equal(input.process.creationAttempted,false);assert.equal(input.process.spawnObserved,false);
  for(const [mode,reason] of [['overflow-out','stdout_limit'],['overflow-err','stderr_limit']]){const r=await run(mode);assert.equal(r.process.reason,reason);assert.equal(r.response,null);assert.equal(r.process.stdout.length,0);}
});
test('T8 timeout fences late data and does not retry',async()=>{const r=await run('hang','data',{timeoutMs:200});assert.equal(r.process.reason,'timeout');assert.equal(r.response,null);assert.equal(r.process.stdout.length,0);assert.equal(r.process.remote,'unknown_in_flight');});
test('T8 cancellation before and after spawn',async()=>{
  const early=new AbortController();early.abort();const before=await run('normal','x',{timeoutMs:5000,signal:early.signal});assert.equal(before.process.dispatch,'not_sent');assert.equal(before.process.spawnObserved,false);
  const a=new AbortController();const promise=run('hang','x',{timeoutMs:5000,signal:a.signal});setTimeout(()=>a.abort(),200);const after=await promise;assert.equal(after.process.reason,'cancelled');assert.equal(after.response,null);assert.equal(after.process.remote,'unknown_in_flight');
});
test('T9 even clean local completion leaves remote quiescence unknown',async()=>{const r=await run('normal');assert.equal(r.process.remote,'unknown_in_flight');assert.equal(r.response?.evidence.remoteQuiescence,'unknown');});
test('T10 missing partial and invalid usage are not converted to zero',()=>{
  assert.equal(parseSyntheticResponse(success(payload())).usage.tokens,null);
  const partial=parseSyntheticResponse(success(payload({usage:{input_tokens:2}}))).usage.tokens!;assert.equal(partial.input,2);assert.equal(partial.fullInput,null);assert.equal(partial.total,null);assert.equal(partial.output,null);
  for(const usage of [{input_tokens:-1},{output_tokens:2,reasoning_tokens:3},{input_tokens:1.5},{input_tokens:1e100},{other:2}])assert.throws(()=>parseSyntheticResponse(success(payload({usage}))));
  assert.throws(()=>parseSyntheticResponse(success(payload({duration_api_ms:-1}))));
  assert.throws(()=>parseSyntheticResponse(success(payload({iterations:[{usage:{output_tokens:-1}}]}))));
});
test('T11 cache accounting, reasoning subset and overlaps never double count',()=>{
  const u={input_tokens:3,cache_creation_input_tokens:2,cache_read_input_tokens:1,output_tokens:4,reasoning_tokens:1};
  const r=parseSyntheticResponse(success(payload({usage:u,modelUsage:{synthetic:u},iterations:[{usage:u}],total_cost_usd:0.1,duration_ms:12,duration_api_ms:8})));
  assert.equal(r.usage.tokens?.fullInput,6);assert.equal(r.usage.tokens?.total,10);assert.equal(r.usage.quality,'overlap_or_coverage_unknown');
  assert.equal(r.usage.cost.apiListPriceEquivalent,0.1);assert.equal(r.usage.cost.actualIncremental,null);assert.equal(r.usage.cost.subscriptionConsumption,null);
  const conflict=parseSyntheticResponse(success(payload({usage:u,modelUsage:{synthetic:{...u,input_tokens:2}}})));assert.equal(conflict.usage.quality,'source_conflict');
  const multi=parseSyntheticResponse(success(payload({usage:u,modelUsage:{a:{...u,input_tokens:1,cache_creation_input_tokens:1,cache_read_input_tokens:0,output_tokens:2,reasoning_tokens:0},b:{...u,input_tokens:2,cache_creation_input_tokens:1,cache_read_input_tokens:1,output_tokens:2,reasoning_tokens:1}}})));
  assert.equal(multi.usage.tokens?.total,10);assert.equal(Object.keys(multi.usage.models!).length,2);
});
test('T12 arbitrary real executable or provider settings are rejected',()=>{
  for(const mode of ['claude','claude.exe','normal --permission-mode bypassPermissions',''])assert.throws(()=>syntheticRunner(mode));
});
