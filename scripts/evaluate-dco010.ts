import {evaluate,summarize} from '../fixtures/dco010-evaluate.ts';
const rows=await evaluate();
console.log(JSON.stringify({summary:summarize(rows),rows},null,2));
