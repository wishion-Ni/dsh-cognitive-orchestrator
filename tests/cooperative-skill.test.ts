import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

const skillPath=join(process.cwd(),'skills','dco-cooperative','SKILL.md');

test('production cooperative skill has valid native frontmatter and strategy boundaries',()=>{
  assert.equal(existsSync(skillPath),true);
  const text=readFileSync(skillPath,'utf8');
  const front=text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  assert.ok(front,'frontmatter required');
  const meta=Object.fromEntries(front![1].split(/\r?\n/).map(line=>{
    const at=line.indexOf(':');return [line.slice(0,at).trim(),line.slice(at+1).trim()];
  }));
  assert.equal(meta.name,'dco-cooperative');
  assert.ok(meta.description.length>80&&meta.description.length<400);
  assert.match(meta.description,/Fast Path/);
  assert.match(meta.description,/public-safe/);
  assert.match(meta.description,/second expert opinion/);
});

test('skill keeps Fast Path default and does not manufacture consultations',()=>{
  const text=readFileSync(skillPath,'utf8');
  assert.match(text,/Default: Fast Path/);
  assert.match(text,/Do not load this skill or call `dco_consult` merely because the tool is available/);
  assert.match(text,/Do not manufacture a problem/);
  assert.match(text,/One consultation should address one coherent decision/);
});

test('skill requires public-safe minimal text and forbids private transfer',()=>{
  const text=readFileSync(skillPath,'utf8');
  for(const phrase of ['public-safe plain text','private research data','credentials','raw session dumps','no tools and no file access']){
    assert.ok(text.includes(phrase),'missing privacy rule: '+phrase);
  }
  assert.match(text,/Do not paste logs, datasets, or full documents/);
});

test('skill requires one proposal, human approval, and no automatic retry',()=>{
  const text=readFileSync(skillPath,'utf8');
  assert.match(text,/Call `dco_consult` with that text/);
  assert.match(text,/The human approval card is the only authorization/);
  assert.match(text,/Do not call it again for the same bottleneck/);
  for(const status of ['completed','unavailable','declined','expired','cancelled','unknown']){
    assert.ok(text.includes('`'+status+'`'),'missing status: '+status);
  }
  assert.match(text,/Never retry an unknown outcome/);
  assert.match(text,/Do not automatically retry/);
  assert.match(text,/dispatch may already have occurred/i);
});

test('skill treats the candidate as a claim and continues the original task',()=>{
  const text=readFileSync(skillPath,'utf8');
  assert.match(text,/expert claim, not an authority or a verdict/);
  assert.match(text,/continue the original task/);
  assert.match(text,/compare it with the coordinator's own analysis/i);
});

test('skill refuses to self-enable, renew, refresh authorization, or expand scope',()=>{
  const text=readFileSync(skillPath,'utf8');
  assert.match(text,/Do not enable, renew, refresh evidence for, or reconfigure DCO/);
  assert.match(text,/Do not expand the consultation scope/);
  assert.match(text,/Do not make extra model calls merely to decide whether to call the expert/);
  assert.doesNotMatch(text,/dco_delegate/);
  assert.doesNotMatch(text,/automatically approve/i);
});

test('owner install helper targets the native user skill root without profile changes',()=>{
  const scriptPath=join(process.cwd(),'scripts','install-cooperative-skill.ps1');
  const script=readFileSync(scriptPath,'utf8');
  assert.match(script,/SupportsShouldProcess/);
  assert.match(script,/dcoHome|DshHome/);
  assert.match(script,/skills/);
  assert.match(script,/New-Item -ItemType Junction/);
  assert.match(script,/does not modify|does not install a bundle/i);
  assert.match(script,/dco-cooperative/);
  assert.match(script,/Target already exists/);
  assert.match(script,/if \(-not \$Force\)/);
});
