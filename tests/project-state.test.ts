import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {decodeUtf8Strict, parseJsonStrict} from '../src/project-state/json.ts';
import {canonicalize, sha256Canonical} from '../src/project-state/jcs.ts';
import {digestOf, validateHandoff, validateProjectState} from '../src/project-state/validator.ts';
import {auditSchemaKeywords, loadSchemas, validateSchemaValue} from '../src/project-state/schema.ts';
import {contentVersionOf} from '../src/project-state/content.ts';
import {buildProjection, exportEvidence, exportResume, exportTask} from '../src/project-state/exporter.ts';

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
const stabilizeBudget = (value: any): any => {
  let used = 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    value.budget.usedBytes = used;
    value.budget.estimatedTokens = Math.ceil(used / 4);
    const bytes = Buffer.byteLength(canonicalize(value), 'utf8');
    if (bytes === used) break;
    used = bytes;
  }
  return value;
};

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
  const result = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384, records: ['OBS-001', 'OBS-003', 'CALC-001', 'H-002', 'TASK-001']});
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const handoff: any = result.handoff;
  const records = handoff.taskContext;
  assert.equal(records.find((record: any) => record.id === 'OBS-003').negativeResult, true);
  assert.equal(records.find((record: any) => record.id === 'H-002').refuted, true);
  assert.match(records.find((record: any) => record.id === 'OBS-001').conditions.text, /40% RH/);
  assert.equal(records.find((record: any) => record.id === 'OBS-001').conditions.units, 'ns');
  assert.equal(records.find((record: any) => record.id === 'OBS-001').review.status, 'reviewed');
  assert.equal(records.find((record: any) => record.id === 'OBS-001').scope.level, 'project');
  assert.ok(records.find((record: any) => record.id === 'OBS-001').evidenceRoles.supports.includes('EV-001'));
  assert.equal(records.some((record: any) => record.id === 'CALC-002'), false);
  assert.equal(handoff.conflicts.some((conflict: any) => conflict.id === 'CF-001'), true);
  assert.equal(handoff.resumeCore.observationIds.includes('OBS-003'), true);
  assert.equal(handoff.resumeCore.calculationIds.includes('CALC-002'), false);
  assert.equal(handoff.resumeCore.blockerIds.includes('TASK-001'), true);
  assert.equal(records.find((record: any) => record.id === 'TASK-001').details.workStatus, 'blocked');
  assert.equal(records.find((record: any) => record.id === 'METH-001').details.parameters.find((entry: any) => entry.name === 'equilibrationMinutes').value, 60);
  assert.equal(Buffer.byteLength(canonicalize(handoff), 'utf8'), handoff.budget.usedBytes);
});

test('budget overflow fails explicitly instead of truncating science', () => {
  const result = exportResume(load(), {statePath: fixture(), taskId: 'resume-test', maxBytes: 1000});
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.issues[0].code, 'CONTEXT_BUDGET_EXCEEDED');
});

test('disclosure blocks required records and hides optional restricted evidence IDs', () => {
  const blocked = fresh(value => { value.records.find((record: any) => record.id === 'OBS-001').disclosure = 'restricted'; });
  const refused = exportResume(blocked, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384, records: ['OBS-001']});
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.issues[0].code, 'MUST_READ_DISCLOSURE_BLOCKED');

  const hidden = fresh(value => { value.evidence.find((item: any) => item.id === 'EV-005').disclosure = 'restricted'; });
  const result = exportResume(hidden, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384});
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(JSON.stringify(result.handoff).includes('EV-005'), false);
  assert.equal(result.handoff.omitted.some((entry: any) => entry.category === 'disclosure'), true);
  assert.equal(result.handoff.completeness, 'bounded');

  const evidenceHidden = fresh(value => { value.evidence.find((item: any) => item.id === 'EV-006').disclosure = 'restricted'; });
  const evidenceResult = exportEvidence(evidenceHidden, {statePath: fixture(), taskId: 'evidence', maxBytes: 16384, evidence: ['EV-006']});
  assert.equal(evidenceResult.ok, false);
  if (!evidenceResult.ok) assert.equal(evidenceResult.issues[0].code, 'SELECTED_DISCLOSURE_BLOCKED');
});

test('task and evidence export reject unknown selections and bind the source state', () => {
  const state = load();
  const task = exportTask(state, {statePath: fixture(), taskId: 'task', maxBytes: 32768, records: ['OBS-003', 'OBS-004']});
  assert.equal(task.ok, true);
  if (task.ok) {
    assert.equal(task.handoff.stateRef.revision, state.revision);
    assert.equal(task.handoff.stateRef.sha256, state.digest.value);
    assert.ok(task.handoff.taskContext.length >= 2);
    assert.ok(task.handoff.taskContext.some((entry: any) => entry.id === 'OBS-003'));
    assert.ok(task.handoff.taskContext.some((entry: any) => entry.id === 'OBS-004'));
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
  delta.exportMode = 'delta';
  delta.kind = 'state_delta';
  delete delta.resumeCore;
  delta.base = {revision: 2, sha256: 'a'.repeat(64)};
  delta.target = {revision: 3, sha256: state.digest.value};
  delta.delta = {base: delta.base, target: delta.target, addedRecordIds: [], addedEvidenceIds: [], addedLinkIds: [], updatedRecordIds: [], supersededRecordIds: [], conflictIds: []};
  stabilizeBudget(delta);
  assert.deepEqual(codes(validateHandoff(delta, state)), new Set(['HANDOFF_DELTA_MANIFEST_UNVERIFIED']));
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

test('project-state skill documents controlled updates and does not install itself', () => {
  const text = readFileSync(resolve('skills/dco-project-state/SKILL.md'), 'utf8');
  assert.match(text, /name: dco-project-state/);
  assert.match(text, /controlled versioned update|controlled update/i);
  assert.match(text, /Direct editing of `project-state\.json` is not an accepted import path/);
  assert.match(text, /grants no tool, file, provider, resource, or disclosure authority/);
  assert.doesNotMatch(text, /install it into the live profile/i);
});

test('exporter does not mutate the source state', () => {
  const before = readFileSync(fixture());
  exportResume(load(), {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384});
  exportTask(load(), {statePath: fixture(), taskId: 'task', maxBytes: 32768, records: ['OBS-003']});
  assert.deepEqual(readFileSync(fixture()), before);
});

test('restricted objective cannot leak through export-task', () => {
  const state = fresh(value => { value.records.find((record: any) => record.id === 'OBJ-001').disclosure = 'restricted'; });
  const result = exportTask(state, {statePath: fixture(), taskId: 'task', maxBytes: 32768, records: ['OBS-003']});
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.issues[0].code, 'MUST_READ_DISCLOSURE_BLOCKED');
    assert.equal(JSON.stringify(result.issues).includes('humidity-dependent carrier lifetime'), false);
  }
});

test('restricted task conflict blocks, while restricted optional evidence is a generic bounded omission', () => {
  const conflictHidden = fresh(value => { value.conflicts[0].disclosure = 'restricted'; });
  const blocked = exportTask(conflictHidden, {statePath: fixture(), taskId: 'task', maxBytes: 32768, records: ['OBS-003', 'OBS-004']});
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.issues[0].code, 'MUST_READ_DISCLOSURE_BLOCKED');

  const evidenceHidden = fresh(value => { value.evidence.find((item: any) => item.id === 'EV-001').disclosure = 'restricted'; });
  const result = exportTask(evidenceHidden, {statePath: fixture(), taskId: 'task', maxBytes: 32768, records: ['OBS-001']});
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const text = JSON.stringify(result.handoff);
  assert.equal(text.includes('EV-001'), false);
  assert.equal(text.includes('control-40rh.csv'), false);
  assert.equal(result.handoff.completeness, 'bounded');
  assert.equal(result.handoff.omitted.some((entry: any) => entry.category === 'disclosure'), true);
});

test('task export preserves method parameters, units, scope, review and task progress', () => {
  const result = exportTask(load(), {statePath: fixture(), taskId: 'task', maxBytes: 32768, records: ['OBS-001', 'TASK-001', 'NEXT-001', 'CALC-001']});
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const observation = result.handoff.taskContext.find((entry: any) => entry.id === 'OBS-001');
  const method = result.handoff.taskContext.find((entry: any) => entry.id === 'METH-001');
  const task = result.handoff.taskContext.find((entry: any) => entry.id === 'TASK-001');
  const calculation = result.handoff.taskContext.find((entry: any) => entry.id === 'CALC-001');
  const nextAction = result.handoff.taskContext.find((entry: any) => entry.id === 'NEXT-001');
  assert.equal(observation.conditions.units, 'ns');
  assert.equal(observation.scope.level, 'project');
  assert.equal(observation.review.status, 'reviewed');
  assert.equal(method.details.parameters.find((entry: any) => entry.name === 'excitationNm').value, 470);
  assert.equal(task.details.workStatus, 'blocked');
  assert.match(task.details.blocker, /access/);
  assert.match(calculation.details.reproduce, /lifetime_delta/);
  assert.equal(calculation.details.tolerance, '0.1 percentage point');
  assert.deepEqual(observation.relations.find((relation: any) => relation.relation === 'uses_method'), {from: 'OBS-001', to: 'METH-001', relation: 'uses_method'});
  assert.ok(observation.evidenceRoles.references.includes('EV-007'));
  assert.match(observation.review.forContentVersion, /^[a-f0-9]{64}$/);
  assert.deepEqual(nextAction.relations.find((relation: any) => relation.relation === 'depends_on'), {from: 'NEXT-001', to: 'TASK-001', relation: 'depends_on'});
});

test('modified statement, epistemic label, evidence, conflict, disclosure and budget are rejected by validateHandoff', () => {
  const state = load();
  const result = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384, records: ['OBS-001', 'OBS-003']});
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const base = clone(result.handoff);

  const statement = clone(base);
  statement.taskContext.find((entry: any) => entry.id === 'OBS-001').statement = 'A changed statement';
  assert.ok(validateHandoff(statement, state).length > 0);

  const epistemic = clone(base);
  epistemic.taskContext.find((entry: any) => entry.id === 'OBS-001').epistemicStatus = 'proposed';
  assert.ok(validateHandoff(epistemic, state).length > 0);

  const evidence = clone(base);
  evidence.evidenceRefs[0].locator.path = 'data/forged.csv';
  assert.ok(validateHandoff(evidence, state).length > 0);

  const conflict = clone(base);
  conflict.conflicts[0].summary = 'A forged conflict summary';
  assert.ok(validateHandoff(conflict, state).length > 0);

  const disclosure = clone(base);
  disclosure.maxDisclosure = 'restricted';
  assert.ok(validateHandoff(disclosure, state).length > 0);

  const budget = clone(base);
  budget.budget.usedBytes += 1;
  assert.ok(validateHandoff(budget, state).length > 0);

  const core = clone(base);
  core.resumeCore.observationIds = [];
  assert.ok(validateHandoff(core, state).length > 0);

  const incomplete = clone(base);
  incomplete.completeness = 'bounded';
  assert.ok(validateHandoff(incomplete, state).length > 0);

  const project = clone(base);
  project.projectId = 'another-project';
  assert.ok(validateHandoff(project, state).length > 0);

  const context = clone(base);
  context.contextRequirements.mustRead = ['full-authoritative-state.json'];
  assert.ok(validateHandoff(context, state).length > 0);

  const omission = clone(base);
  omission.omitted.push({category: 'budget', reason: 'forged omission'});
  assert.ok(validateHandoff(omission, state).length > 0);

  const permissions = clone(base);
  permissions.permissions.description = 'This grants access.';
  assert.ok(validateHandoff(permissions, state).length > 0);

  const review = clone(base);
  review.review = {status: 'reviewed', kind: 'human', attestation: 'evidence_backed', evidenceId: 'EV-001'};
  assert.ok(validateHandoff(review, state).length > 0);

  const extra = clone(base);
  extra.freeText = 'unexpected';
  assert.ok(validateHandoff(extra, state).length > 0);
  assert.ok(codes(validateHandoff(base)).has('HANDOFF_STRUCTURE_ONLY'));
});

test('scientific content version ignores updatedAt but binds statement and evidence basis', () => {
  const state = load();
  const original = contentVersionOf(state, state.records.find((record: any) => record.id === 'OBS-001'));
  const clockOnly = structuredClone(state);
  clockOnly.records.find((record: any) => record.id === 'OBS-001').updatedAt = '2027-01-01T00:00:00Z';
  assert.equal(contentVersionOf(clockOnly, clockOnly.records.find((record: any) => record.id === 'OBS-001')), original);
  const changed = structuredClone(state);
  changed.records.find((record: any) => record.id === 'OBS-001').statement = 'A modified observation.';
  assert.notEqual(contentVersionOf(changed, changed.records.find((record: any) => record.id === 'OBS-001')), original);
  const roleChanged = structuredClone(state);
  roleChanged.links.find((link: any) => link.id === 'L-001').relation = 'contradicts';
  assert.notEqual(contentVersionOf(roleChanged, roleChanged.records.find((record: any) => record.id === 'OBS-001')), original);
  const staleBinding = fresh(value => { value.records.find((record: any) => record.id === 'OBS-001').review.forContentVersion = 'a'.repeat(64); });
  assert.ok(codes(validateProjectState(staleBinding)).has('REVIEW_CONTENT_STALE'));
});

test('conflict coverage, objective invariant and retraction rules are enforced', () => {
  const partialConflict = fresh(value => { value.conflicts[0].recordIds = ['OBS-003']; });
  assert.ok(codes(validateProjectState(partialConflict)).has('UNDECLARED_CONFLICT'));

  const noObjective = fresh(value => { value.records.find((record: any) => record.id === 'OBJ-001').details.status = 'achieved'; });
  assert.ok(codes(validateProjectState(noObjective)).has('OBJECTIVE_INVARIANT'));

  const retracted = fresh(value => { value.records.find((record: any) => record.id === 'OBS-001').lifecycle = 'retracted'; });
  assert.ok(codes(validateProjectState(retracted)).has('RETRACTION_WITHOUT_REVIEW'));
});

test('contradiction-only evidence cannot satisfy a verified observation', () => {
  const state = fresh(value => {
    value.links = value.links.filter((link: any) => link.id !== 'L-001');
    value.links.push({id: 'L-042', from: 'EV-004', to: 'OBS-001', relation: 'contradicts', createdAt: '2026-12-05T12:00:00+09:00'});
    value.conflicts.push({id: 'CF-002', summary: 'OBS-001 is contradicted by lab B evidence.', recordIds: ['OBS-001', 'OBS-004'], evidenceIds: ['EV-004'], status: 'open', disclosure: 'internal', createdAt: '2026-12-05T12:00:00+09:00'});
  });
  const codesFound = codes(validateProjectState(state));
  assert.ok(codesFound.has('MISSING_EVIDENCE') || codesFound.has('UNGROUNDED_CLAIM'));
});

test('self-declared and unrelated review evidence are not independent verification', () => {
  const selfDeclared = fresh(value => {
    const p = value.records.find((record: any) => record.id === 'P-001');
    p.epistemicStatus = 'verified';
    p.review.attestation = 'self_declared';
  });
  assert.ok(codes(validateProjectState(selfDeclared)).has('UNSUPPORTED_VERIFICATION'));

  const unrelated = fresh(value => {
    const p = value.records.find((record: any) => record.id === 'P-001');
    p.epistemicStatus = 'verified';
    p.review.attestation = 'evidence_backed';
    p.review.evidenceId = 'EV-003';
  });
  assert.ok(codes(validateProjectState(unrelated)).has('REVIEW_EVIDENCE_UNRELATED'));

  const backed = fresh(value => { value.records.find((record: any) => record.id === 'P-001').epistemicStatus = 'verified'; });
  assert.deepEqual(validateProjectState(backed), []);
});

test('structural schema failure stops semantic traversal and unsupported schema keywords are rejected', () => {
  const state = fresh(value => {
    value.records[0].unknownField = true;
    value.links[0].to = 'EV-999';
  });
  const found = codes(validateProjectState(state));
  assert.ok(found.has('SCHEMA_UNKNOWN_FIELD'));
  assert.equal(found.has('DANGLING_REFERENCE'), false);
  const schemaIssues = validateSchemaValue('x', {type: 'string', unsupportedKeyword: true}, {type: 'string', unsupportedKeyword: true}, {project: {}, evidence: {}, handoff: {}} as any);
  assert.ok(schemaIssues.some(issue => issue.code === 'SCHEMA_UNSUPPORTED_KEYWORD'));
});

test('non-safe exact integers lexical forms and invalid calendar dates are rejected', () => {
  const large = load();
  large.revision = 1e20;
  assert.ok(codes(validateProjectState(large)).has('SCHEMA_MAXIMUM') || codes(validateProjectState(large)).has('SCHEMA_TYPE'));
  const badDate = fresh(value => { value.records[0].updatedAt = '2026-02-30T00:00:00Z'; });
  assert.ok(codes(validateProjectState(badDate)).has('SCHEMA_FORMAT'));
  const badMonth = fresh(value => { value.records[0].createdAt = '2026-13-01T00:00:00Z'; });
  assert.ok(codes(validateProjectState(badMonth)).has('SCHEMA_FORMAT'));
});

test('final canonical output respects the exact byte boundary', () => {
  const state = load();
  const full = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384});
  assert.equal(full.ok, true);
  if (!full.ok) return;
  const exact = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: full.bytes});
  assert.equal(exact.ok, true);
  if (exact.ok) assert.equal(Buffer.byteLength(canonicalize(exact.handoff), 'utf8'), exact.handoff.budget.usedBytes);
  const short = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: full.bytes - 1});
  assert.equal(short.ok, false);
  if (!short.ok) assert.equal(short.issues[0].code, 'CONTEXT_BUDGET_EXCEEDED');
});

test('mandatoryHidden projection cannot be accepted as a handoff', () => {
  const restricted = fresh(value => { value.records.find((record: any) => record.id === 'OBS-001').disclosure = 'restricted'; });
  const projection = buildProjection(restricted, 'resume', 'internal', ['OBS-001']);
  assert.ok(projection.mandatoryHidden.includes('OBS-001'));
  const normal = load();
  const handoff = exportResume(normal, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384, records: ['OBS-001']});
  assert.equal(handoff.ok, true);
  if (!handoff.ok) return;
  const forged = clone(handoff.handoff);
  forged.stateRef = {path: 'project-state.json', revision: restricted.revision, sha256: restricted.digest.value};
  assert.ok(codes(validateHandoff(forged, restricted)).has('HANDOFF_EXPECTED_EXPORT_FAILED'));
});

test('handoff identity is independent of local source path and selection is explicit', () => {
  const state = load();
  const a = exportResume(state, {statePath: 'a/project-state.json', taskId: 'resume-test', maxBytes: 16384, records: ['OBS-001']});
  const b = exportResume(state, {statePath: 'b/elsewhere.json', taskId: 'resume-test', maxBytes: 16384, records: ['OBS-001']});
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  if (!a.ok || !b.ok) return;
  assert.equal(canonicalize(a.handoff), canonicalize(b.handoff));
  assert.equal(a.handoff.selection.explicit, true);
  assert.ok(a.handoff.selection.recordIds.includes('OBS-001'));
});

test('hidden review evidence is explicitly bounded in task export', () => {
  const state = fresh(value => { value.evidence.find((item: any) => item.id === 'EV-005').disclosure = 'restricted'; });
  const result = exportTask(state, {statePath: fixture(), taskId: 'task', maxBytes: 32768, records: ['P-001']});
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(JSON.stringify(result.handoff).includes('EV-005'), false);
  assert.equal(result.handoff.completeness, 'bounded');
  assert.equal(result.handoff.omitted.some((entry: any) => entry.category === 'disclosure'), true);
});

test('derived_from self-links and anchored cycles are rejected', () => {
  const selfLink = fresh(value => {
    value.links.push({id: 'L-050', from: 'CALC-001', to: 'CALC-001', relation: 'derived_from', createdAt: '2026-12-05T12:00:00+09:00'});
  });
  assert.ok(codes(validateProjectState(selfLink)).has('DERIVATION_CYCLE'));

  const cycle = fresh(value => {
    value.links.push({id: 'L-051', from: 'P-001', to: 'P-002', relation: 'derived_from', createdAt: '2026-12-05T12:00:00+09:00'});
    value.links.push({id: 'L-052', from: 'P-002', to: 'P-001', relation: 'derived_from', createdAt: '2026-12-05T12:00:00+09:00'});
  });
  assert.ok(codes(validateProjectState(cycle)).has('DERIVATION_CYCLE'));
});

test('public digest rejects non-finite and cyclic inputs instead of normalizing', () => {
  const state = load();
  assert.throws(() => digestOf({...state, bad: Number.NaN}), /not finite/);
  const cyclic: any = {value: 1};
  cyclic.self = cyclic;
  assert.throws(() => canonicalize(cyclic), /cyclic/);
  const sparse: any[] = [];
  sparse.length = 1;
  assert.throws(() => canonicalize(sparse), /sparse/);
});

test('unsupported schema keywords are audited in unused definitions', () => {
  const issues = auditSchemaKeywords({$defs: {unused: {type: 'string', unsupportedKeyword: true}}});
  assert.ok(issues.some(issue => issue.code === 'SCHEMA_UNSUPPORTED_KEYWORD'));
  const schemas = loadSchemas();
  assert.deepEqual(auditSchemaKeywords(schemas.project), []);
  schemas.project.$defs.record.properties.statement.unsupportedKeyword = true;
  assert.ok(auditSchemaKeywords(schemas.project).some(issue => issue.code === 'SCHEMA_UNSUPPORTED_KEYWORD'));
  const unused = loadSchemas();
  unused.project.$defs.unused = {type: 'string', unsupportedKeyword: true};
  assert.ok(codes(validateProjectState(load(), unused)).has('SCHEMA_UNSUPPORTED_KEYWORD'));
});

test('larger project resume omits unreferenced active records unless explicitly selected', () => {
  const state = clone(load());
  for (let index = 1; index <= 5; index++) {
    state.records.push({
      id: 'BIG-' + String(index).padStart(3, '0'),
      kind: 'observation',
      statement: 'Synthetic unreferenced observation ' + index,
      epistemicStatus: 'proposed',
      lifecycle: 'active',
      origin: {kind: 'model', actor: 'coordinator', at: '2026-12-05T12:00:00+09:00'},
      review: {status: 'unreviewed', kind: 'none', attestation: 'self_declared'},
      scope: {level: 'project'},
      disclosure: 'internal',
      details: {polarity: 'positive'},
      createdAt: '2026-12-05T12:00:00+09:00',
      updatedAt: '2026-12-05T12:00:00+09:00',
    });
  }
  state.digest.value = digestOf(state);
  const minimal = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384});
  assert.equal(minimal.ok, true);
  if (minimal.ok) assert.equal(minimal.handoff.taskContext.some((entry: any) => entry.id.startsWith('BIG-')), false);
  const selected = exportResume(state, {statePath: fixture(), taskId: 'resume-test', maxBytes: 16384, records: ['BIG-001']});
  assert.equal(selected.ok, true);
  if (selected.ok) assert.ok(selected.handoff.taskContext.some((entry: any) => entry.id === 'BIG-001'));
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
    assert.ok(statSync(out).size <= 16384);
    const second = spawnSync(process.execPath, [cli, 'export-resume', fixture(), '--out', out], {cwd: process.cwd(), encoding: 'utf8'});
    assert.notEqual(second.status, 0);
    const overflow = spawnSync(process.execPath, [cli, 'export-resume', fixture(), '--max-bytes', '1000'], {cwd: process.cwd(), encoding: 'utf8'});
    assert.notEqual(overflow.status, 0);
    assert.match(overflow.stderr, /CONTEXT_BUDGET_EXCEEDED/);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
