import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {decodeUtf8Strict, parseJsonStrict} from '../src/project-state/json.ts';
import {canonicalize, sha256Canonical} from '../src/project-state/jcs.ts';
import {digestOf, validateHandoff, validateProjectState} from '../src/project-state/validator.ts';
import {exportEvidence, exportResume, exportTask} from '../src/project-state/exporter.ts';

const fixture = () => resolve('fixtures/project-state/valid/synthetic-project.json');
const load = (): any => parseJsonStrict(decodeUtf8Strict(readFileSync(fixture()))) as any;
const clone = (value: any): any => JSON.parse(JSON.stringify(value));
const fresh = (mutate: (state: any) => void): any => {
  const state = clone(load());
  mutate(state);
  state.digest.value = digestOf(state);
  return state;
};
const codes = (issues: {code: string}[]): Set<string> => new Set(issues.map(issue => issue.code));

test('RFC 8785 JCS vectors and number/Unicode rules', () => {
  assert.equal(canonicalize({b: 1, a: 2}), '{"a":2,"b":1}');
  assert.equal(canonicalize({a: '\u20ac'}), '{"a":"€"}');
  assert.equal(canonicalize([56, {a: 1}]), '[56,{"a":1}]');
  assert.equal(canonicalize([333333333.33333329, 1e30, 4.5, 2e-3, 1e-27]), '[333333333.3333333,1e+30,4.5,0.002,1e-27]');
  assert.equal(canonicalize({numbers: [333333333.33333329, 1e30, 4.5, 2e-3, 1e-27], string: '€$\u000f\n'}),
    '{"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$\\u000f\\n"}');
  assert.equal(canonicalize({'\u000f': 4, '1': 3, a: 2, '€': 1}), '{"\\u000f":4,"1":3,"a":2,"€":1}');
  assert.equal(canonicalize(-0), '0');
  assert.throws(() => canonicalize(Number.NaN), /not finite/);
});

test('strict JSON parsing rejects duplicate keys, unsafe integers, invalid Unicode and UTF-8', () => {
  assert.throws(() => parseJsonStrict('{"a":1,"a":2}'), (error: any) => error.code === 'DUPLICATE_KEY');
  assert.throws(() => parseJsonStrict('{"a":9007199254740993}'), (error: any) => error.code === 'UNSAFE_INTEGER');
  assert.throws(() => parseJsonStrict('{"a":"\\uD800"}'), (error: any) => error.code === 'INVALID_UNICODE');
  assert.throws(() => decodeUtf8Strict(Buffer.from([0xff])), (error: any) => error.code === 'INVALID_UTF8');
  assert.throws(() => parseJsonStrict('{"a":1} trailing'), (error: any) => error.code === 'TRAILING_CONTENT');
});

test('valid synthetic state passes schema, semantics and canonical digest', () => {
  const state = load();
  assert.deepEqual(validateProjectState(state), []);
  assert.equal(digestOf(state), state.digest.value);
  assert.equal(state.records.length, 24);
  assert.equal(state.evidence.length, 10);
  assert.equal(state.links.length, 38);
});

test('unknown schema fields are rejected', () => {
  const state = fresh(value => { value.records[0].extra = true; });
  assert.ok(codes(validateProjectState(state)).has('SCHEMA_UNKNOWN_FIELD'));
});

test('duplicate IDs, dangling links and missing conditions are rejected', () => {
  assert.ok(codes(validateProjectState(fresh(value => value.records.push(clone(value.records[0]))))).has('DUPLICATE_ID'));
  assert.ok(codes(validateProjectState(fresh(value => { value.links[0].to = 'EV-999'; }))).has('DANGLING_REFERENCE'));
  assert.ok(codes(validateProjectState(fresh(value => { delete value.records.find((record: any) => record.id === 'OBS-001').conditions; }))).has('MISSING_CONDITIONS'));
});

test('missing evidence and unsupported verified promotion are rejected', () => {
  const missing = fresh(value => { value.links = value.links.filter((link: any) => link.id !== 'L-001'); });
  assert.ok(codes(validateProjectState(missing)).has('MISSING_EVIDENCE'));
  const promoted = fresh(value => {
    const p = value.records.find((record: any) => record.id === 'P-001');
    p.epistemicStatus = 'verified';
    p.review.attestation = 'self_declared';
  });
  assert.ok(codes(validateProjectState(promoted)).has('UNSUPPORTED_VERIFICATION'));
});

test('digest mismatch is rejected without repair', () => {
  const state = load();
  state.records[0].statement += ' changed';
  const issues = validateProjectState(state);
  assert.ok(codes(issues).has('DIGEST_MISMATCH'));
  assert.notEqual(digestOf(state), state.digest.value);
});

test('supersession and task-dependency cycles are rejected', () => {
  const superseded = fresh(value => {
    value.records.find((record: any) => record.id === 'CALC-001').lifecycle = 'superseded';
    value.links.push({id: 'L-039', from: 'CALC-002', to: 'CALC-001', relation: 'supersedes', createdAt: '2026-12-05T12:00:00+09:00'});
  });
  assert.ok(codes(validateProjectState(superseded)).has('SUPERSESSION_CYCLE'));

  const dependency = fresh(value => {
    const task = clone(value.records.find((record: any) => record.id === 'TASK-001'));
    task.id = 'TASK-002';
    value.records.push(task);
    value.links.push({id: 'L-040', from: 'TASK-001', to: 'TASK-002', relation: 'depends_on', createdAt: '2026-12-05T12:00:00+09:00'});
    value.links.push({id: 'L-041', from: 'TASK-002', to: 'TASK-001', relation: 'depends_on', createdAt: '2026-12-05T12:00:00+09:00'});
  });
  assert.ok(codes(validateProjectState(dependency)).has('DEPENDENCY_CYCLE'));
});

test('resume export preserves conditions, negative results, refutations, conflicts and excludes superseded records', () => {
  const state = load();
  const result = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384});
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const handoff: any = result.handoff;
  const records = handoff.taskContext;
  assert.equal(records.find((record: any) => record.id === 'OBS-003').negativeResult, true);
  assert.equal(records.find((record: any) => record.id === 'H-002').refuted, true);
  assert.match(records.find((record: any) => record.id === 'OBS-001').conditions, /40% RH/);
  assert.match(records.find((record: any) => record.id === 'OBS-001').conditions, /ns/);
  assert.equal(records.find((record: any) => record.id === 'OBS-001').reviewStatus, 'reviewed');
  assert.equal(records.find((record: any) => record.id === 'OBS-001').scope, 'project');
  assert.equal(records.some((record: any) => record.id === 'CALC-002'), false);
  assert.equal(handoff.conflicts.some((conflict: any) => conflict.id === 'CF-001'), true);
  assert.equal(handoff.resumeCore.observationIds.includes('OBS-003'), true);
  assert.equal(handoff.resumeCore.calculationIds.includes('CALC-002'), false);
  assert.equal(Buffer.byteLength(canonicalize(handoff), 'utf8'), handoff.budget.usedBytes);
});

test('budget overflow fails explicitly instead of truncating science', () => {
  const result = exportResume(load(), {statePath: fixture(), taskId: 'resume-test', maxBytes: 1000});
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.issues[0].code, 'CONTEXT_BUDGET_EXCEEDED');
});

test('disclosure blocks required records and hides optional restricted evidence IDs', () => {
  const blocked = fresh(value => { value.records.find((record: any) => record.id === 'OBS-001').disclosure = 'restricted'; });
  const refused = exportResume(blocked, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384});
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.issues[0].code, 'MUST_READ_DISCLOSURE_BLOCKED');

  const hidden = fresh(value => { value.evidence.find((item: any) => item.id === 'EV-005').disclosure = 'restricted'; });
  const result = exportResume(hidden, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384});
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(JSON.stringify(result.handoff).includes('EV-005'), false);
  assert.equal(result.handoff.omitted.some((entry: any) => entry.category === 'disclosure'), true);
  assert.equal(result.handoff.completeness, 'bounded');
});

test('task and evidence export reject unknown selections and bind the source state', () => {
  const state = load();
  const task = exportTask(state, {statePath: fixture(), taskId: 'task', maxBytes: 32768, records: ['OBS-003', 'OBS-004']});
  assert.equal(task.ok, true);
  if (task.ok) {
    assert.equal(task.handoff.stateRef.revision, state.revision);
    assert.equal(task.handoff.stateRef.sha256, state.digest.value);
    assert.equal(task.handoff.taskContext.length, 2);
  }
  const missingRecord = exportTask(state, {statePath: fixture(), taskId: 'task', maxBytes: 32768, records: ['NOPE-001']});
  assert.equal(missingRecord.ok, false);
  if (!missingRecord.ok) assert.equal(missingRecord.issues[0].code, 'UNKNOWN_RECORD');
  const unknownEvidence = exportEvidence(state, {statePath: fixture(), taskId: 'evidence', maxBytes: 16384, evidence: ['EV-006']});
  assert.equal(unknownEvidence.ok, true);
  if (unknownEvidence.ok) assert.equal(unknownEvidence.handoff.evidenceRefs[0].integrity.status, 'unknown');
  const missingEvidence = exportEvidence(state, {statePath: fixture(), taskId: 'evidence', maxBytes: 16384, evidence: ['EV-999']});
  assert.equal(missingEvidence.ok, false);
  if (!missingEvidence.ok) assert.equal(missingEvidence.issues[0].code, 'UNKNOWN_EVIDENCE');
});

test('handoff schema and state binding are validated', () => {
  const state = load();
  const result = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384});
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(validateHandoff(result.handoff, state), []);
  const tampered = clone(result.handoff);
  tampered.stateRef.revision = 99;
  assert.ok(codes(validateHandoff(tampered, state)).has('HANDOFF_STATE_MISMATCH'));

  const delta = clone(result.handoff);
  delta.kind = 'state_delta';
  delete delta.resumeCore;
  delta.base = {revision: 2, sha256: 'a'.repeat(64)};
  delta.target = {revision: 3, sha256: state.digest.value};
  delta.delta = {base: delta.base, target: delta.target, addedRecordIds: [], addedEvidenceIds: [], addedLinkIds: [], updatedRecordIds: [], supersededRecordIds: [], conflictIds: []};
  assert.deepEqual(validateHandoff(delta, state), []);
  delete delta.base;
  assert.ok(codes(validateHandoff(delta, state)).has('SCHEMA_REQUIRED'));
});

test('disclosure escalation and lowering below project metadata are rejected', () => {
  const state = load();
  const broad = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384, maxDisclosure: 'restricted'});
  assert.equal(broad.ok, false);
  if (!broad.ok) assert.equal(broad.issues[0].code, 'DISCLOSURE_ESCALATION');
  const narrow = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384, maxDisclosure: 'public'});
  assert.equal(narrow.ok, false);
  if (!narrow.ok) assert.equal(narrow.issues[0].code, 'PROJECT_DISCLOSURE_EXCEEDED');
});

test('project-state skill is read-only and does not install itself', () => {
  const text = readFileSync(resolve('skills/dco-project-state/SKILL.md'), 'utf8');
  assert.match(text, /name: dco-project-state/);
  assert.match(text, /read-only/i);
  assert.match(text, /Do not edit `project-state.json` directly/);
  assert.match(text, /grants no tool, file, provider, resource, or disclosure authority/);
  assert.doesNotMatch(text, /install it into the live profile/i);
});

test('exporter does not mutate the source state', () => {
  const before = readFileSync(fixture());
  exportResume(load(), {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384});
  exportTask(load(), {statePath: fixture(), taskId: 'task', maxBytes: 32768, records: ['OBS-003']});
  assert.deepEqual(readFileSync(fixture()), before);
});

test('CLI validate, verify-digest and export are read-only and refuse overwrite', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dco-project-state-'));
  try {
    const cli = resolve('scripts/project-state.ts');
    const validate = spawnSync(process.execPath, [cli, 'validate', fixture()], {cwd: process.cwd(), encoding: 'utf8'});
    assert.equal(validate.status, 0, validate.stderr);
    assert.match(validate.stdout, /"ok": true/);
    const verify = spawnSync(process.execPath, [cli, 'verify-digest', fixture()], {cwd: process.cwd(), encoding: 'utf8'});
    assert.equal(verify.status, 0, verify.stderr);
    const out = join(dir, 'resume.json');
    const exportRun = spawnSync(process.execPath, [cli, 'export-resume', fixture(), '--out', out, '--max-bytes', '16384'], {cwd: process.cwd(), encoding: 'utf8'});
    assert.equal(exportRun.status, 0, exportRun.stderr);
    assert.equal(existsSync(out), true);
    const second = spawnSync(process.execPath, [cli, 'export-resume', fixture(), '--out', out], {cwd: process.cwd(), encoding: 'utf8'});
    assert.notEqual(second.status, 0);
    const overflow = spawnSync(process.execPath, [cli, 'export-resume', fixture(), '--max-bytes', '1000'], {cwd: process.cwd(), encoding: 'utf8'});
    assert.notEqual(overflow.status, 0);
    assert.match(overflow.stderr, /CONTEXT_BUDGET_EXCEEDED/);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
