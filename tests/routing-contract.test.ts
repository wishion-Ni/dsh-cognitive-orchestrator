import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {TelemetryStore} from '../src/telemetry/store.ts';

const skillPath=join(process.cwd(),'skills','dco-cooperative','SKILL.md');
const docPath=join(process.cwd(),'docs','operations','DCO-SELF-007-COGNITIVE-ROUTING.md');
const read=(path:string)=>readFileSync(path,'utf8');

test('routing skill keeps valid native metadata and names all four actions',()=>{
  assert.equal(existsSync(skillPath),true);
  const text=read(skillPath);
  const front=text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  assert.ok(front,'frontmatter required');
  const meta=Object.fromEntries(front![1].split(/\r?\n/).map(line=>{
    const at=line.indexOf(':');return [line.slice(0,at).trim(),line.slice(at+1).trim()];
  }));
  assert.equal(meta.name,'dco-cooperative');
  assert.ok(meta.description.length>80&&meta.description.length<400);
  for(const phrase of ['DIRECT','VERIFY','CONSULT','ESCALATE','second expert opinion','Fast Path','public-safe'])
    assert.ok(meta.description.includes(phrase),'description missing: '+phrase);
  for(const action of ['DIRECT','VERIFY','CONSULT','ESCALATE'])
    assert.match(text,new RegExp('\\*\\*'+action+'\\*\\* — '),'action missing: '+action);
});

test('routing prefers the cheapest action and allows dynamic transition',()=>{
  const text=read(skillPath);
  assert.match(text,/Prefer the cheapest action that can settle the question/);
  assert.match(text,/DIRECT unless there is a concrete reason not to/);
  assert.match(text,/VERIFY when the uncertainty is checkable/);
  assert.match(text,/CONSULT only if all five bottleneck conditions below hold/);
  assert.match(text,/ESCALATE when progress is blocked by missing authority or prerequisites/);
  assert.match(text,/not fixed task categories/);
  assert.match(text,/can move a task between them/);
});

test('Fast Path adds no provider request, mandatory tool call, or classifier',()=>{
  const text=read(skillPath);
  assert.match(text,/Do not make a separate routing model request/);
  assert.match(text,/a mandatory routing tool call/);
  assert.match(text,/a classifier invocation/);
  assert.match(text,/DIRECT adds no provider request and no tool call/);
  assert.match(text,/Do not load this skill or call `dco_consult` merely because the tool is available/);
});

test('CONSULT requires a bottleneck, not mere uncertainty or tool availability',()=>{
  const text=read(skillPath);
  assert.match(text,/High uncertainty, high stakes, or the mere availability of `dco_consult` is not enough/);
  assert.match(text,/Prefer VERIFY over CONSULT/);
  assert.match(text,/Cheaper verification cannot settle or materially narrow the question/);
  assert.match(text,/Do not turn an escalation into a consultation/);
});

test('ESCALATE reports missing prerequisites and continues unblocked work',()=>{
  const text=read(skillPath);
  assert.match(text,/continue every part that is not blocked/);
  assert.match(text,/not because the problem is hard/);
  assert.match(text,/decision that belongs to the human/);
});

test('a conflicting candidate is verified instead of adopted, and unavailability is not retried',()=>{
  const text=read(skillPath);
  assert.match(text,/do not adopt it/);
  assert.match(text,/keep the verified fact/);
  assert.match(text,/signal to VERIFY/);
  assert.match(text,/unavailable expert leaves your independent analysis intact/);
  assert.match(text,/continue the unblocked work/);
});

test('routing observability separates observed evidence from reported choice and unknown',()=>{
  const text=read(skillPath);
  assert.match(text,/does not record which action was chosen/);
  assert.match(text,/never reports a Fast Path ratio/);
  assert.match(text,/absence of a consultation is consistent with DIRECT, VERIFY, or ESCALATE/);
  assert.match(text,/must never be counted as DIRECT/);
  assert.match(text,/model-reported, not observed/);
});

test('telemetry statistics do not fabricate a routing action or Fast Path ratio',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-routing-telemetry-'));
  try{
    const text=new TelemetryStore(root).stats('week').text;
    assert.match(text,/Fast Path ratio is not reported/);
    assert.doesNotMatch(text,/\bDIRECT\b|\bESCALATE\b/);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('evaluation document defines reproducible cases A-F without claiming execution',()=>{
  assert.equal(existsSync(docPath),true);
  const text=read(docPath);
  for(const letter of ['A','B','C','D','E','F'])
    assert.ok(text.includes('| '+letter+' |'),'missing evaluation case '+letter);
  assert.match(text,/not a hard-coded routing\s+table/);
  assert.match(text,/no real claude consultation/i);
  assert.match(text,/not executed/i);
  for(const word of ['Observed','Model-reported','Unknown'])
    assert.ok(text.includes(word),'missing telemetry class: '+word);
  assert.match(text,/rollback/i);
  assert.match(text,/implementationDigest/);
  assert.match(text,/expert enable/);
});
