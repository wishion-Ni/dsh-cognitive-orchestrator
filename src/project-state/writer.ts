import {
  closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync,
  renameSync, statSync, unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import {dirname, join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {canonicalize, sha256Canonical} from './jcs.ts';
import {decodeUtf8Strict, parseJsonStrict} from './json.ts';
import {digestOf, validateProjectState, validateStateFile} from './validator.ts';
import {
  buildCandidate, classifyProposal, proposalDigest, reviewContentOf, validateMaterialReview, validateProposal,
} from './proposal.ts';

export type ApplyOutcome = 'rejected_before_commit' | 'committed' | 'committed_with_cleanup_warning' | 'outcome_unknown';

export type ApplyResult = {
  outcome: ApplyOutcome;
  issues?: {code: string; path: string; message: string}[];
  revision?: number;
  digest?: string;
  classification?: string;
  proposalDigest?: string;
  message?: string;
};

export type ApplyHooks = {
  beforeHistory?: () => void;
  beforeRename?: () => void;
  afterRename?: () => void;
  rename?: (from: string, to: string) => void;
  forceUncertain?: boolean;
  failLockRelease?: boolean;
};

export type ApplyOptions = {
  review?: any;
  hooks?: ApplyHooks;
};

export type ProjectPaths = {
  root: string;
  statePath: string;
  historyDir: string;
  lockPath: string;
};

const issue = (code: string, path: string, message: string) => ({code, path, message});

function recoveryMarkerPath(paths: ProjectPaths): string {
  return join(paths.root, '.project-state.recovery');
}

function markRecovery(paths: ProjectPaths, reason: string, details: any = {}): boolean {
  const path = recoveryMarkerPath(paths);
  if (existsSync(path)) return true;
  try {
    writeCreate(path, canonicalize({schema: 'self008.recovery.v1', reason, at: new Date().toISOString(), ...details}));
    return true;
  } catch {
    return false;
  }
}

export function projectPaths(project: string): ProjectPaths {
  const resolved = project;
  const isDirectory = existsSync(resolved) && statSync(resolved).isDirectory();
  const root = isDirectory ? resolved : dirname(resolved);
  return {
    root,
    statePath: isDirectory ? join(resolved, 'project-state.json') : resolved,
    historyDir: join(root, 'history'),
    lockPath: join(root, '.project-state.lock'),
  };
}

function writeCreate(path: string, text: string): void {
  const fd = openSync(path, 'wx');
  try {
    const buffer = Buffer.from(text, 'utf8');
    let offset = 0;
    while (offset < buffer.length) offset += writeSync(fd, buffer, offset, buffer.length - offset);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function fsyncWrite(path: string, text: string): void {
  const fd = openSync(path, 'wx');
  try {
    const buffer = Buffer.from(text, 'utf8');
    let offset = 0;
    while (offset < buffer.length) offset += writeSync(fd, buffer, offset, buffer.length - offset);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function readLock(path: string): any {
  return JSON.parse(decodeUtf8Strict(readFileSync(path)));
}

export function acquireLock(paths: ProjectPaths): {ok: boolean; token?: string; issues?: any[]} {
  const token = randomUUID();
  try {
    writeCreate(paths.lockPath, canonicalize({ownerToken: token, pid: process.pid, createdAt: new Date().toISOString()}));
    return {ok: true, token};
  } catch (error: any) {
    if (error?.code === 'EEXIST') return {ok: false, issues: [issue('LOCK_HELD', '$', 'cooperating lock is already held; inspect-recovery for explicit maintenance')]};
    return {ok: false, issues: [issue('LOCK_ACQUIRE_FAILED', '$', error instanceof Error ? error.message : 'could not acquire lock')]};
  }
}

export function releaseLock(paths: ProjectPaths, token: string): boolean {
  if (!existsSync(paths.lockPath)) return false;
  try {
    const lock = readLock(paths.lockPath);
    if (lock.ownerToken !== token) return false;
    unlinkSync(paths.lockPath);
    return true;
  } catch {
    return false;
  }
}

export function initProject(root: string, spec: {projectId: string; title: string; disclosure: string; objective: string; now?: string}): {ok: boolean; issues?: any[]; statePath?: string; digest?: string} {
  const statePath = join(root, 'project-state.json');
  const paths = {root, statePath, historyDir: join(root, 'history'), lockPath: join(root, '.project-state.lock')};
  if (existsSync(statePath)) return {ok: false, issues: [issue('PROJECT_EXISTS', '$', 'project-state.json already exists; init is create-only')]};
  mkdirSync(paths.root, {recursive: true});
  const at = spec.now ?? new Date().toISOString();
  const state: any = {
    schemaVersion: '1.0.0',
    project: {id: spec.projectId, title: spec.title, createdAt: at, disclosure: spec.disclosure},
    revision: 1,
    updatedAt: at,
    digest: {algorithm: 'sha256', canonicalization: 'rfc8785', scope: 'state-excluding-digest', value: '0'.repeat(64)},
    records: [{
      id: 'OBJ-001',
      kind: 'objective',
      statement: spec.objective,
      epistemicStatus: 'not_applicable',
      lifecycle: 'active',
      origin: {kind: 'human', actor: 'project-init', at},
      review: {status: 'unreviewed', kind: 'none', attestation: 'self_declared'},
      scope: {level: 'project'},
      disclosure: spec.disclosure,
      details: {status: 'active'},
      createdAt: at,
      updatedAt: at,
    }],
    evidence: [],
    links: [],
    conflicts: [],
  };
  state.digest.value = digestOf(state);
  const validation = validateProjectState(state);
  if (validation.length) return {ok: false, issues: validation};
  try {
    writeCreate(paths.statePath, canonicalize(state));
  } catch (error: any) {
    return {ok: false, issues: [issue(error?.code === 'EEXIST' ? 'PROJECT_EXISTS' : 'INIT_WRITE_FAILED', '$', error instanceof Error ? error.message : 'could not initialize project')]};
  }
  return {ok: true, statePath: paths.statePath, digest: state.digest.value};
}

function readState(paths: ProjectPaths): {ok: true; state: any} | {ok: false; issues: any[]} {
  const result = validateStateFile(paths.statePath);
  if (!result.ok || !result.state) return {ok: false, issues: result.issues};
  return {ok: true, state: result.state};
}

export type HistoryValidation = {
  ok: boolean;
  issues: any[];
  ids: Set<string>;
  snapshots: any[];
  baseline?: {revision: number; digest: string; state: any};
  currentSnapshot?: any;
};

export function declareBaseline(project: string): {ok: boolean; path?: string; issues?: any[]} {
  const paths = projectPaths(project);
  const lock = acquireLock(paths);
  if (!lock.ok) return {ok: false, issues: lock.issues};
  try {
    const current = readState(paths);
    if (!current.ok) return {ok: false, issues: current.issues};
    mkdirSync(paths.historyDir, {recursive: true});
    const path = join(paths.historyDir, 'baseline.json');
    if (existsSync(path)) return {ok: false, issues: [issue('BASELINE_EXISTS', '$', 'a baseline is already declared')]};
    const historyFiles = readdirSync(paths.historyDir).filter(file => file !== 'baseline.json');
    const provenanceDir = join(paths.historyDir, 'provenance');
    if (historyFiles.length || (existsSync(provenanceDir) && readdirSync(provenanceDir).length))
      return {ok: false, issues: [issue('BASELINE_HISTORY_PRESENT', '$', 'baseline declaration is only allowed before committed update history exists')]};
    try {
      writeCreate(path, canonicalize(current.state));
      const readback = decodeUtf8Strict(readFileSync(path));
      if (readback !== canonicalize(current.state)) return {ok: false, issues: [issue('BASELINE_WRITE_FAILED', '$', 'baseline readback mismatch')]};
      return {ok: true, path};
    } catch (error: any) {
      return {ok: false, issues: [issue('BASELINE_WRITE_FAILED', '$', error instanceof Error ? error.message : 'could not declare baseline')]};
    }
  } finally {
    if (!releaseLock(paths, lock.token!)) {
      // A retained lock is safer than silently accepting an unknown owner.
    }
  }
}

function validateProvenance(paths: ProjectPaths, current: any, byRevision: Map<number, any>, baseline: any): any[] {
  const issues: any[] = [];
  const provenanceDir = join(paths.historyDir, 'provenance');
  const proposalDir = join(paths.historyDir, 'proposals');
  const reviewDir = join(paths.historyDir, 'reviews');
  const files = existsSync(provenanceDir) ? readdirSync(provenanceDir) : [];
  for (let revision = baseline.revision + 1; revision <= current.revision; revision++) {
    const state = revision === current.revision ? current : byRevision.get(revision);
    if (!state) continue;
    const file = 'revision-' + String(revision).padStart(6, '0') + '-' + state.digest.value + '.json';
    if (!files.includes(file)) {
      issues.push(issue('PROVENANCE_MISSING', file, 'committed revision has no provenance artifact'));
      continue;
    }
    try {
      const provenance = parseJsonStrict(decodeUtf8Strict(readFileSync(join(provenanceDir, file))));
      if (provenance.projectId !== current.project.id || provenance.result?.revision !== revision || provenance.result?.digest !== state.digest.value)
        issues.push(issue('PROVENANCE_BINDING_MISMATCH', file, 'provenance does not bind the committed revision'));
      if (!state.previous || provenance.base?.revision !== state.previous.revision || provenance.base?.digest !== state.previous.digest)
        issues.push(issue('PROVENANCE_BASE_MISMATCH', file, 'provenance base does not match the committed previous revision'));
      if (provenance.classification === 'material' && !provenance.review)
        issues.push(issue('PROVENANCE_REVIEW_REQUIRED', file, 'material provenance is missing its review binding'));
      const proposalFile = provenance.proposalId + '-' + provenance.proposalDigest + '.json';
      if (!existsSync(join(proposalDir, proposalFile))) issues.push(issue('PROVENANCE_PROPOSAL_MISSING', proposalFile, 'proposal artifact is missing'));
      else {
        const proposal = parseJsonStrict(decodeUtf8Strict(readFileSync(join(proposalDir, proposalFile))));
        if (sha256Canonical(proposal) !== provenance.proposalDigest) issues.push(issue('PROVENANCE_PROPOSAL_MISMATCH', proposalFile, 'proposal artifact digest does not match'));
      }
      if (provenance.review) {
        const reviewFile = provenance.review.reviewId + '-' + provenance.review.digest + '.json';
        if (!existsSync(join(reviewDir, reviewFile))) issues.push(issue('PROVENANCE_REVIEW_MISSING', reviewFile, 'review artifact is missing'));
        else {
          const review = parseJsonStrict(decodeUtf8Strict(readFileSync(join(reviewDir, reviewFile))));
          if (sha256Canonical(review) !== provenance.review.digest) issues.push(issue('PROVENANCE_REVIEW_MISMATCH', reviewFile, 'review artifact digest does not match'));
          if (review.projectId !== provenance.projectId || review.proposalId !== provenance.proposalId ||
            review.proposalDigest !== provenance.proposalDigest || review.base?.revision !== provenance.base.revision ||
            review.base?.digest !== provenance.base.digest)
            issues.push(issue('PROVENANCE_REVIEW_BINDING', reviewFile, 'review artifact does not bind the proposal/base in provenance'));
        }
      }
    } catch (error) {
      issues.push(issue('PROVENANCE_CORRUPT', file, error instanceof Error ? error.message : 'unreadable provenance'));
    }
  }
  return issues;
}

export function validateHistory(paths: ProjectPaths, current: any): HistoryValidation {
  const issues: any[] = [];
  const byRevision = new Map<number, any>();
  const snapshots: any[] = [];
  if (existsSync(paths.historyDir)) {
    for (const file of readdirSync(paths.historyDir).sort()) {
      if (!file.endsWith('.json') || file === 'baseline.json') continue;
      const match = file.match(/^revision-([0-9]{6})-([a-f0-9]{64})\.json$/);
      if (!match) {
        issues.push(issue('HISTORY_NAME_MISMATCH', file, 'history filename is not revision-NNNNNN-digest.json'));
        continue;
      }
      try {
        const value = parseJsonStrict(decodeUtf8Strict(readFileSync(join(paths.historyDir, file))));
        const validation = validateProjectState(value);
        if (validation.length) {
          issues.push(issue('HISTORY_CORRUPT', file, validation[0].code));
          continue;
        }
        if (Number(match[1]) !== value.revision || match[2] !== value.digest.value)
          issues.push(issue('HISTORY_NAME_MISMATCH', file, 'history filename does not match revision/digest'));
        if (value.revision > current.revision)
          issues.push(issue('HISTORY_FUTURE_REVISION', file, 'history snapshot is newer than the authoritative state'));
        if (value.project.id !== current.project.id)
          issues.push(issue('HISTORY_PROJECT_MISMATCH', file, 'history project does not match the authoritative project'));
        const prior = byRevision.get(value.revision);
        if (prior && prior.digest.value !== value.digest.value)
          issues.push(issue('HISTORY_REVISION_CONFLICT', file, 'multiple different snapshots exist for revision ' + value.revision));
        if (!prior) byRevision.set(value.revision, value);
        snapshots.push({file, revision: value.revision, digest: value.digest.value, state: value});
      } catch (error) {
        issues.push(issue('HISTORY_CORRUPT', file, error instanceof Error ? error.message : 'unreadable history'));
      }
    }
  }

  let baseline: {revision: number; digest: string; state: any} | undefined;
  const baselinePath = join(paths.historyDir, 'baseline.json');
  if (existsSync(baselinePath)) {
    try {
      const value = parseJsonStrict(decodeUtf8Strict(readFileSync(baselinePath)));
      const validation = validateProjectState(value);
      if (validation.length) issues.push(issue('BASELINE_CORRUPT', 'baseline.json', validation[0].code));
      else if (value.project.id !== current.project.id) issues.push(issue('BASELINE_PROJECT_MISMATCH', 'baseline.json', 'baseline project does not match'));
      else baseline = {revision: value.revision, digest: value.digest.value, state: value};
    } catch (error) {
      issues.push(issue('BASELINE_CORRUPT', 'baseline.json', error instanceof Error ? error.message : 'unreadable baseline'));
    }
  }

  if (!baseline) {
    if (current.revision === 1) baseline = {revision: 1, digest: current.digest.value, state: current};
    else if (byRevision.has(1)) baseline = {revision: 1, digest: byRevision.get(1).digest.value, state: byRevision.get(1)};
    else issues.push(issue('HISTORY_MISSING', '$.history', 'revision > 1 has no validated baseline or revision-1 history'));
  }
  if (baseline) {
    if (baseline.revision > current.revision) issues.push(issue('HISTORY_BASELINE_AHEAD', '$.history', 'baseline revision is newer than the authoritative state'));
    if (byRevision.has(baseline.revision) && byRevision.get(baseline.revision).digest.value !== baseline.digest)
      issues.push(issue('HISTORY_BASELINE_CONFLICT', '$.history', 'declared baseline and same-revision snapshot disagree'));
    if (current.revision === baseline.revision && current.digest.value !== baseline.digest)
      issues.push(issue('HISTORY_BASELINE_MISMATCH', '$.history', 'current state does not match the declared baseline'));
    for (let revision = baseline.revision; revision < current.revision; revision++) {
      if (!byRevision.has(revision)) issues.push(issue('HISTORY_MISSING', '$.history', 'missing history snapshot for revision ' + revision));
    }
    for (const snapshot of snapshots) {
      if (snapshot.revision <= baseline.revision || snapshot.revision >= current.revision) continue;
      const prior = byRevision.get(snapshot.revision - 1);
      if (prior && (snapshot.state.previous?.revision !== prior.revision || snapshot.state.previous?.digest !== prior.digest.value))
        issues.push(issue('HISTORY_CHAIN_MISMATCH', snapshot.file, 'snapshot previous does not match the prior revision'));
    }
    const prior = byRevision.get(current.revision - 1);
    if (prior && (current.previous?.revision !== prior.revision || current.previous?.digest !== prior.digest.value))
      issues.push(issue('HISTORY_CHAIN_MISMATCH', '$.previous', 'current previous does not match the prior revision snapshot'));
  }

  const currentSnapshot = byRevision.get(current.revision);
  if (currentSnapshot) {
    snapshots.push({file: 'current-revision', revision: current.revision, digest: currentSnapshot.digest.value, current: true});
    if (currentSnapshot.digest.value !== current.digest.value)
      issues.push(issue('HISTORY_CURRENT_CONFLICT', '$.history', 'current-revision snapshot conflicts with the authoritative state'));
  }

  const ids = new Set<string>();
  const states = [current, ...(baseline ? [baseline.state] : []), ...snapshots.map(snapshot => snapshot.state).filter(Boolean)];
  for (const state of states) {
    for (const record of state.records ?? []) ids.add(record.id);
    for (const evidence of state.evidence ?? []) ids.add(evidence.id);
    for (const link of state.links ?? []) ids.add(link.id);
    for (const conflict of state.conflicts ?? []) ids.add(conflict.id);
  }
  if (baseline) issues.push(...validateProvenance(paths, current, byRevision, baseline));
  return {ok: issues.length === 0, issues, ids, snapshots, baseline, currentSnapshot};
}

export function historyIds(paths: ProjectPaths): Set<string> {
  const current = readState(paths);
  if (!current.ok) throw new Error('authoritative state is invalid: ' + current.issues[0]?.code);
  const history = validateHistory(paths, current.state);
  if (!history.ok) throw new Error('history is invalid: ' + history.issues[0]?.message);
  return history.ids;
}
export function snapshotPath(paths: ProjectPaths, state: any): string {
  return join(paths.historyDir, 'revision-' + String(state.revision).padStart(6, '0') + '-' + state.digest.value + '.json');
}

function preserveSnapshot(paths: ProjectPaths, state: any): {ok: boolean; issues?: any[]} {
  mkdirSync(paths.historyDir, {recursive: true});
  const path = snapshotPath(paths, state);
  const text = canonicalize(state);
  if (existsSync(path)) {
    const existing = decodeUtf8Strict(readFileSync(path));
    return existing === text ? {ok: true} : {ok: false, issues: [issue('HISTORY_CONFLICT', '$', 'history snapshot exists with different content')]};
  }
  try {
    writeCreate(path, text);
    const readback = decodeUtf8Strict(readFileSync(path));
    if (readback !== text) return {ok: false, issues: [issue('HISTORY_WRITE_FAILED', '$', 'history snapshot readback mismatch')]};
    return {ok: true};
  } catch (error: any) {
    return {ok: false, issues: [issue('HISTORY_WRITE_FAILED', '$', error instanceof Error ? error.message : 'could not write history snapshot')]};
  }
}

function preserveArtifact(dir: string, file: string, value: any): {ok: boolean; issues?: any[]; path?: string} {
  mkdirSync(dir, {recursive: true});
  const path = join(dir, file);
  const text = canonicalize(value);
  if (existsSync(path)) {
    const existing = decodeUtf8Strict(readFileSync(path));
    return existing === text
      ? {ok: true, path}
      : {ok: false, issues: [issue('PROVENANCE_CONFLICT', '$', 'provenance artifact exists with different content: ' + file)]};
  }
  try {
    writeCreate(path, text);
    const readback = decodeUtf8Strict(readFileSync(path));
    if (readback !== text) return {ok: false, issues: [issue('PROVENANCE_WRITE_FAILED', '$', 'provenance readback mismatch: ' + file)]};
    return {ok: true, path};
  } catch (error: any) {
    return {ok: false, issues: [issue('PROVENANCE_WRITE_FAILED', '$', error instanceof Error ? error.message : 'could not write provenance artifact')]};
  }
}

function preserveProvenance(paths: ProjectPaths, proposal: any, review: any, candidate: any, classification: string, proposalHash: string): {ok: boolean; issues?: any[]} {
  const proposalDir = join(paths.historyDir, 'proposals');
  const reviewDir = join(paths.historyDir, 'reviews');
  const provenanceDir = join(paths.historyDir, 'provenance');
  const proposalArtifact = preserveArtifact(proposalDir, proposal.proposalId + '-' + proposalHash + '.json', proposal);
  if (!proposalArtifact.ok) return proposalArtifact;
  let reviewArtifact: any = {ok: true};
  const reviewDigest = review ? sha256Canonical(review) : null;
  if (review) {
    reviewArtifact = preserveArtifact(reviewDir, review.reviewId + '-' + reviewDigest + '.json', review);
    if (!reviewArtifact.ok) return reviewArtifact;
  }
  const provenance = {
    schemaVersion: '1.0.0',
    projectId: proposal.projectId,
    proposalId: proposal.proposalId,
    proposalDigest: proposalHash,
    base: {revision: proposal.base.revision, digest: proposal.base.digest},
    classification,
    review: review ? {reviewId: review.reviewId, digest: reviewDigest} : null,
    result: {revision: candidate.revision, digest: candidate.digest.value},
  };
  return preserveArtifact(provenanceDir, 'revision-' + String(candidate.revision).padStart(6, '0') + '-' + candidate.digest.value + '.json', provenance);
}

function readBack(paths: ProjectPaths, candidate: any): {ok: boolean; state?: any} {
  const result = validateStateFile(paths.statePath);
  if (!result.ok || !result.state) return {ok: false};
  return {ok: result.state.revision === candidate.revision && result.state.digest.value === candidate.digest.value, state: result.state};
}

export function applyProposal(project: string, proposal: any, options: ApplyOptions = {}): ApplyResult {
  return applyProposalWithCleanup(project, proposal, options);
}

/**
 * Same algorithm as applyProposal, but converts a completed commit plus lock
 * cleanup failure into committed_with_cleanup_warning.
 */
export function applyProposalWithCleanup(project: string, proposal: any, options: ApplyOptions = {}): ApplyResult {
  const paths = projectPaths(project);
  const lock = acquireLock(paths);
  if (!lock.ok) return {outcome: 'rejected_before_commit', issues: lock.issues};
  const token = lock.token!;
  let tempPath: string | undefined;
  let committed = false;
  let uncertain = false;
  let keepLock = false;
  let result: ApplyResult;

  const execute = (): ApplyResult => {
    const temporary = existsSync(paths.root) ? readdirSync(paths.root).filter(file => file.startsWith('.project-state.tmp-')) : [];
    if (temporary.length || existsSync(recoveryMarkerPath(paths)))
      return {outcome: 'rejected_before_commit', issues: [issue('RECOVERY_REQUIRED', '$', 'unresolved temporary/recovery artifacts block normal updates; run reconcile-recovery explicitly')]};
    const current = readState(paths);
    if (!current.ok) return {outcome: 'rejected_before_commit', issues: current.issues};
    const state = current.state;
    const historyCheck = validateHistory(paths, state);
    if (!historyCheck.ok) return {outcome: 'rejected_before_commit', issues: historyCheck.issues};
    const validation = validateProposal(proposal, state, historyCheck.ids);
    if (validation.length) return {outcome: 'rejected_before_commit', issues: validation, proposalDigest: proposalDigest(proposal)};
    const built = buildCandidate(state, proposal, historyCheck.ids);
    if (!built.ok || !built.candidate) return {outcome: 'rejected_before_commit', issues: built.issues, proposalDigest: proposalDigest(proposal), classification: built.classification};
    const candidate = built.candidate;
    if (built.classification === 'material') {
      if (!options.review) return {outcome: 'rejected_before_commit', issues: [issue('MATERIAL_REVIEW_REQUIRED', '$', 'material proposal needs an explicit approved review')], proposalDigest: proposalDigest(proposal), classification: 'material'};
      const reviewIssues = validateMaterialReview(options.review, proposal, candidate, built.affectedRecordIds ?? []);
      if (reviewIssues.length) return {outcome: 'rejected_before_commit', issues: reviewIssues, proposalDigest: proposalDigest(proposal), classification: 'material'};
    }
    const provenance = preserveProvenance(paths, proposal, options.review, candidate, built.classification, proposalDigest(proposal));
    if (!provenance.ok) return {outcome: 'rejected_before_commit', issues: provenance.issues, proposalDigest: proposalDigest(proposal), classification: built.classification};
    try { options.hooks?.beforeHistory?.(); } catch (error) {
      return {outcome: 'rejected_before_commit', issues: [issue('INJECTED_FAILURE', '$', error instanceof Error ? error.message : 'beforeHistory hook failed')], proposalDigest: proposalDigest(proposal), classification: built.classification};
    }
    const snapshot = preserveSnapshot(paths, state);
    if (!snapshot.ok) return {outcome: 'rejected_before_commit', issues: snapshot.issues, proposalDigest: proposalDigest(proposal), classification: built.classification};
    tempPath = join(paths.root, '.project-state.tmp-' + token);
    try {
      fsyncWrite(tempPath, canonicalize(candidate));
    } catch (error: any) {
      return {outcome: 'rejected_before_commit', issues: [issue('TEMP_WRITE_FAILED', '$', error instanceof Error ? error.message : 'could not write temporary state')], proposalDigest: proposalDigest(proposal), classification: built.classification};
    }
    const tempCheck = validateStateFile(tempPath);
    if (!tempCheck.ok || !tempCheck.state || tempCheck.state.digest.value !== candidate.digest.value)
      return {outcome: 'rejected_before_commit', issues: tempCheck.issues, proposalDigest: proposalDigest(proposal), classification: built.classification};
    try { options.hooks?.beforeRename?.(); } catch (error) {
      return {outcome: 'rejected_before_commit', issues: [issue('INJECTED_FAILURE', '$', error instanceof Error ? error.message : 'beforeRename hook failed')], proposalDigest: proposalDigest(proposal), classification: built.classification};
    }
    try {
      if (options.hooks?.rename) options.hooks.rename(tempPath, paths.statePath);
      else renameSync(tempPath, paths.statePath);
      committed = true;
      tempPath = undefined;
    } catch (error: any) {
      const after = readBack(paths, candidate);
      if (after.ok) {
        committed = true;
        return {outcome: 'committed', revision: candidate.revision, digest: candidate.digest.value, classification: built.classification, proposalDigest: proposalDigest(proposal)};
      }
      if (after.state && after.state.revision === state.revision && after.state.digest.value === state.digest.value) {
        return {outcome: 'rejected_before_commit', issues: [issue('ATOMIC_REPLACE_FAILED', '$', 'atomic replace failed before replacement; authoritative state is unchanged')], proposalDigest: proposalDigest(proposal), classification: built.classification};
      }
      uncertain = true;
      if (!markRecovery(paths, 'atomic replace outcome unknown', {projectId: proposal.projectId, base: proposal.base, candidate: {revision: candidate.revision, digest: candidate.digest.value}})) keepLock = true;
      return {outcome: 'outcome_unknown', issues: [issue('ATOMIC_REPLACE_UNKNOWN', '$', 'atomic replace outcome cannot be determined; inspect-recovery required')], proposalDigest: proposalDigest(proposal), classification: built.classification};
    }
    try { options.hooks?.afterRename?.(); } catch (error) {
      const afterHook = readBack(paths, candidate);
      if (afterHook.ok) {
        return {outcome: 'committed_with_cleanup_warning', revision: candidate.revision, digest: candidate.digest.value, classification: built.classification, proposalDigest: proposalDigest(proposal), message: error instanceof Error ? error.message : 'post-commit hook failed'};
      }
      uncertain = true;
      if (!markRecovery(paths, 'post-commit hook failed without readback proof', {projectId: proposal.projectId, base: proposal.base, candidate: {revision: candidate.revision, digest: candidate.digest.value}})) keepLock = true;
      return {outcome: 'outcome_unknown', issues: [issue('POST_COMMIT_READBACK_UNKNOWN', '$', 'post-commit failure could not be reconciled with readback evidence')], proposalDigest: proposalDigest(proposal), classification: built.classification};
    }
    const after = readBack(paths, candidate);
    if (!after.ok) {
      uncertain = true;
      if (!markRecovery(paths, 'readback mismatch', {projectId: proposal.projectId, base: proposal.base, candidate: {revision: candidate.revision, digest: candidate.digest.value}})) keepLock = true;
      return {outcome: 'outcome_unknown', issues: [issue('READBACK_MISMATCH', '$', 'committed candidate did not read back with the expected revision/digest')], proposalDigest: proposalDigest(proposal), classification: built.classification};
    }
    if (options.hooks?.forceUncertain) {
      uncertain = true;
      if (!markRecovery(paths, 'forced uncertain outcome', {projectId: proposal.projectId, base: proposal.base, candidate: {revision: candidate.revision, digest: candidate.digest.value}})) keepLock = true;
      return {outcome: 'outcome_unknown', issues: [issue('OUTCOME_UNKNOWN', '$', 'outcome explicitly left uncertain; inspect-recovery required')], proposalDigest: proposalDigest(proposal), classification: built.classification};
    }
    return {outcome: 'committed', revision: candidate.revision, digest: candidate.digest.value, classification: built.classification, proposalDigest: proposalDigest(proposal)};
  };

  try {
    result = execute();
  } catch (error: any) {
    if (committed) {
      uncertain = true;
      if (!markRecovery(paths, 'exception after commit', {projectId: proposal.projectId, base: proposal.base})) keepLock = true;
      result = {outcome: 'outcome_unknown', issues: [issue('COMMIT_EXCEPTION', '$', error instanceof Error ? error.message : 'exception after commit')]};
    } else {
      result = {outcome: 'rejected_before_commit', issues: [issue('COMMIT_EXCEPTION', '$', error instanceof Error ? error.message : 'exception before commit')]};
    }
  } finally {
    let cleanupIssue: any;
    if (tempPath && existsSync(tempPath) && !committed && !uncertain) {
      try { unlinkSync(tempPath); } catch (error) { cleanupIssue = issue('TEMP_CLEANUP_FAILED', '$', error instanceof Error ? error.message : 'temporary cleanup failed'); }
    }
    const released = keepLock ? false : (options.hooks?.failLockRelease ? false : releaseLock(paths, token));
    if (committed && !released && result.outcome === 'committed') {
      result = {outcome: 'committed_with_cleanup_warning', revision: result.revision, digest: result.digest, classification: result.classification, proposalDigest: result.proposalDigest, message: 'commit succeeded but lock cleanup failed; inspect-recovery required'};
    } else if (!committed && cleanupIssue) {
      result = {outcome: 'rejected_before_commit', issues: [...(result.issues ?? []), cleanupIssue]};
    }
  }
  return result;
}
export function reconcileRecovery(project: string, confirm: boolean): {ok: boolean; removed: string[]; issues: any[]} {
  const paths = projectPaths(project);
  if (!confirm) return {ok: false, removed: [], issues: [issue('CONFIRM_REQUIRED', '$', 'reconciliation requires explicit confirmation')]};
  const lock = acquireLock(paths);
  if (!lock.ok) return {ok: false, removed: [], issues: lock.issues};
  const removed: string[] = [];
  const issues: any[] = [];
  try {
    const current = readState(paths);
    if (!current.ok) return {ok: false, removed, issues: current.issues};
    const history = validateHistory(paths, current.state);
    if (!history.ok) return {ok: false, removed, issues: history.issues};
    const temporary = existsSync(paths.root) ? readdirSync(paths.root).filter(file => file.startsWith('.project-state.tmp-')) : [];
    for (const file of temporary) {
      const path = join(paths.root, file);
      try {
        const value = parseJsonStrict(decodeUtf8Strict(readFileSync(path)));
        const validation = validateProjectState(value);
        if (validation.length) {
          issues.push(issue('TEMP_CORRUPT', file, validation[0].code));
          continue;
        }
        const sameCurrent = value.revision === current.state.revision && value.digest.value === current.state.digest.value;
        const nextCandidate = value.revision === current.state.revision + 1 &&
          value.previous?.revision === current.state.revision && value.previous?.digest === current.state.digest.value;
        if (value.project.id !== current.state.project.id || (!sameCurrent && !nextCandidate)) {
          issues.push(issue('UNRELATED_ARTIFACT', file, 'temporary state is not bound to the current transaction'));
          continue;
        }
        unlinkSync(path);
        removed.push(file);
      } catch (error) {
        issues.push(issue('TEMP_CORRUPT', file, error instanceof Error ? error.message : 'unreadable temporary state'));
      }
    }
    if (existsSync(recoveryMarkerPath(paths))) {
      try {
        const marker = parseJsonStrict(decodeUtf8Strict(readFileSync(recoveryMarkerPath(paths))));
        const baseMatches = marker.base?.revision === current.state.revision && marker.base?.digest === current.state.digest.value;
        const committedMatches = marker.candidate?.revision === current.state.revision && marker.candidate?.digest === current.state.digest.value;
        const priorMatches = marker.base?.revision === current.state.previous?.revision && marker.base?.digest === current.state.previous?.digest;
        if (marker.projectId !== current.state.project.id || (!baseMatches && !committedMatches && !priorMatches)) {
          issues.push(issue('MARKER_UNRELATED', '.project-state.recovery', 'recovery marker is not bound to the current transaction'));
        } else {
          unlinkSync(recoveryMarkerPath(paths));
          removed.push('.project-state.recovery');
        }
      } catch (error) {
        issues.push(issue('MARKER_CORRUPT', '.project-state.recovery', error instanceof Error ? error.message : 'unreadable recovery marker'));
      }
    }
  } finally {
    if (!releaseLock(paths, lock.token!)) issues.push(issue('RECONCILE_LOCK_RELEASE_FAILED', '$', 'reconciliation lock could not be released'));
  }
  return {ok: issues.length === 0, removed, issues};
}
export function inspectHistory(project: string): {ok: boolean; snapshots: any[]; baseline: any; currentSnapshot: any; issues: any[]} {
  const paths = projectPaths(project);
  const current = readState(paths);
  if (!current.ok) return {ok: false, snapshots: [], baseline: null, currentSnapshot: null, issues: current.issues};
  const history = validateHistory(paths, current.state);
  return {
    ok: history.ok,
    snapshots: history.snapshots.filter(snapshot => !snapshot.current).map(snapshot => ({file: snapshot.file, revision: snapshot.revision, digest: snapshot.digest})),
    baseline: history.baseline ? {revision: history.baseline.revision, digest: history.baseline.digest} : null,
    currentSnapshot: history.currentSnapshot ? {revision: history.currentSnapshot.revision, digest: history.currentSnapshot.digest, reusable: history.currentSnapshot.digest === current.state.digest.value} : null,
    issues: history.issues,
  };
}
export function inspectRecovery(project: string): any {
  const paths = projectPaths(project);
  const lock = existsSync(paths.lockPath);
  const temporary = existsSync(paths.root)
    ? readdirSync(paths.root).filter(file => file.startsWith('.project-state.tmp-'))
    : [];
  const history = inspectHistory(project);
  const current = existsSync(paths.statePath) ? validateStateFile(paths.statePath) : null;
  return {
    lockPresent: lock,
    recoveryMarker: existsSync(recoveryMarkerPath(paths)),
    temporaryFiles: temporary,
    history: history.snapshots,
    historyOk: history.ok,
    current: current?.ok ? {revision: current.state.revision, digest: current.state.digest.value} : null,
    guidance: lock || temporary.length || existsSync(recoveryMarkerPath(paths))
      ? 'Do not auto-delete an unknown lock or recovery artifact. Inspect owner/process and use explicit reconciliation.'
      : 'No recovery artifacts detected.',
  };
}

export function previewProposal(project: string, proposal: any, review: any = undefined): any {
  const paths = projectPaths(project);
  const current = readState(paths);
  if (!current.ok) return {ok: false, issues: current.issues};
  let history: Set<string>;
  try { history = historyIds(paths); } catch (error) {
    return {ok: false, issues: [issue('HISTORY_CORRUPT', '$', error instanceof Error ? error.message : 'history is corrupt')]};
  }
  const built = buildCandidate(current.state, proposal, history);
  return {
    ok: built.ok,
    classification: built.classification,
    reasons: built.reasons,
    affectedRecordIds: built.affectedRecordIds,
    candidateRevision: built.candidate?.revision,
    candidateDigest: built.candidate?.digest?.value,
    reviewRequired: built.classification === 'material',
    reviewSatisfied: built.classification === 'material' && review ? validateMaterialReview(review, proposal, built.candidate, built.affectedRecordIds ?? []).length === 0 : undefined,
    issues: built.issues,
  };
}
