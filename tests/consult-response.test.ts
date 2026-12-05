import test from 'node:test';
import assert from 'node:assert/strict';
import {parseConsultResponse} from '../src/consult/response.ts';
const valid=JSON.stringify({type:'result',subtype:'success',is_error:false,stop_reason:'end_turn',terminal_reason:'completed',result:'inert',extension:{x:1}});
test('accepts bounded extensions without granting authority',()=>{
  const r=parseConsultResponse(Buffer.from(valid),65536);assert.deepEqual(r,{result:'inert',remote:'unknown',effects:'unknown',usage:'unknown',billing:'unknown'});
});
test('rejects malformed and contradictory status, duplicates and invalid UTF-8',()=>{
  for(const s of [valid.replace('"type":"result"','"type":"result","t\\u0079pe":"result"'),valid.replace('"x":1','"x":1,"x":2'),valid.replace('"is_error":false','"is_error":true'),valid.replace('"terminal_reason":"completed"','"terminal_reason":"end_turn"'),valid.replace('"extension":','"error":{"message":"failed"},"extension":'),valid+'{}','{'])assert.throws(()=>parseConsultResponse(Buffer.from(s),65536));
  assert.throws(()=>parseConsultResponse(Buffer.from([0xff]),65536));assert.throws(()=>parseConsultResponse(Buffer.from(valid),5));
});
test('bounds nested extension fields',()=>{
  const root=JSON.parse(valid);root.extension=Array.from({length:513},()=>0);assert.throws(()=>parseConsultResponse(Buffer.from(JSON.stringify(root)),65536),/field limit/);
});
