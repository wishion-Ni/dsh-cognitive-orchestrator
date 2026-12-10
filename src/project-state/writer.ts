import {
  closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync,
  renameSync, statSync, unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import {dirname, join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {canonicalize} from './jcs.ts';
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
  failLockRelease?: boolean;
};

export type ApplyOptions = {
  review?: any;
  historyIds?: Set<string>;
  hooks?: ApplyHooks;
};

export type ProjectPaths = {
  root: string;
  statePath: string;
  historyDir: string;
  lockPath: string;
};

const issue = (code: string, path: string, message: string) => ({code, path, message});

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
    writeSync(fd, text, 0, 'utf8');
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function fsyncWrite(path: string, text: string): void {
  const fd = openSync(path, 'wx');
  try {
    writeSync(fd, text, 0, 'utf8');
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

export function historyIds(paths: ProjectPaths): Set<string> {
  const ids = new Set<string>();
  if (!existsSync(paths.historyDir)) return ids;
  for (const file of readdirSync(paths.historyDir)) {
    if (!file.endsWith('.json')) continue;
    const text = decodeUtf8Strict(readFileSync(join(paths.historyDir, file)));
    const value = parseJsonStrict(text);
    const issues = validateProjectState(value);
    if (issues.length) throw new Error('history snapshot is corrupt: ' + file + ': ' + issues[0].code);
    for (const record of value.records ?? []) ids.add(record.id);
    for (const evidence of value.evidence ?? []) ids.add(evidence.id);
    for (const link of value.links ?? []) ids.add(link.id);
    for (const conflict of value.conflicts ?? []) ids.add(conflict.id);
  }
  return ids;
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
    return {ok: true};
  } catch (error: any) {
    return {ok: false, issues: [issue('HISTORY_WRITE_FAILED', '$', error instanceof Error ? error.message : 'could not write history snapshot')]};
  }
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
  let result: ApplyResult;
  try {
    const current = readState(paths);
    if (!current.ok) return {outcome: 'rejected_before_commit', issues: current.issues};
    const state = current.state;
    const validation = validateProposal(proposal, state, options.historyIds ?? new Set());
    if (validation.length) return {outcome: 'rejected_before_commit', issues: validation, proposalDigest: proposalDigest(proposal)};
    let history: Set<string>;
    try { history = options.historyIds ?? historyIds(paths); } catch (error) {
      return {outcome: 'rejected_before_commit', issues: [issue('HISTORY_CORRUPT', '$', error instanceof Error ? error.message : 'history is corrupt')]};
    }
    const built = buildCandidate(state, proposal, history);
    if (!built.ok || !built.candidate) return {outcome: 'rejected_before_commit', issues: built.issues, proposalDigest: proposalDigest(proposal), classification: built.classification};
    const candidate = built.candidate;
    if (built.classification === 'material') {
      if (!options.review) return {outcome: 'rejected_before_commit', issues: [issue('MATERIAL_REVIEW_REQUIRED', '$', 'material proposal needs an explicit approved review')], proposalDigest: proposalDigest(proposal), classification: 'material'};
      const reviewIssues = validateMaterialReview(options.review, proposal, candidate, built.affectedRecordIds ?? []);
      if (reviewIssues.length) return {outcome: 'rejected_before_commit', issues: reviewIssues, proposalDigest: proposalDigest(proposal), classification: 'material'};
    }
    try { options.hooks?.beforeHistory?.(); } catch (error) {
      return {outcome: 'rejected_before_commit', issues: [issue('INJECTED_FAILURE', '$', error instanceof Error ? error.message : 'beforeHistory hook failed')], proposalDigest: proposalDigest(proposal), classification: built.classification};
    }
    const snapshot = preserveSnapshot(paths, state);
    if (!snapshot.ok) return {outcome: 'rejected_before_commit', issues: snapshot.issues, proposalDigest: proposalDigest(proposal), classification: built.classification};
    tempPath = join(paths.root, '.project-state.tmp-' + token);
    fsyncWrite(tempPath, canonicalize(candidate));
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
        result = {outcome: 'committed', revision: candidate.revision, digest: candidate.digest.value, classification: built.classification, proposalDigest: proposalDigest(proposal)};
        return result;
      }
      uncertain = true;
      return {outcome: 'outcome_unknown', issues: [issue('ATOMIC_REPLACE_UNKNOWN', '$', error instanceof Error ? error.message : 'atomic replace failed; inspect-recovery required')], proposalDigest: proposalDigest(proposal), classification: built.classification};
    }
    try { options.hooks?.afterRename?.(); } catch (error) {
      result = {outcome: 'committed_with_cleanup_warning', revision: candidate.revision, digest: candidate.digest.value, classification: built.classification, proposalDigest: proposalDigest(proposal), message: error instanceof Error ? error.message : 'post-commit hook failed'};
      return result;
    }
    const after = readBack(paths, candidate);
    if (!after.ok) return {outcome: 'outcome_unknown', issues: [issue('READBACK_MISMATCH', '$', 'committed candidate did not read back with the expected revision/digest')], proposalDigest: proposalDigest(proposal), classification: built.classification};
    result = {outcome: 'committed', revision: candidate.revision, digest: candidate.digest.value, classification: built.classification, proposalDigest: proposalDigest(proposal)};
  } finally {
    if (tempPath && existsSync(tempPath) && !committed && !uncertain) {
      try { unlinkSync(tempPath); } catch { /* reported below only when a commit exists */ }
    }
    const released = options.hooks?.failLockRelease ? false : releaseLock(paths, token);
    if (committed && !released) {
      // Returned result is replaced after finally without touching state.
      result = {outcome: 'committed_with_cleanup_warning', revision: result.revision, digest: result.digest, classification: result.classification, proposalDigest: result.proposalDigest, message: 'commit succeeded but lock cleanup failed; inspect-recovery required'};
    }
  }
  return result!;
}

export function inspectHistory(project: string): {ok: boolean; snapshots: any[]; issues: any[]} {
  const paths = projectPaths(project);
  const issues: any[] = [];
  const snapshots: any[] = [];
  if (!existsSync(paths.historyDir)) return {ok: true, snapshots, issues};
  for (const file of readdirSync(paths.historyDir).sort()) {
    if (!file.endsWith('.json')) continue;
    try {
      const value = parseJsonStrict(decodeUtf8Strict(readFileSync(join(paths.historyDir, file))));
      const validation = validateProjectState(value);
      if (validation.length) issues.push(issue('HISTORY_CORRUPT', file, validation[0].code));
      else {
        snapshots.push({file, revision: value.revision, digest: value.digest.value, records: value.records.length});
        const expectedName = 'revision-' + String(value.revision).padStart(6, '0') + '-' + value.digest.value + '.json';
        if (file !== expectedName) issues.push(issue('HISTORY_NAME_MISMATCH', file, 'history filename does not match revision/digest'));
      }
    } catch (error) {
      issues.push(issue('HISTORY_CORRUPT', file, error instanceof Error ? error.message : 'unreadable history'));
    }
  }
  if (existsSync(paths.statePath)) {
    const current = validateStateFile(paths.statePath);
    if (current.ok && current.state?.previous) {
      const previous = snapshots.find(snapshot => snapshot.revision === current.state.previous.revision && snapshot.digest === current.state.previous.digest);
      if (!previous) issues.push(issue('HISTORY_CHAIN_MISMATCH', '$.previous', 'current state previous revision has no matching history snapshot'));
    }
  }
  return {ok: issues.length === 0, snapshots, issues};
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
    temporaryFiles: temporary,
    history: history.snapshots,
    historyOk: history.ok,
    current: current?.ok ? {revision: current.state.revision, digest: current.state.digest.value} : null,
    guidance: lock || temporary.length
      ? 'Do not auto-delete an unknown lock or temporary file. Inspect owner/process and reconcile through a new revision.'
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
