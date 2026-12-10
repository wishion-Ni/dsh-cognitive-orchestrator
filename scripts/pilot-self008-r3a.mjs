import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';

const cli = resolve('scripts/project-state.ts');
const root = resolve(process.argv[2] ?? 'E:/Development/DCO-SELF-008-R3A-PILOT');
if (existsSync(root)) throw new Error('pilot root already exists; choose a new external directory');
mkdirSync(root, {recursive: true});

const T = '2026-12-10T15:00:00.000Z';
const T_REVIEW = '2026-12-10T15:10:00.000Z';
let commands = 0;
let phase = 'A';
const commandsByPhase = {};
const timings = {};
let routine = 0;
let material = 0;
let reviews = 0;
let failed = 0;
const started = Date.now();

function run(args) {
  commands++;
  commandsByPhase[phase] = (commandsByPhase[phase] ?? 0) + 1;
  try {
    const out = execFileSync(process.execPath, ['--no-warnings', cli, ...args], {encoding: 'utf8'});
    return out.trim() ? JSON.parse(out) : null;
  } catch (error) {
    failed++;
    throw new Error('CLI failed: ' + args.join(' ') + '\n' + (error.stderr || error.message));
  }
}

function state() { return JSON.parse(readFileSync(join(root, 'project-state.json'), 'utf8')); }
function writeProposal(name, value) { const path = join(root, name + '.json'); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); return path; }
function record(id, kind, statement, epistemic, details, disclosure = 'internal', extra = {}) {
  return {
    id, kind, statement, epistemicStatus: epistemic, lifecycle: 'active',
    origin: {kind: 'human', actor: 'synthetic-pilot', at: T},
    review: {status: 'unreviewed', kind: 'none', attestation: 'self_declared'},
    scope: {level: 'project'}, disclosure, details, createdAt: T, updatedAt: T, ...extra,
  };
}
function proposal(current, id, operations, extra = {}) {
  return {schemaVersion: '1.0.0', proposalId: id, projectId: current.project.id, base: {revision: current.revision, digest: current.digest.value},
    origin: {kind: 'human', actor: 'synthetic-pilot', at: T}, createdAt: T, rationale: 'Synthetic pilot operation.', operations, ...extra};
}
function apply(name, value, reviewId = null) {
  const path = writeProposal(name, value);
  const validation = run(['validate-proposal', root, path]);
  if (validation.classification === 'material') material++; else routine++;
  const preview = run(['preview', root, path]);
  if (!preview.ok) throw new Error('preview failed: ' + JSON.stringify(preview.issues));
  if (preview.reviewRequired) {
    if (!reviewId) throw new Error('material proposal needs a review id: ' + name);
    const reviewPath = join(root, reviewId + '.json');
    run(['review-proposal', root, path, '--reviewer', 'synthetic-reviewer', '--decision', 'approved', '--reviewed-at', T_REVIEW, '--review-id', reviewId, '--out', reviewPath]);
    reviews++;
    const result = run(['apply-proposal', root, path, '--review', reviewPath]);
    if (result.outcome !== 'committed') throw new Error('apply failed: ' + JSON.stringify(result));
    return result;
  }
  const result = run(['apply-proposal', root, path]);
  if (result.outcome !== 'committed') throw new Error('apply failed: ' + JSON.stringify(result));
  return result;
}
function evidence(id, path, hash, title) {
  return {id, type: 'file', title, locator: {path, root: 'project'}, integrity: {status: 'sha256', algorithm: 'sha256', sha256: hash, sizeBytes: 1024}, capturedAt: T, capturedBy: 'tool', disclosure: 'internal'};
}

// Phase A
run(['init', root, '--project-id', 'r3a-synthetic-carrier', '--title', 'Synthetic carrier-dynamics pilot', '--disclosure', 'internal', '--objective', 'Determine whether an engineered synthetic structure changes carrier cooling or recombination kinetics under 470 nm excitation at 300 K.']);
const phaseA = state();

// Phase B
phase = 'B';
let s = state();
apply('b-plan', proposal(s, 'UP-B-PLAN-001', [
  {op: 'add_record', record: record('Q-001', 'question', 'Does the engineered structure reduce non-radiative recombination at 470 nm and 300 K?', 'proposed', {status: 'open'})},
  {op: 'add_record', record: record('HYP-001', 'hypothesis', 'The engineered structure increases radiative recombination and lowers the effective lifetime.', 'proposed', {predictions: ['Treated lifetime is shorter at fixed excitation.']})},
  {op: 'add_record', record: record('HYP-002', 'hypothesis', 'The observed lifetime change is caused by local heating rather than recombination.', 'proposed', {predictions: ['Temperature rise tracks the lifetime change.']})},
  {op: 'add_record', record: record('METH-001', 'method', 'TRPL lifetime measurement with 470 nm pulsed excitation and a 1.0 uJ/cm2 fluence.', 'proposed', {procedure: 'Excite at 470 nm; fit a bi-exponential decay over 0-20 ns.', parameters: [{name: 'excitationNm', value: 470, unit: 'nm'}, {name: 'fluenceUJcm2', value: 1.0, unit: 'uJ/cm2'}, {name: 'temperatureK', value: 300, unit: 'K'}]})},
  {op: 'add_record', record: record('METH-002', 'method', 'Thermocouple temperature-rise control during TRPL.', 'proposed', {procedure: 'Record temperature before and after each TRPL trace.', parameters: [{name: 'resolutionK', value: 0.1, unit: 'K'}]})},
  {op: 'add_record', record: record('TASK-001', 'task', 'Acquire an independent repeat of the 40% relative-humidity TRPL series.', 'not_applicable', {workStatus: 'pending', owner: 'synthetic-operator'}, 'internal')},
]));

// Phase C
phase = 'C';
s = state();
apply('c-observe', proposal(s, 'UP-C-OBSERVE-001', [
  {op: 'add_evidence', evidence: evidence('EV-001', 'data/control-40rh.csv', 'a1'.repeat(32), 'Synthetic control trace')},
  {op: 'add_evidence', evidence: evidence('EV-002', 'data/treated-40rh.csv', 'b2'.repeat(32), 'Synthetic treated trace')},
  {op: 'add_evidence', evidence: evidence('EV-003', 'data/labB-40rh.csv', 'c3'.repeat(32), 'Synthetic independent trace')},
  {op: 'add_record', record: record('OBS-001', 'observation', 'Control lifetime 12.4 +/- 0.3 ns versus treated 12.0 +/- 0.3 ns at 300 K and 40% relative humidity (synthetic n=5).', 'proposed', {polarity: 'positive'}, 'internal', {conditions: {text: '300 K; 470 nm; 1.0 uJ/cm2; 40% relative humidity', units: 'ns', environment: 'synthetic dry-air cell'}})},
  {op: 'add_record', record: record('CALC-001', 'calculation', 'Paired difference in lifetime is -0.4 ns with bootstrap 95% CI [-0.7, -0.1] ns.', 'proposed', {reproduce: 'python synthetic_pairing.py --control EV-001 --treated EV-002', tolerance: '0.1 ns'}, 'internal', {conditions: {text: 'paired synthetic traces; 300 K; 40% relative humidity', units: 'ns'}})},
  {op: 'add_link', link: {id: 'L-001', from: 'EV-001', to: 'OBS-001', relation: 'supports', createdAt: T}},
  {op: 'add_link', link: {id: 'L-002', from: 'EV-002', to: 'OBS-001', relation: 'supports', createdAt: T}},
  {op: 'add_link', link: {id: 'L-003', from: 'CALC-001', to: 'OBS-001', relation: 'derived_from', createdAt: T}},
  {op: 'add_link', link: {id: 'L-004', from: 'OBS-001', to: 'METH-001', relation: 'uses_method', createdAt: T}},
  {op: 'add_link', link: {id: 'L-005', from: 'CALC-001', to: 'METH-001', relation: 'uses_method', createdAt: T}},
  {op: 'transition_record', recordId: 'TASK-001', toWorkStatus: 'blocked', rationale: 'Waiting for independent-lab access.'},
]));

s = state();
apply('c-negative', proposal(s, 'UP-C-NEGATIVE-001', [
  {op: 'add_record', record: record('OBS-002', 'observation', 'No detectable lifetime change was observed in the synthetic control replicate at 40% relative humidity.', 'proposed', {polarity: 'negative'}, 'internal', {conditions: {text: '300 K; 470 nm; 1.0 uJ/cm2; 40% relative humidity', units: 'ns', environment: 'synthetic dry-air cell'}})},
  {op: 'add_link', link: {id: 'L-006', from: 'EV-002', to: 'OBS-002', relation: 'contradicts', createdAt: T}},
  {op: 'add_link', link: {id: 'L-007', from: 'OBS-002', to: 'METH-001', relation: 'uses_method', createdAt: T}},
]), 'MR-000');

// Phase D: legal reviewed promotion, plus a claim that needs review
phase = 'D';
s = state();
apply('d-assess', proposal(s, 'UP-D-ASSESS-001', [
  {op: 'add_record', record: record('P-001', 'proposition', 'At 300 K and 40% relative humidity, the synthetic engineered structure produces a small but measurable lifetime reduction.', 'proposed', {})},
  {op: 'add_link', link: {id: 'L-008', from: 'P-001', to: 'CALC-001', relation: 'derived_from', createdAt: T}},
  {op: 'add_link', link: {id: 'L-009', from: 'EV-003', to: 'P-001', relation: 'supports', createdAt: T}},
  {op: 'rebind_review', recordId: 'OBS-001', reviewId: 'MR-001', reviewedAt: T_REVIEW, rationale: 'Review the quantitative observation after evidence intake.'},
  {op: 'transition_record', recordId: 'OBS-001', toEpistemicStatus: 'supported', rationale: 'Evidence-backed observation.'},
  {op: 'rebind_review', recordId: 'P-001', reviewId: 'MR-001', reviewedAt: T_REVIEW, rationale: 'Review the derived scientific claim.'},
  {op: 'transition_record', recordId: 'P-001', toEpistemicStatus: 'supported', rationale: 'Derived from the reviewed calculation and evidence.'},
]), 'MR-001');

const bareBefore = state();
const barePath = writeProposal('d-bare-verify', proposal(bareBefore, 'UP-D-BARE-VERIFY-001', [{op: 'transition_record', recordId: 'P-001', toEpistemicStatus: 'verified', rationale: 'Attempt invalid label-only promotion.'}]));
let bareRejection;
commands++;
commandsByPhase[phase] = (commandsByPhase[phase] ?? 0) + 1;
try {
  execFileSync(process.execPath, ['--no-warnings', cli, 'apply-proposal', root, barePath], {encoding: 'utf8'});
  throw new Error('bare verification unexpectedly accepted');
} catch (error) {
  if (String(error.message).includes('unexpectedly accepted')) throw error;
  failed++;
  bareRejection = JSON.parse(error.stdout);
}
if (!bareRejection || bareRejection.outcome !== 'rejected_before_commit') throw new Error('bare verification did not return rejected_before_commit');
if (!bareRejection.issues?.some(entry => ['MATERIAL_REVIEW_REQUIRED', 'UNSUPPORTED_VERIFICATION'].includes(entry.code))) throw new Error('bare verification lacked expected rejection code');
if (state().digest.value !== bareBefore.digest.value || state().revision !== bareBefore.revision) throw new Error('bare verification changed authoritative state');

// Phase E: changed calculation, explicit supersession
phase = 'E';
s = state();
apply('e-revise', proposal(s, 'UP-E-REVISE-001', [
  {op: 'add_record', record: record('CALC-002', 'calculation', 'Revised paired difference with the updated synthetic pairing parameter is -0.35 ns, bootstrap 95% CI [-0.65, -0.05] ns.', 'proposed', {reproduce: 'python synthetic_pairing.py --control EV-001 --treated EV-002 --pairing revised', tolerance: '0.1 ns'}, 'internal', {conditions: {text: 'paired synthetic traces; 300 K; 40% relative humidity; revised pairing parameter', units: 'ns'}})},
  {op: 'add_link', link: {id: 'L-010', from: 'CALC-002', to: 'CALC-001', relation: 'supersedes', createdAt: T}},
  {op: 'add_link', link: {id: 'L-011', from: 'CALC-002', to: 'OBS-001', relation: 'derived_from', createdAt: T}},
  {op: 'add_link', link: {id: 'L-012', from: 'CALC-002', to: 'METH-001', relation: 'uses_method', createdAt: T}},
  {op: 'transition_record', recordId: 'CALC-001', toLifecycle: 'superseded', rationale: 'Preserve the earlier calculation under explicit supersession.'},
]), 'MR-002');

// Phase F: conflict and resolution
phase = 'F';
s = state();
apply('f-conflict', proposal(s, 'UP-F-CONFLICT-001', [
  {op: 'add_record', record: record('OBS-003', 'observation', 'An independent synthetic trace shows a +0.8 ns lifetime increase, opposite to the original direction.', 'proposed', {polarity: 'positive'}, 'internal', {conditions: {text: '300 K; 470 nm; 1.0 uJ/cm2; 40% relative humidity', units: 'ns', environment: 'synthetic independent-lab cell'}})},
  {op: 'add_link', link: {id: 'L-013', from: 'EV-003', to: 'OBS-003', relation: 'supports', createdAt: T}},
  {op: 'add_link', link: {id: 'L-014', from: 'OBS-003', to: 'OBS-001', relation: 'contradicts', createdAt: T}},
  {op: 'add_conflict', conflict: {id: 'CF-001', summary: 'The original synthetic observation and independent trace disagree in sign.', recordIds: ['OBS-001', 'OBS-003'], evidenceIds: ['EV-001', 'EV-003'], status: 'open', disclosure: 'internal', createdAt: T}},
]), 'MR-003');

s = state();
apply('f-resolve', proposal(s, 'UP-F-RESOLVE-001', [
  {op: 'resolve_conflict', conflictId: 'CF-001', resolution: 'Treat the sign disagreement as unresolved cross-run variability; retain both observations and do not merge them.', rationale: 'No evidence supports silently pooling the runs.', evidenceIds: ['EV-003']},
]), 'MR-004');

// Task completion and question closure (routine)
s = state();
apply('f-task-start', proposal(s, 'UP-F-TASK-START-001', [{op: 'transition_record', recordId: 'TASK-001', toWorkStatus: 'in_progress', rationale: 'Independent repeat started.'}]));
s = state();
apply('f-task-done', proposal(s, 'UP-F-TASK-DONE-001', [{op: 'transition_record', recordId: 'TASK-001', toWorkStatus: 'done', rationale: 'Independent repeat completed.'}]));
s = state();
apply('f-question-answer', proposal(s, 'UP-F-QUESTION-001', [{op: 'transition_record', recordId: 'Q-001', toQuestionStatus: 'answered', rationale: 'The synthetic pilot answered the planning question.'}]));

// Phase G/H: bounded context and independent-process validation
phase = 'G';
const resumePath = join(root, 'resume.json');
const defaultResumePath = join(root, 'resume-default.json');
const taskPath = join(root, 'task-context.json');
run(['export-resume', join(root, 'project-state.json'), '--out', defaultResumePath]);
run(['export-resume', join(root, 'project-state.json'), '--record', 'OBS-001', '--record', 'OBS-002', '--record', 'CALC-001', '--record', 'CALC-002', '--record', 'TASK-001', '--record', 'P-001', '--record', 'HYP-001', '--record', 'HYP-002', '--record', 'Q-001', '--out', resumePath]);
run(['export-task', join(root, 'project-state.json'), '--record', 'OBS-001', '--record', 'OBS-002', '--record', 'CALC-001', '--record', 'CALC-002', '--record', 'TASK-001', '--record', 'P-001', '--record', 'HYP-001', '--record', 'HYP-002', '--record', 'Q-001', '--out', taskPath]);
const validationStart = Date.now();
const independent = run(['validate', join(root, 'project-state.json')]);
timings.validationMs = Date.now() - validationStart;
const finalState = state();
const resume = JSON.parse(readFileSync(resumePath, 'utf8'));
const task = JSON.parse(readFileSync(taskPath, 'utf8'));
if (resume.stateRef.revision !== finalState.revision || task.stateRef.sha256 !== finalState.digest.value) throw new Error('handoff binding mismatch');

const metrics = {
  project: root,
  finalRevision: finalState.revision,
  finalDigest: finalState.digest.value,
  commands,
  commandsByPhase,
  timings,
  routineProposals: routine,
  materialProposals: material,
  reviews,
  failedOperations: failed,
  authoritativeBytes: readFileSync(join(root, 'project-state.json')).length,
  defaultResumeBytes: readFileSync(defaultResumePath).length,
  resumeBytes: readFileSync(resumePath).length,
  taskContextBytes: readFileSync(taskPath).length,
  historyFiles: readdirSync(join(root, 'history')).filter(file => file.startsWith('revision-')).length,
  provenanceFiles: readdirSync(join(root, 'history', 'provenance')).length,
  historyStorageBytes: historyStorage(),
  validation: independent,
  elapsedMs: Date.now() - started,
};
function historyStorage() {
  let total = 0;
  for (const file of readdirSync(join(root, 'history'), {recursive: true})) {
    try { total += statSync(join(root, 'history', file)).size; } catch { /* directory entry */ }
  }
  return total;
}
writeFileSync(join(root, 'pilot-metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
process.stdout.write(JSON.stringify(metrics, null, 2) + '\n');
