import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync,
} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {canonicalize} from '../src/project-state/jcs.ts';
import {digestOf, validateHandoff, validateStateFile} from '../src/project-state/validator.ts';
import {exportResume, exportTask} from '../src/project-state/exporter.ts';
import {buildCandidate, proposalDigest, reviewContentOf, validateProposal} from '../src/project-state/proposal.ts';
import {
  applyProposal, applyProposalWithCleanup, initProject, inspectHistory, inspectRecovery,
  projectPaths, snapshotPath,
} from '../src/project-state/writer.ts';

const here = dirname(fileURLToPath(import.meta.url));
const child = join(here, 'writer-child.mjs');
const AT = '2026-12-10T13:00:00.000Z';
const AT2 = '2026-12-10T13:10:00.000Z';
const roots: string[] = [];

function projectRoot(name: string): string {
  const root = mkdtempSync(join(tmpdir(), 'dco-r2b-' + name + '-'));
  roots.push(root);
  return root;
}

function init(name = 'p'): {root: string; project: string; state: any} {
  const root = projectRoot(name);
  const project = join(root, 'project');
  const result = initProject(project, {projectId: 'r2b-' + name, title: 'R2B ' + name, disclosure: 'internal', objective: 'Controlled scientific update.', now: AT});
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  return {root, project, state: load(project)};
}

function load(project: string): any {
  const result = validateStateFile(projectPaths(project).statePath);
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  return result.state;
}

function record(id: string, kind = 'hypothesis', extra: any = {}): any {
  return {
    id, kind, statement: 'Synthetic ' + id, epistemicStatus: 'proposed', lifecycle: 'active',
    origin: {kind: 'human', actor: 'synthetic-test', at: AT2},
    review: {status: 'unreviewed', kind: 'none', attestation: 'self_declared'},
    scope: {level: 'project'}, disclosure: 'internal', details: {},
    createdAt: AT2, updatedAt: AT2, ...extra,
  };
}

function proposal(state: any, id: string, operations: any[], extra: any = {}): any {
  return {
    schemaVersion: '1.0.0', proposalId: id, projectId: state.project.id,
    base: {revision: state.revision, digest: state.digest.value},
    origin: {kind: 'human', actor: 'synthetic-test', at: AT2}, createdAt: AT2,
    rationale: 'Synthetic controlled update.', operations, ...extra,
  };
}

function routine(state: any, id = 'UP-ROUTINE-001'): any {
  return proposal(state, id, [{op: 'add_record', record: record('HYP-001')}]);
}

function material(state: any, id = 'UP-MATERIAL-001'): any {
  return proposal(state, id, [
    {op: 'add_record', record: record('HYP-001')},
    {op: 'add_record', record: record('HYP-002')},
    {op: 'add_link', link: {id: 'L-001', from: 'HYP-001', to: 'HYP-002', relation: 'contradicts', createdAt: AT2}},
    {op: 'add_conflict', conflict: {id: 'CF-001', summary: 'Synthetic conflict.', recordIds: ['HYP-001', 'HYP-002'], status: 'open', disclosure: 'internal', createdAt: AT2}},
  ]);
}

function reviewFor(project: string, value: any): any {
  const state = load(project);
  const built = buildCandidate(state, value);
  assert.equal(built.ok, true, JSON.stringify(built.issues));
  return {
    schemaVersion: '1.0.0', reviewId: 'MR-001', projectId: value.projectId,
    proposalId: value.proposalId, proposalDigest: proposalDigest(value),
    base: value.base, reviewer: {kind: 'human', name: 'synthetic-reviewer'},
    reviewedAt: AT2, scope: 'Synthetic material review', decision: 'approved',
    content: reviewContentOf(built.candidate, built.affectedRecordIds ?? []),
  };
}

function runChild(project: string, proposalPath: string, reviewPath?: string, env: Record<string, string> = {}): Promise<{code: number | null; out: string; err: string}> {
  return new Promise(resolve => {
    const args = [child, project, proposalPath];
    if (reviewPath) args.push(reviewPath);
    const proc = spawn(process.execPath, ['--no-warnings', ...args], {cwd: process.cwd(), env: {...process.env, ...env}, stdio: ['ignore', 'pipe', 'pipe']});
    let out = '';
    let err = '';
    proc.stdout.on('data', chunk => { out += String(chunk); });
    proc.stderr.on('data', chunk => { err += String(chunk); });
    proc.on('close', code => resolve({code, out, err}));
  });
}

test.after(() => {
  for (const root of roots) {
    try { rmSync(root, {recursive: true, force: true}); } catch { /* best effort */ }
  }
});

test('A: initialization is create-only and canonical', () => {
  const {project} = init('init');
  assert.equal(existsSync(join(project, 'project-state.json')), true);
  const state = load(project);
  assert.equal(state.revision, 1);
  assert.equal(state.records.length, 1);
  const second = initProject(project, {projectId: 'other', title: 'Other', disclosure: 'internal', objective: 'Other', now: AT});
  assert.equal(second.ok, false);
  assert.equal(second.issues?.[0]?.code, 'PROJECT_EXISTS');
});

test('B: routine proposal creates exactly one revision and one history snapshot', () => {
  const {project} = init('routine');
  const before = load(project);
  const value = routine(before);
  const result = applyProposal(project, value);
  assert.equal(result.outcome, 'committed', JSON.stringify(result.issues));
  const after = load(project);
  assert.equal(after.revision, 2);
  assert.equal(after.previous.revision, 1);
  assert.equal(after.records.length, 2);
  const history = inspectHistory(project);
  assert.equal(history.snapshots.length, 1);
  assert.equal(history.snapshots[0].revision, 1);
});

test('C: invalid and forbidden operations leave the source unchanged', () => {
  const {project} = init('invalid');
  const before = load(project);
  const duplicate = proposal(before, 'UP-BAD-001', [{op: 'add_record', record: record('OBJ-001')}]);
  assert.ok(validateProposal(duplicate, before).some(entry => entry.code === 'ID_REUSE'));
  const rejected = applyProposal(project, duplicate);
  assert.equal(rejected.outcome, 'rejected_before_commit');
  assert.equal(load(project).digest.value, before.digest.value);

  const forbidden = {schemaVersion: '1.0.0', proposalId: 'UP-BAD-002', projectId: before.project.id,
    base: {revision: before.revision, digest: before.digest.value},
    origin: {kind: 'human', at: AT2}, createdAt: AT2, rationale: 'delete', operations: [{op: 'delete_record', recordId: 'OBJ-001'}]};
  assert.equal(applyProposal(project, forbidden).outcome, 'rejected_before_commit');
  assert.equal(load(project).digest.value, before.digest.value);
});

test('D: material proposal without review is rejected', () => {
  const {project} = init('noreview');
  const before = load(project);
  const result = applyProposal(project, material(before));
  assert.equal(result.outcome, 'rejected_before_commit');
  assert.ok(result.issues?.some(entry => entry.code === 'MATERIAL_REVIEW_REQUIRED'));
  assert.equal(load(project).digest.value, before.digest.value);
});

test('E: review cannot be reused after proposal or reviewed content changes', () => {
  const {project} = init('reuse');
  const before = load(project);
  const value = material(before);
  const review = reviewFor(project, value);
  const changedProposal = JSON.parse(JSON.stringify(value));
  changedProposal.rationale = 'Changed after review.';
  const proposalResult = applyProposal(project, changedProposal, {review});
  assert.equal(proposalResult.outcome, 'rejected_before_commit');
  assert.ok(proposalResult.issues?.some(entry => entry.code === 'REVIEW_PROPOSAL_DIGEST_MISMATCH'));

  const changedContent = JSON.parse(JSON.stringify(review));
  changedContent.content[0].contentDigest = 'a'.repeat(64);
  const contentResult = applyProposal(project, value, {review: changedContent});
  assert.equal(contentResult.outcome, 'rejected_before_commit');
  assert.ok(contentResult.issues?.some(entry => entry.code === 'REVIEW_CONTENT_MISMATCH'));
});

test('F: reviewed scientific content cannot be modified under the old review', () => {
  const {project} = init('content');
  const before = load(project);
  const value = material(before);
  const review = reviewFor(project, value);
  const changed = JSON.parse(JSON.stringify(value));
  changed.operations[0].record.statement = 'A materially changed claim.';
  const result = applyProposal(project, changed, {review});
  assert.equal(result.outcome, 'rejected_before_commit');
  assert.ok(result.issues?.some(entry => entry.code === 'REVIEW_PROPOSAL_DIGEST_MISMATCH'));
});

test('G: two cooperating processes using the same base produce one commit and one rejection', async () => {
  const {project} = init('concurrent');
  const before = load(project);
  const value = routine(before);
  const proposalPath = join(project, 'proposal.json');
  writeFileSync(proposalPath, canonicalize(value));
  const [a, b] = await Promise.all([runChild(project, proposalPath), runChild(project, proposalPath)]);
  const outcomes = [a, b].map(entry => {
    try { return JSON.parse(entry.out).outcome; } catch { return 'parse-error'; }
  });
  assert.equal(outcomes.filter(outcome => outcome === 'committed').length, 1);
  assert.equal(load(project).revision, 2);
  assert.ok(outcomes.some(outcome => outcome === 'LOCK_HELD' || outcome === 'STALE_BASE' || outcome === 'rejected_before_commit'));

  const stale = applyProposal(project, value);
  assert.equal(stale.outcome, 'rejected_before_commit');
  assert.ok(stale.issues?.some(entry => entry.code === 'STALE_BASE'));
});

test('H: an existing history snapshot with different content is never overwritten', () => {
  const {project} = init('history');
  const before = load(project);
  const paths = projectPaths(project);
  mkdirSync(paths.historyDir, {recursive: true});
  const fake = structuredClone(before);
  fake.records.push(record('HYP-999'));
  delete fake.digest;
  fake.digest = {algorithm: 'sha256', canonicalization: 'rfc8785', scope: 'state-excluding-digest', value: digestOf(fake)};
  writeFileSync(snapshotPath(paths, before), canonicalize(fake));
  const result = applyProposal(project, routine(before));
  assert.equal(result.outcome, 'rejected_before_commit');
  assert.ok(result.issues?.some(entry => entry.code === 'HISTORY_CONFLICT'));
  assert.equal(load(project).digest.value, before.digest.value);
});

test('I: pre-commit failure preserves authoritative state', () => {
  const {project} = init('precommit');
  const before = load(project);
  const result = applyProposal(project, routine(before), {hooks: {beforeRename: () => { throw new Error('injected pre-commit'); }}});
  assert.equal(result.outcome, 'rejected_before_commit');
  assert.equal(load(project).digest.value, before.digest.value);
  assert.equal(inspectHistory(project).snapshots.length, 1);
  assert.equal(inspectRecovery(project).temporaryFiles.length, 0);
});

test('J: post-commit cleanup failure is a warning, not a pre-commit rejection', () => {
  const {project} = init('cleanup');
  const before = load(project);
  const result = applyProposalWithCleanup(project, routine(before), {hooks: {failLockRelease: true}});
  assert.equal(result.outcome, 'committed_with_cleanup_warning');
  assert.equal(load(project).revision, 2);
  assert.equal(existsSync(projectPaths(project).lockPath), true);
  rmSync(projectPaths(project).lockPath);
});

test('K: uncertain atomic outcome is not retried or rolled back', () => {
  const {project} = init('unknown');
  const before = load(project);
  const result = applyProposalWithCleanup(project, routine(before), {hooks: {rename: () => { throw new Error('injected uncertain outcome'); }}});
  assert.equal(result.outcome, 'outcome_unknown');
  assert.equal(load(project).digest.value, before.digest.value);
  assert.ok(inspectRecovery(project).temporaryFiles.length > 0);
  for (const file of inspectRecovery(project).temporaryFiles) rmSync(join(project, file));
});

test('L: corrupted state and history are detected without repair', () => {
  const {project} = init('corrupt');
  const before = load(project);
  writeFileSync(projectPaths(project).statePath, '{not-json');
  assert.equal(validateStateFile(projectPaths(project).statePath).ok, false);
  const result = applyProposal(project, routine(before));
  assert.equal(result.outcome, 'rejected_before_commit');

  const second = init('history-corrupt');
  const secondBefore = load(second.project);
  const paths = projectPaths(second.project);
  mkdirSync(paths.historyDir, {recursive: true});
  writeFileSync(join(paths.historyDir, 'bad.json'), '{not-json');
  const historyResult = applyProposal(second.project, routine(secondBefore));
  assert.equal(historyResult.outcome, 'rejected_before_commit');
  assert.ok(historyResult.issues?.some(entry => entry.code === 'HISTORY_CORRUPT'));
  assert.equal(load(second.project).digest.value, secondBefore.digest.value);
});

test('M: committed revision remains valid under R2A validation and export', () => {
  const {project} = init('valid');
  assert.equal(applyProposal(project, routine(load(project))).outcome, 'committed');
  const state = load(project);
  const handoff = exportResume(state, {statePath: projectPaths(project).statePath, taskId: 'after-update', maxBytes: 16384});
  assert.equal(handoff.ok, true, JSON.stringify(handoff.issues));
  if (handoff.ok) assert.deepEqual(validateHandoff(handoff.handoff, state), []);
});

test('N: negative results, refutations and superseded records survive updates', () => {
  const fixture = readFileSync('fixtures/project-state/valid/synthetic-project.json', 'utf8');
  const root = projectRoot('fixture');
  const project = join(root, 'project');
  mkdirSync(project, {recursive: true});
  writeFileSync(join(project, 'project-state.json'), fixture);
  const before = load(project);
  const value = proposal(before, 'UP-FIXTURE-001', [{op: 'add_record', record: record('NEXT-999', 'next_action', {epistemicStatus: 'not_applicable'})}], {createdAt: '2026-12-10T13:10:00+09:00', origin: {kind: 'human', actor: 'synthetic-test', at: '2026-12-10T13:10:00+09:00'}});
  const result = applyProposal(project, value);
  assert.equal(result.outcome, 'committed', JSON.stringify(result.issues));
  const after = load(project);
  assert.equal(after.records.find((entry: any) => entry.id === 'OBS-003').details.polarity, 'negative');
  assert.equal(after.records.find((entry: any) => entry.id === 'H-002').epistemicStatus, 'refuted');
  assert.equal(after.records.find((entry: any) => entry.id === 'CALC-002').lifecycle, 'superseded');
  const task = exportTask(after, {statePath: projectPaths(project).statePath, taskId: 'after', maxBytes: 32768, records: ['OBS-003', 'H-002']});
  assert.equal(task.ok, true, JSON.stringify(task.issues));
});

test('O: a handoff bound to an older revision is detected as stale', () => {
  const {project} = init('stale-handoff');
  const before = load(project);
  const exported = exportResume(before, {statePath: projectPaths(project).statePath, taskId: 'stale', maxBytes: 16384});
  assert.equal(exported.ok, true);
  if (!exported.ok) return;
  assert.equal(applyProposal(project, routine(before)).outcome, 'committed');
  const after = load(project);
  assert.ok(validateHandoff(exported.handoff, after).some(entry => entry.code === 'HANDOFF_STATE_MISMATCH'));
});

test('Q: actual child-process termination before commit leaves the old revision', async () => {
  const {project} = init('crash');
  const before = load(project);
  const value = routine(before);
  const proposalPath = join(project, 'proposal.json');
  writeFileSync(proposalPath, canonicalize(value));
  const childResult = await runChild(project, proposalPath, undefined, {R2B_CRASH_BEFORE: '1'});
  assert.equal(childResult.code, 42);
  assert.equal(load(project).digest.value, before.digest.value);
  const recovery = inspectRecovery(project);
  assert.equal(recovery.lockPresent, true);
  assert.ok(recovery.temporaryFiles.length > 0);
  rmSync(projectPaths(project).lockPath);
  for (const file of recovery.temporaryFiles) rmSync(join(project, file));
});

test('P: direct digest repair is not exposed as a command', () => {
  const text = readFileSync('scripts/project-state.ts', 'utf8');
  assert.equal(/repair-digest|digest-repair/.test(text), false);
});
