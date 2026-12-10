#!/usr/bin/env node
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeUtf8Strict, parseJsonStrict} from '../src/project-state/json.ts';
import {canonicalize} from '../src/project-state/jcs.ts';
import {digestOf, validateHandoff, validateStateFile} from '../src/project-state/validator.ts';
import {loadSchemas} from '../src/project-state/schema.ts';
import {exportEvidence, exportResume, exportTask} from '../src/project-state/exporter.ts';
import {projectStateModuleDigest} from '../src/project-state/module-digest.ts';
import {buildCandidate, classifyProposal, proposalDigest, reviewContentOf, validateProposal} from '../src/project-state/proposal.ts';
import {
  applyProposalWithCleanup, declareBaseline, historyIds, initProject, inspectHistory, inspectRecovery, previewProposal, projectPaths, reconcileRecovery,
} from '../src/project-state/writer.ts';

type Parsed = {command: string; positional: string[]; options: Map<string, string[]>};

const usage = `Usage:
  project-state init <new-project-directory> --project-id ID --disclosure LEVEL --objective TEXT [--title TITLE]
  project-state validate <state.json>
  project-state verify-digest <state.json>
  project-state export-resume <state.json> [--record <id> ...] [--out <file>] [--max-bytes N] [--max-disclosure LEVEL] [--task-id ID]
  project-state export-task <state.json> --record <id> [--record <id> ...] [--out <file>] [--max-bytes N] [--max-disclosure LEVEL] [--task-id ID]
  project-state export-evidence <state.json> --evidence <id> [--evidence <id> ...] [--out <file>] [--max-bytes N] [--max-disclosure LEVEL] [--task-id ID]
  project-state validate-proposal <project> <proposal.json>
  project-state preview <project> <proposal.json> [--review <review.json>]
  project-state review-proposal <project> <proposal.json> --reviewer NAME --decision approved|rejected --out <review.json> [--reviewed-at DATE-TIME] [--scope TEXT]
  project-state apply-proposal <project> <proposal.json> [--review <review.json>]
  project-state inspect-history <project>
  project-state declare-baseline <project>
  project-state inspect-recovery <project>
  project-state reconcile-recovery <project> --confirm
  project-state module-digest

Read-only commands only read. Writer commands require an explicit project path and use a
create-only cooperating lock, create-only history snapshots, and atomic replacement.
No network, provider, credential, ledger, or telemetry access is performed.`;

function parseArgs(argv: string[]): Parsed {
  const command = argv[0] ?? '';
  const positional: string[] = [];
  const options = new Map<string, string[]>();
  for (let index = 1; index < argv.length; index++) {
    const token = argv[index];
    if (!token.startsWith('--')) { positional.push(token); continue; }
    const name = token.slice(2);
    if (name === 'confirm') { options.set(name, ['true']); continue; }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error('missing value for --' + name);
    const list = options.get(name) ?? [];
    list.push(value);
    options.set(name, list);
    index++;
  }
  return {command, positional, options};
}

const one = (parsed: Parsed, name: string): string | undefined => parsed.options.get(name)?.at(-1);
const all = (parsed: Parsed, name: string): string[] => parsed.options.get(name) ?? [];

function fail(issues: {code: string; path: string; message: string}[]): never {
  process.stderr.write(JSON.stringify({ok: false, errors: issues}, null, 2) + '\n');
  process.exit(1);
}

function readJson(path: string): any {
  try {
    return parseJsonStrict(decodeUtf8Strict(readFileSync(path)));
  } catch (error) {
    fail([{code: 'JSON_READ_ERROR', path, message: error instanceof Error ? error.message : 'could not read JSON'}]);
  }
}

function readState(path: string): any {
  const result = validateStateFile(path);
  if (!result.ok || !result.state) fail(result.issues);
  return result.state;
}

function output(parsed: Parsed, statePath: string, value: any): void {
  const text = canonicalize(value);
  const out = one(parsed, 'out');
  if (!out) { process.stdout.write(text + '\n'); return; }
  const target = resolve(out);
  if (target === resolve(statePath)) throw new Error('refusing to overwrite the authoritative state file');
  if (existsSync(target)) throw new Error('refusing to overwrite an existing output file');
  writeFileSync(target, text, {encoding: 'utf8', flag: 'wx'});
  process.stdout.write(JSON.stringify({ok: true, output: target, bytes: Buffer.byteLength(text, 'utf8')}) + '\n');
}

function byteLimit(parsed: Parsed, fallback: number): number {
  const raw = one(parsed, 'max-bytes');
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('--max-bytes must be a positive safe integer');
  return value;
}

function maxDisclosure(parsed: Parsed, state: any): string {
  const value = one(parsed, 'max-disclosure') ?? state.project.disclosure;
  if (!['public', 'internal', 'private', 'restricted'].includes(value)) throw new Error('invalid --max-disclosure');
  return value;
}

function main(): void {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.command || parsed.command === '--help' || parsed.command === 'help') {
    process.stdout.write(usage + '\n');
    return;
  }

  if (parsed.command === 'module-digest') {
    process.stdout.write(JSON.stringify({ok: true, ...projectStateModuleDigest(process.cwd())}, null, 2) + '\n');
    return;
  }

  if (parsed.command === 'init') {
    const root = parsed.positional[0];
    if (!root) throw new Error('new project directory is required');
    const projectId = one(parsed, 'project-id');
    const disclosure = one(parsed, 'disclosure');
    const objective = one(parsed, 'objective');
    if (!projectId || !disclosure || !objective) throw new Error('init needs --project-id, --disclosure and --objective');
    const result = initProject(root, {projectId, title: one(parsed, 'title') ?? projectId, disclosure, objective});
    if (!result.ok) fail(result.issues ?? []);
    process.stdout.write(JSON.stringify({ok: true, statePath: result.statePath, digest: result.digest}, null, 2) + '\n');
    return;
  }

  const project = parsed.positional[0];
  if (!project) throw new Error('project path is required');

  if (parsed.command === 'declare-baseline') {
    const result = declareBaseline(project);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (!result.ok) process.exit(1);
    return;
  }

  if (parsed.command === 'reconcile-recovery') {
    if (!parsed.positional[0]) throw new Error('project path is required');
    const result = reconcileRecovery(parsed.positional[0], parsed.options.has('confirm'));
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (!result.ok) process.exit(1);
    return;
  }

  if (parsed.command === 'inspect-history' || parsed.command === 'inspect-recovery') {
    const result = parsed.command === 'inspect-history' ? inspectHistory(project) : inspectRecovery(project);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (result.ok === false) process.exit(1);
    return;
  }

  if (parsed.command === 'validate-proposal' || parsed.command === 'preview' || parsed.command === 'review-proposal' || parsed.command === 'apply-proposal') {
    const proposalPath = parsed.positional[1];
    if (!proposalPath) throw new Error('proposal file is required');
    const paths = projectPaths(project);
    const state = readState(paths.statePath);
    const proposal = readJson(proposalPath);
    let ids: Set<string>;
    try { ids = historyIds(paths); } catch (error) {
      fail([{code: 'HISTORY_CORRUPT', path: paths.historyDir, message: error instanceof Error ? error.message : 'history is corrupt'}]);
    }
    if (parsed.command === 'validate-proposal') {
      const issues = validateProposal(proposal, state, ids);
      const classification = classifyProposal(proposal, state);
      process.stdout.write(JSON.stringify({ok: issues.length === 0, classification: classification.classification, reasons: classification.reasons, digest: proposalDigest(proposal), issues}, null, 2) + '\n');
      if (issues.length) process.exit(1);
      return;
    }
    if (parsed.command === 'preview') {
      const review = one(parsed, 'review') ? readJson(one(parsed, 'review')!) : undefined;
      const result = previewProposal(project, proposal, review);
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      if (!result.ok) process.exit(1);
      return;
    }
    if (parsed.command === 'review-proposal') {
      const built = buildCandidate(state, proposal, ids);
      if (!built.ok || !built.candidate) fail(built.issues);
      if (built.classification !== 'material') fail([{code: 'REVIEW_NOT_REQUIRED', path: '$', message: 'routine proposals do not require a material review'}]);
      const reviewer = one(parsed, 'reviewer');
      if (!reviewer) throw new Error('--reviewer is required');
      const decision = one(parsed, 'decision');
      if (!decision) throw new Error('--decision approved|rejected is required');
      if (!['approved', 'rejected'].includes(decision)) throw new Error('invalid --decision');
      const reviewId = one(parsed, 'review-id') ?? 'MR-' + Date.now().toString(36).toUpperCase();
      const review = {
        schemaVersion: '1.0.0',
        reviewId,
        projectId: state.project.id,
        proposalId: proposal.proposalId,
        proposalDigest: proposalDigest(proposal),
        base: {revision: state.revision, digest: state.digest.value},
        reviewer: {kind: 'human', name: reviewer},
        reviewedAt: one(parsed, 'reviewed-at') ?? new Date().toISOString(),
        scope: one(parsed, 'scope') ?? 'material proposal ' + proposal.proposalId,
        decision,
        content: reviewContentOf(built.candidate, built.affectedRecordIds ?? []),
        ...(one(parsed, 'notes') ? {notes: one(parsed, 'notes')} : {}),
      };
      if (!one(parsed, 'out')) throw new Error('review-proposal requires --out for a create-only review artifact');
      output(parsed, paths.statePath, review);
      return;
    }
    const review = one(parsed, 'review') ? readJson(one(parsed, 'review')!) : undefined;
    const result = applyProposalWithCleanup(project, proposal, {review});
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (result.outcome !== 'committed' && result.outcome !== 'committed_with_cleanup_warning') process.exit(1);
    return;
  }

  if (!['validate', 'verify-digest', 'export-resume', 'export-task', 'export-evidence'].includes(parsed.command))
    throw new Error('unknown command: ' + parsed.command);

  if (parsed.command === 'verify-digest') {
    const text = decodeUtf8Strict(readFileSync(project));
    const state = parseJsonStrict(text) as any;
    const computed = digestOf(state);
    const declared = state?.digest?.value;
    const ok = typeof declared === 'string' && declared === computed;
    process.stdout.write(JSON.stringify({ok, declared: declared ?? null, computed}, null, 2) + '\n');
    if (!ok) process.exit(1);
    return;
  }

  if (parsed.command === 'validate') {
    const result = validateStateFile(project);
    if (!result.ok) fail(result.issues);
    const state = result.state;
    process.stdout.write(JSON.stringify({ok: true, digest: state.digest.value, revision: state.revision,
      records: state.records.length, evidence: state.evidence.length, links: state.links.length, conflicts: state.conflicts.length}, null, 2) + '\n');
    return;
  }

  const state = readState(project);
  const stateName = resolve(project);
  const taskId = one(parsed, 'task-id') ?? (parsed.command === 'export-task' ? 'task' : parsed.command === 'export-evidence' ? 'evidence' : 'resume');
  const common = {statePath: stateName, taskId, maxBytes: 0, maxDisclosure: maxDisclosure(parsed, state)};

  if (parsed.command === 'export-resume') {
    common.maxBytes = byteLimit(parsed, 16384);
    const result = exportResume(state, {...common, records: all(parsed, 'record')});
    if (!result.ok) fail(result.issues);
    const handoffIssues = validateHandoff(result.handoff, state, loadSchemas());
    if (handoffIssues.length) fail(handoffIssues);
    output(parsed, project, result.handoff);
    return;
  }

  if (parsed.command === 'export-task') {
    common.maxBytes = byteLimit(parsed, 32768);
    const result = exportTask(state, {...common, records: all(parsed, 'record')});
    if (!result.ok) fail(result.issues);
    const handoffIssues = validateHandoff(result.handoff, state, loadSchemas());
    if (handoffIssues.length) fail(handoffIssues);
    output(parsed, project, result.handoff);
    return;
  }

  common.maxBytes = byteLimit(parsed, 16384);
  const result = exportEvidence(state, {...common, evidence: all(parsed, 'evidence')});
  if (!result.ok) fail(result.issues);
  const handoffIssues = validateHandoff(result.handoff, state, loadSchemas());
  if (handoffIssues.length) fail(handoffIssues);
  output(parsed, project, result.handoff);
}

try {
  main();
} catch (error) {
  fail([{code: 'CLI_ERROR', path: '$', message: error instanceof Error ? error.message : 'unknown error'}]);
}
