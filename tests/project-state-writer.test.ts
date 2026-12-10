import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, renameSync,
} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {canonicalize} from '../src/project-state/jcs.ts';
import {contentVersionOf} from '../src/project-state/content.ts';
import {digestOf, validateHandoff, validateStateFile} from '../src/project-state/validator.ts';
import {exportResume, exportTask} from '../src/project-state/exporter.ts';
import {buildCandidate, classifyProposal, proposalDigest, reviewContentOf, validateProposal} from '../src/project-state/proposal.ts';
import {
  applyProposal, applyProposalWithCleanup, initProject, inspectHistory, inspectRecovery,
  projectPaths, reconcileRecovery, snapshotPath, validateHistory, declareBaseline,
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

test('B2: missing, foreign and conflicting history blocks updates', () => {
  const {project} = init('history-missing');
  assert.equal(applyProposal(project, routine(load(project))).outcome, 'committed');
  const state = load(project);
  const next = proposal(state, 'UP-NEXT-001', [{op: 'add_record', record: record('HYP-002')}]);
  for (const file of readdirSync(join(project, 'history'))) {
    if (file.startsWith('revision-')) rmSync(join(project, 'history', file));
  }
  const missing = applyProposal(project, next);
  assert.equal(missing.outcome, 'rejected_before_commit');
  assert.ok(missing.issues?.some(entry => entry.code === 'HISTORY_MISSING'));

  const foreign = init('foreign');
  assert.equal(applyProposal(foreign.project, routine(load(foreign.project))).outcome, 'committed');
  const foreignFile = readdirSync(join(foreign.project, 'history')).find(file => file.startsWith('revision-'))!;
  mkdirSync(join(project, 'history'), {recursive: true});
  writeFileSync(join(project, 'history', foreignFile), readFileSync(join(foreign.project, 'history', foreignFile)));
  const foreignResult = applyProposal(project, next);
  assert.equal(foreignResult.outcome, 'rejected_before_commit');
  assert.ok(foreignResult.issues?.some(entry => entry.code === 'HISTORY_PROJECT_MISMATCH' || entry.code === 'HISTORY_CURRENT_CONFLICT'));

  const conflicting = structuredClone(state);
  const paths = projectPaths(project);
  const history = validateHistory(paths, conflicting);
  assert.equal(history.ok, false);
});


test('B2: missing or modified committed provenance blocks updates', () => {
  const {project} = init('provenance-check');
  assert.equal(applyProposal(project, routine(load(project))).outcome, 'committed');
  const state = load(project);
  const provenanceDir = join(project, 'history', 'provenance');
  const files = readdirSync(provenanceDir);
  const current = files.find(file => file.includes(state.digest.value))!;
  const path = join(provenanceDir, current);
  rmSync(path);
  const next = proposal(state, 'UP-PROV-001', [{op: 'add_record', record: record('HYP-002')}]);
  const missing = applyProposal(project, next);
  assert.equal(missing.outcome, 'rejected_before_commit');
  assert.ok(missing.issues?.some(entry => entry.code === 'PROVENANCE_MISSING'));

  const second = init('provenance-mod');
  assert.equal(applyProposal(second.project, routine(load(second.project))).outcome, 'committed');
  const secondState = load(second.project);
  const secondDir = join(second.project, 'history', 'provenance');
  const secondFile = readdirSync(secondDir).find(file => file.includes(secondState.digest.value))!;
  const provenance = JSON.parse(readFileSync(join(secondDir, secondFile), 'utf8'));
  provenance.result.revision = 99;
  writeFileSync(join(secondDir, secondFile), canonicalize(provenance));
  const modified = applyProposal(second.project, proposal(secondState, 'UP-PROV-002', [{op: 'add_record', record: record('HYP-002')}]));
  assert.equal(modified.outcome, 'rejected_before_commit');
  assert.ok(modified.issues?.some(entry => entry.code === 'PROVENANCE_BINDING_MISMATCH'));
});

test('B2: baseline declaration cannot normalize existing committed history', () => {
  const {project} = init('baseline-after');
  assert.equal(applyProposal(project, routine(load(project))).outcome, 'committed');
  const result = declareBaseline(project);
  assert.equal(result.ok, false);
  assert.ok(result.issues?.some(entry => entry.code === 'BASELINE_HISTORY_PRESENT'));
});


test('B2: historical provenance is validated even when current provenance is intact', () => {
  const {project} = init('historical-prov');
  let state = load(project);
  const materialValue = material(state);
  const review = reviewFor(project, materialValue);
  assert.equal(applyProposal(project, materialValue, {review}).outcome, 'committed');
  state = load(project);
  assert.equal(applyProposal(project, proposal(state, 'UP-HIST-ROUTINE', [{op: 'add_record', record: record('HYP-003')}])).outcome, 'committed');
  state = load(project);
  const directory = join(project, 'history', 'provenance');
  const revision2 = readdirSync(directory).find(file => file.includes('revision-000002'))!;
  rmSync(join(directory, revision2));
  const missing = applyProposal(project, proposal(state, 'UP-HIST-NEXT', [{op: 'add_record', record: record('HYP-004')}]));
  assert.equal(missing.outcome, 'rejected_before_commit');
  assert.ok(missing.issues?.some(entry => entry.code === 'PROVENANCE_MISSING'));

  const second = init('historical-review');
  let secondState = load(second.project);
  const secondMaterial = material(secondState);
  const secondReview = reviewFor(second.project, secondMaterial);
  assert.equal(applyProposal(second.project, secondMaterial, {review: secondReview}).outcome, 'committed');
  secondState = load(second.project);
  assert.equal(applyProposal(second.project, proposal(secondState, 'UP-HIST-R2', [{op: 'add_record', record: record('HYP-003')}])).outcome, 'committed');
  secondState = load(second.project);
  const secondDir = join(second.project, 'history', 'provenance');
  const secondRevision2 = readdirSync(secondDir).find(file => file.includes('revision-000002'))!;
  const provenance = JSON.parse(readFileSync(join(secondDir, secondRevision2), 'utf8'));
  delete provenance.review;
  writeFileSync(join(secondDir, secondRevision2), canonicalize(provenance));
  const reviewMissing = applyProposal(second.project, proposal(secondState, 'UP-HIST-R3', [{op: 'add_record', record: record('HYP-004')}]));
  assert.equal(reviewMissing.outcome, 'rejected_before_commit');
  assert.ok(reviewMissing.issues?.some(entry => entry.code === 'PROVENANCE_REVIEW_REQUIRED' || entry.code === 'PROVENANCE_BINDING_MISMATCH'));
});


test('B2: history validation runs while the cooperating lock is held', () => {
  const {project} = init('lock-history');
  let lockSeen = false;
  const result = applyProposal(project, routine(load(project)), {hooks: {beforeHistory: () => { lockSeen = existsSync(projectPaths(project).lockPath); }}});
  assert.equal(result.outcome, 'committed');
  assert.equal(lockSeen, true);
});

test('B3: a failed rename before replacement is a clean rejection', () => {
  const {project} = init('rename-fail');
  const before = load(project);
  const result = applyProposal(project, routine(before), {hooks: {rename: () => { throw new Error('rename failed'); }}});
  assert.equal(result.outcome, 'rejected_before_commit');
  assert.ok(result.issues?.some(entry => entry.code === 'ATOMIC_REPLACE_FAILED'));
  assert.equal(load(project).digest.value, before.digest.value);
});

test('B3: afterRename failure reports a cleanup warning after a real commit', () => {
  const {project} = init('after-rename');
  const before = load(project);
  const result = applyProposal(project, routine(before), {hooks: {afterRename: () => { throw new Error('report failed'); }}});
  assert.equal(result.outcome, 'committed_with_cleanup_warning');
  assert.equal(load(project).revision, 2);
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

test('B1: promotion and significant archival cannot be classified routine', () => {
  const {project} = init('classify');
  assert.equal(applyProposal(project, routine(load(project))).outcome, 'committed');
  const state = load(project);
  const promotion = proposal(state, 'UP-PROMOTE-001', [{op: 'transition_record', recordId: 'HYP-001', toEpistemicStatus: 'supported', rationale: 'Promote.'}]);
  assert.equal(classifyProposal(promotion, state).classification, 'material');

  const fixture = JSON.parse(readFileSync('fixtures/project-state/valid/synthetic-project.json', 'utf8'));
  const archive = proposal(fixture, 'UP-ARCHIVE-001', [{op: 'transition_record', recordId: 'OBS-003', toLifecycle: 'archived', rationale: 'Archive negative finding.'}]);
  assert.equal(classifyProposal(archive, fixture).classification, 'material');
  const challenge = proposal(fixture, 'UP-CHALLENGE-001', [{op: 'transition_record', recordId: 'OBS-001', toEpistemicStatus: 'contested', rationale: 'Challenge verified observation.'}]);
  assert.equal(classifyProposal(challenge, fixture).classification, 'material');
  const illegal = proposal(state, 'UP-ILLEGAL-001', [{op: 'transition_record', recordId: 'HYP-001', toLifecycle: 'archived', rationale: 'Illegal after archive.'}]);
  illegal.operations[0].toLifecycle = 'active';
  assert.equal(classifyProposal(illegal, state).classification, 'forbidden');
});


test('B4A: task completion and question closure use the authoritative enums', () => {
  const {project} = init('workflow');
  let state = load(project);
  assert.equal(applyProposal(project, proposal(state, 'UP-TASK-ADD', [{op: 'add_record', record: record('TASK-001', 'task', {epistemicStatus: 'not_applicable', details: {workStatus: 'pending'}})}])).outcome, 'committed');
  state = load(project);
  assert.equal(applyProposal(project, proposal(state, 'UP-TASK-START', [{op: 'transition_record', recordId: 'TASK-001', toWorkStatus: 'in_progress', rationale: 'Start.'}])).outcome, 'committed');
  state = load(project);
  assert.equal(applyProposal(project, proposal(state, 'UP-TASK-DONE', [{op: 'transition_record', recordId: 'TASK-001', toWorkStatus: 'done', rationale: 'Done.'}])).outcome, 'committed');
  state = load(project);
  assert.equal(state.records.find((entry: any) => entry.id === 'TASK-001').details.workStatus, 'done');

  assert.equal(applyProposal(project, proposal(state, 'UP-Q-ADD', [{op: 'add_record', record: record('Q-001', 'question', {epistemicStatus: 'proposed', details: {status: 'open'}})}])).outcome, 'committed');
  state = load(project);
  assert.equal(applyProposal(project, proposal(state, 'UP-Q-ANSWER', [{op: 'transition_record', recordId: 'Q-001', toQuestionStatus: 'answered', rationale: 'Answer.'}])).outcome, 'committed');
  assert.equal(load(project).records.find((entry: any) => entry.id === 'Q-001').details.status, 'answered');
});

test('D: material proposal without review is rejected', () => {
  const {project} = init('noreview');
  const before = load(project);
  const result = applyProposal(project, material(before));
  assert.equal(result.outcome, 'rejected_before_commit');
  assert.ok(result.issues?.some(entry => entry.code === 'MATERIAL_REVIEW_REQUIRED'));
  assert.equal(load(project).digest.value, before.digest.value);
});

test('B4B: adding evidence and rebinding a reviewed record is an explicit material refresh', () => {
  const fixture = readFileSync('fixtures/project-state/valid/synthetic-project.json', 'utf8');
  const root = projectRoot('refresh');
  const project = join(root, 'project');
  mkdirSync(join(project, 'history'), {recursive: true});
  writeFileSync(join(project, 'project-state.json'), fixture);
  writeFileSync(join(project, 'history', 'baseline.json'), fixture);
  const before = load(project);
  const value = proposal(before, 'UP-REFRESH-001', [
    {op: 'add_link', link: {id: 'L-100', from: 'EV-006', to: 'OBS-001', relation: 'supports', createdAt: AT2}},
    {op: 'rebind_review', recordId: 'OBS-001', rationale: 'Refresh review after adding legitimate evidence.', reviewId: 'MR-001', reviewedAt: AT2},
    {op: 'rebind_review', recordId: 'CALC-001', rationale: 'Refresh dependent review binding.', reviewId: 'MR-001', reviewedAt: AT2},
    {op: 'rebind_review', recordId: 'CALC-002', rationale: 'Refresh dependent review binding.', reviewId: 'MR-001', reviewedAt: AT2},
    {op: 'rebind_review', recordId: 'P-001', rationale: 'Refresh dependent review binding.', reviewId: 'MR-001', reviewedAt: AT2},
  ], {createdAt: AT2, origin: {kind: 'human', actor: 'test', at: AT2}});
  const built = buildCandidate(before, value);
  assert.equal(built.ok, true, JSON.stringify(built.issues));
  assert.equal(built.classification, 'material');
  const review = reviewFor(project, value);
  const result = applyProposal(project, value, {review});
  assert.equal(result.outcome, 'committed', JSON.stringify(result.issues));
  const after = load(project);
  const record = after.records.find((entry: any) => entry.id === 'OBS-001');
  assert.equal(record.review.forContentVersion, contentVersionOf(after, record));
});

test('B4D: a proposal cannot weaken the project disclosure classification', () => {
  const {project} = init('disclosure');
  const before = load(project);
  const value = proposal(before, 'UP-DISC-001', [{op: 'add_record', record: record('OBS-001', 'observation', {epistemicStatus: 'proposed', details: {polarity: 'positive'}, disclosure: 'restricted'})}]);
  assert.ok(validateProposal(value, before).some(entry => entry.code === 'DISCLOSURE_ESCALATION'));
  const result = applyProposal(project, value);
  assert.equal(result.outcome, 'rejected_before_commit');
  assert.equal(load(project).digest.value, before.digest.value);

  const fixture = JSON.parse(readFileSync('fixtures/project-state/valid/synthetic-project.json', 'utf8'));
  const fixtureBefore = JSON.parse(JSON.stringify(fixture));
  const evidence = structuredClone(fixture.evidence[0]);
  evidence.id = 'EV-999';
  evidence.disclosure = 'restricted';
  const evidenceProposal = proposal(fixtureBefore, 'UP-DISC-002', [{op: 'add_evidence', evidence}]);
  assert.ok(validateProposal(evidenceProposal, fixtureBefore).some(entry => entry.code === 'DISCLOSURE_ESCALATION'));
});

test('B1: archiving a significant fixture record requires material review', () => {
  const fixture = readFileSync('fixtures/project-state/valid/synthetic-project.json', 'utf8');
  const root = projectRoot('archive-review');
  const project = join(root, 'project');
  mkdirSync(join(project, 'history'), {recursive: true});
  writeFileSync(join(project, 'project-state.json'), fixture);
  writeFileSync(join(project, 'history', 'baseline.json'), fixture);
  const before = load(project);
  const value = proposal(before, 'UP-ARCHIVE-002', [{op: 'transition_record', recordId: 'OBS-003', toLifecycle: 'archived', rationale: 'Archive.'}], {createdAt: '2026-12-10T13:20:00.000Z'});
  const result = applyProposal(project, value);
  assert.equal(result.outcome, 'rejected_before_commit');
  assert.ok(result.issues?.some(entry => entry.code === 'MATERIAL_REVIEW_REQUIRED'));
});


test('B4C: committed material update preserves provenance artifacts', () => {
  const {project} = init('provenance');
  const before = load(project);
  const value = material(before);
  const review = reviewFor(project, value);
  const result = applyProposal(project, value, {review});
  assert.equal(result.outcome, 'committed', JSON.stringify(result.issues));
  const history = inspectHistory(project);
  assert.equal(history.ok, true, JSON.stringify(history.issues));
  const proposalArtifacts = readdirSync(join(project, 'history', 'proposals'));
  const reviewArtifacts = readdirSync(join(project, 'history', 'reviews'));
  const provenanceArtifacts = readdirSync(join(project, 'history', 'provenance'));
  assert.equal(proposalArtifacts.length, 1);
  assert.equal(reviewArtifacts.length, 1);
  assert.equal(provenanceArtifacts.length, 1);
  const provenance = JSON.parse(readFileSync(join(project, 'history', 'provenance', provenanceArtifacts[0]), 'utf8'));
  assert.equal(provenance.proposalDigest, proposalDigest(value));
  assert.equal(provenance.review.reviewId, review.reviewId);
  assert.equal(provenance.result.revision, 2);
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
  assert.ok(result.issues?.some(entry => entry.code === 'HISTORY_CURRENT_CONFLICT' || entry.code === 'HISTORY_REVISION_CONFLICT'));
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
  const retry = applyProposal(project, routine(before));
  assert.equal(retry.outcome, 'committed', JSON.stringify(retry.issues));
  assert.equal(load(project).revision, 2);
});

test('B3: unknown outcome plus cleanup failure stays unknown and retains the lock', () => {
  const {project} = init('unknown-lock');
  const before = load(project);
  const result = applyProposalWithCleanup(project, routine(before), {hooks: {forceUncertain: true, failLockRelease: true}});
  assert.equal(result.outcome, 'outcome_unknown');
  assert.equal(existsSync(projectPaths(project).lockPath), true);
  assert.equal(inspectRecovery(project).recoveryMarker, true);
  rmSync(projectPaths(project).lockPath);
});

test('B3: reconciliation refuses unrelated temporary artifacts', () => {
  const {project} = init('related-a');
  const other = init('related-b');
  const foreign = readFileSync(projectPaths(other.project).statePath);
  writeFileSync(join(project, '.project-state.tmp-unrelated'), foreign);
  const result = reconcileRecovery(project, true);
  assert.equal(result.ok, false);
  assert.ok(result.issues?.some(entry => entry.code === 'UNRELATED_ARTIFACT'));
  assert.equal(existsSync(join(project, '.project-state.tmp-unrelated')), true);
  rmSync(join(project, '.project-state.tmp-unrelated'));
});

test('B3: rename completion followed by an exception is still a verified commit', () => {
  const {project} = init('rename-complete');
  const before = load(project);
  const result = applyProposalWithCleanup(project, routine(before), {
    hooks: {rename: (from: string, to: string) => { renameSync(from, to); throw new Error('post-rename exception'); }},
  });
  assert.equal(result.outcome, 'committed', JSON.stringify(result.issues));
  assert.equal(load(project).revision, 2);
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
  const result = applyProposalWithCleanup(project, routine(before), {hooks: {forceUncertain: true}});
  assert.equal(result.outcome, 'outcome_unknown');
  assert.equal(load(project).revision, 2);
  assert.equal(inspectRecovery(project).recoveryMarker, true);
  const blocked = applyProposal(project, routine(before));
  assert.equal(blocked.outcome, 'rejected_before_commit');
  assert.ok(blocked.issues?.some(entry => entry.code === 'RECOVERY_REQUIRED'));
  const reconciled = reconcileRecovery(project, true);
  assert.equal(reconciled.ok, true, JSON.stringify(reconciled.issues));
  assert.equal(inspectRecovery(project).recoveryMarker, false);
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
  assert.ok(historyResult.issues?.some(entry => entry.code === 'HISTORY_CORRUPT' || entry.code === 'HISTORY_NAME_MISMATCH'));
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
  mkdirSync(join(project, 'history'), {recursive: true});
  writeFileSync(join(project, 'history', 'baseline.json'), fixture);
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
