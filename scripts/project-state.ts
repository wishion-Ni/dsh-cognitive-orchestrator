#!/usr/bin/env node
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeUtf8Strict, parseJsonStrict} from '../src/project-state/json.ts';
import {canonicalize} from '../src/project-state/jcs.ts';
import {digestOf, validateHandoff, validateStateFile} from '../src/project-state/validator.ts';
import {loadSchemas} from '../src/project-state/schema.ts';
import {exportEvidence, exportResume, exportTask} from '../src/project-state/exporter.ts';

type Parsed = {command: string; positional: string[]; options: Map<string, string[]>};

const usage = `Usage:
  project-state validate <state.json>
  project-state verify-digest <state.json>
  project-state export-resume <state.json> [--record <id> ...] [--out <file>] [--max-bytes N] [--max-disclosure LEVEL] [--task-id ID]
  project-state export-task <state.json> --record <id> [--record <id> ...] [--out <file>] [--max-bytes N] [--max-disclosure LEVEL] [--task-id ID]
  project-state export-evidence <state.json> --evidence <id> [--evidence <id> ...] [--out <file>] [--max-bytes N] [--max-disclosure LEVEL] [--task-id ID]

Commands are read-only except an explicit new --out file; existing files are never overwritten.
No network, provider, credential, ledger, or telemetry access is performed.`;

function parseArgs(argv: string[]): Parsed {
  const command = argv[0] ?? '';
  const positional: string[] = [];
  const options = new Map<string, string[]>();
  for (let index = 1; index < argv.length; index++) {
    const token = argv[index];
    if (!token.startsWith('--')) { positional.push(token); continue; }
    const name = token.slice(2);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error('missing value for --' + name);
    const list = options.get(name) ?? [];
    list.push(value);
    options.set(name, list);
    index++;
  }
  return {command, positional, options};
}

function one(parsed: Parsed, name: string): string | undefined {
  return parsed.options.get(name)?.at(-1);
}
function all(parsed: Parsed, name: string): string[] {
  return parsed.options.get(name) ?? [];
}

function fail(issues: {code: string; path: string; message: string}[]): never {
  process.stderr.write(JSON.stringify({ok: false, errors: issues}, null, 2) + '\n');
  process.exit(1);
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
  const statePath = parsed.positional[0];
  if (!statePath) throw new Error('state file is required');
  if (!['validate', 'verify-digest', 'export-resume', 'export-task', 'export-evidence'].includes(parsed.command))
    throw new Error('unknown command: ' + parsed.command);

  if (parsed.command === 'verify-digest') {
    const text = decodeUtf8Strict(readFileSync(statePath));
    const state = parseJsonStrict(text) as any;
    const computed = digestOf(state);
    const declared = state?.digest?.value;
    const ok = typeof declared === 'string' && declared === computed;
    process.stdout.write(JSON.stringify({ok, declared: declared ?? null, computed}, null, 2) + '\n');
    if (!ok) process.exit(1);
    return;
  }

  if (parsed.command === 'validate') {
    const result = validateStateFile(statePath);
    if (!result.ok) fail(result.issues);
    const state = result.state;
    process.stdout.write(JSON.stringify({ok: true, digest: state.digest.value, revision: state.revision,
      records: state.records.length, evidence: state.evidence.length, links: state.links.length, conflicts: state.conflicts.length}, null, 2) + '\n');
    return;
  }

  const state = readState(statePath);
  const stateName = resolve(statePath);
  const taskId = one(parsed, 'task-id') ?? (parsed.command === 'export-task' ? 'task' : parsed.command === 'export-evidence' ? 'evidence' : 'resume');
  const common = {statePath: stateName, taskId, maxBytes: 0, maxDisclosure: maxDisclosure(parsed, state)};

  if (parsed.command === 'export-resume') {
    common.maxBytes = byteLimit(parsed, 16384);
    const result = exportResume(state, {...common, records: all(parsed, 'record')});
    if (!result.ok) fail(result.issues);
    const handoffIssues = validateHandoff(result.handoff, state, loadSchemas());
    if (handoffIssues.length) fail(handoffIssues);
    output(parsed, statePath, result.handoff);
    return;
  }

  if (parsed.command === 'export-task') {
    common.maxBytes = byteLimit(parsed, 32768);
    const result = exportTask(state, {...common, records: all(parsed, 'record')});
    if (!result.ok) fail(result.issues);
    const handoffIssues = validateHandoff(result.handoff, state, loadSchemas());
    if (handoffIssues.length) fail(handoffIssues);
    output(parsed, statePath, result.handoff);
    return;
  }

  common.maxBytes = byteLimit(parsed, 16384);
  const result = exportEvidence(state, {...common, evidence: all(parsed, 'evidence')});
  if (!result.ok) fail(result.issues);
  const handoffIssues = validateHandoff(result.handoff, state, loadSchemas());
  if (handoffIssues.length) fail(handoffIssues);
  output(parsed, statePath, result.handoff);
}

try {
  main();
} catch (error) {
  fail([{code: 'CLI_ERROR', path: '$', message: error instanceof Error ? error.message : 'unknown error'}]);
}
