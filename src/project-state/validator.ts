import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {canonicalize} from './jcs.ts';
import {decodeUtf8Strict, parseJsonStrict, JsonSyntaxError} from './json.ts';
import {loadSchemas, validateSchemaValue, type ValidationIssue} from './schema.ts';

export type ValidationResult = {
  ok: boolean;
  issues: ValidationIssue[];
  state?: any;
  digest?: string;
};

const severity = (issue: ValidationIssue): ValidationIssue => issue;

const rank: Record<string, number> = {public: 0, internal: 1, private: 2, restricted: 3};

export const disclosureRank = (value: string): number => rank[value] ?? 99;

const recordKind = (state: any, id: string): string | undefined =>
  state.records.find((record: any) => record.id === id)?.kind;

const recordOf = (state: any, id: string): any | undefined =>
  state.records.find((record: any) => record.id === id);

const evidenceIdsFor = (state: any, id: string): string[] => {
  const result = new Set<string>();
  for (const link of state.links) {
    if (link.from === id && typeof link.to === 'string' && link.to.startsWith('EV-') &&
      ['derived_from', 'references', 'reproduces'].includes(link.relation)) result.add(link.to);
    if (link.to === id && typeof link.from === 'string' && link.from.startsWith('EV-') &&
      ['supports', 'contradicts', 'constrains'].includes(link.relation)) result.add(link.from);
  }
  return [...result];
};

const hasRelation = (state: any, id: string, relation: string, direction: 'in' | 'out'): boolean =>
  state.links.some((link: any) => direction === 'in'
    ? link.to === id && link.relation === relation
    : link.from === id && link.relation === relation);

function push(issues: ValidationIssue[], code: string, path: string, message: string): void {
  issues.push(severity({code, path, message}));
}

function checkCycles(edges: Map<string, string[]>, issues: ValidationIssue[], label: string, code: string): void {
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (node: string): void => {
    if (done.has(node)) return;
    if (visiting.has(node)) {
      push(issues, code, '$.links', label + ' cycle at ' + node);
      return;
    }
    visiting.add(node);
    for (const next of edges.get(node) ?? []) visit(next);
    visiting.delete(node);
    done.add(node);
  };
  for (const node of edges.keys()) visit(node);
}

export function validateProjectState(value: any, schemas = loadSchemas()): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    push(issues, 'STATE_NOT_OBJECT', '$', 'state must be an object');
    return issues;
  }

  validateSchemaValue(value, schemas.project, schemas.project, schemas, '$', issues);
  if (!Array.isArray(value.records) || !Array.isArray(value.evidence) || !Array.isArray(value.links) || !Array.isArray(value.conflicts))
    return issues;

  const ids = new Map<string, string>();
  const addId = (id: unknown, path: string): void => {
    if (typeof id !== 'string') return;
    if (ids.has(id)) push(issues, 'DUPLICATE_ID', path, 'duplicate id: ' + id);
    else ids.set(id, path);
  };
  value.records.forEach((record: any, index: number) => addId(record?.id, '$.records[' + index + '].id'));
  value.evidence.forEach((evidence: any, index: number) => addId(evidence?.id, '$.evidence[' + index + '].id'));
  value.links.forEach((link: any, index: number) => addId(link?.id, '$.links[' + index + '].id'));
  value.conflicts.forEach((conflict: any, index: number) => addId(conflict?.id, '$.conflicts[' + index + '].id'));

  const recordById = new Map(value.records.map((record: any) => [record.id, record]));
  const evidenceById = new Map(value.evidence.map((evidence: any) => [evidence.id, evidence]));

  // Identity, timestamps, revision.
  if (!Number.isSafeInteger(value.revision) || value.revision < 1)
    push(issues, 'INVALID_REVISION', '$.revision', 'revision must be a positive safe integer');
  const projectCreated = Date.parse(value.project?.createdAt);
  const updated = Date.parse(value.updatedAt);
  if (Number.isFinite(projectCreated) && Number.isFinite(updated) && updated < projectCreated)
    push(issues, 'INVALID_TIMESTAMP', '$.updatedAt', 'state updatedAt precedes project creation');

  for (const [index, record] of value.records.entries()) {
    const path = '$.records[' + index + ']';
    if (!record || typeof record !== 'object') continue;
    const created = Date.parse(record.createdAt);
    const recordUpdated = Date.parse(record.updatedAt);
    if (Number.isFinite(created) && Number.isFinite(recordUpdated) && recordUpdated < created)
      push(issues, 'INVALID_TIMESTAMP', path + '.updatedAt', 'record updatedAt precedes createdAt');
    if (record.review?.at) {
      const reviewed = Date.parse(record.review.at);
      if (Number.isFinite(reviewed) && Number.isFinite(recordUpdated) && reviewed > recordUpdated)
        push(issues, 'INVALID_TIMESTAMP', path + '.review.at', 'review time is after record updatedAt');
      if (Number.isFinite(reviewed) && Number.isFinite(created) && reviewed < created)
        push(issues, 'INVALID_TIMESTAMP', path + '.review.at', 'review time precedes record createdAt');
    }
    if (record.review?.evidenceId && !evidenceById.has(record.review.evidenceId))
      push(issues, 'REVIEW_EVIDENCE_MISSING', path + '.review.evidenceId', 'review evidence reference is dangling');
    if (record.epistemicStatus === 'verified') {
      if (record.kind === 'proposition') {
        if (record.review?.status !== 'reviewed' || record.review?.kind !== 'human' || record.review?.attestation !== 'evidence_backed')
          push(issues, 'UNSUPPORTED_VERIFICATION', path + '.review', 'a verified proposition needs evidence-backed human review');
      } else if (!['observation', 'calculation', 'method'].includes(record.kind)) {
        push(issues, 'UNSUPPORTED_VERIFICATION', path + '.epistemicStatus', 'verified is not allowed for kind ' + record.kind);
      } else if (record.review?.status !== 'reviewed' || !['deterministic', 'human'].includes(record.review?.kind)) {
        push(issues, 'UNSUPPORTED_VERIFICATION', path + '.review', 'verified empirical record needs deterministic or human review');
      }
      if (['observation', 'calculation'].includes(record.kind) && !record.conditions?.text)
        push(issues, 'MISSING_CONDITIONS', path + '.conditions', 'verified observation/calculation needs explicit conditions');
      const derivedFromRecord = value.links.some((link: any) => link.from === record.id && link.relation === 'derived_from' && recordById.has(link.to));
      if (record.kind === 'observation' && evidenceIdsFor(value, record.id).length === 0)
        push(issues, 'MISSING_EVIDENCE', path, 'verified observation needs an evidence reference');
      if (record.kind === 'calculation' && evidenceIdsFor(value, record.id).length === 0 && !derivedFromRecord)
        push(issues, 'MISSING_EVIDENCE', path, 'verified calculation needs an evidence reference or a derived_from record');
    }
    if (record.epistemicStatus === 'not_applicable' && !['objective', 'decision', 'task', 'next_action'].includes(record.kind))
      push(issues, 'INVALID_EPISTEMIC_STATUS', path + '.epistemicStatus', 'not_applicable is reserved for workflow records');
    if (['objective', 'decision', 'task', 'next_action'].includes(record.kind) && record.epistemicStatus !== 'not_applicable')
      push(issues, 'INVALID_EPISTEMIC_STATUS', path + '.epistemicStatus', 'workflow record must use not_applicable');
    if (record.epistemicStatus === 'refuted' && !['hypothesis', 'proposition'].includes(record.kind))
      push(issues, 'INVALID_EPISTEMIC_STATUS', path + '.epistemicStatus', 'refuted is reserved for hypothesis/proposition');
    if (record.epistemicStatus === 'refuted' && !hasRelation(value, record.id, 'contradicts', 'in'))
      push(issues, 'MISSING_REFUTATION', path, 'refuted record needs an incoming contradicts relation');
    if (record.epistemicStatus === 'contested') {
      const inConflict = value.conflicts.some((conflict: any) => conflict.recordIds?.includes(record.id));
      const hasSupport = hasRelation(value, record.id, 'supports', 'in') || hasRelation(value, record.id, 'supports', 'out');
      const hasContradiction = hasRelation(value, record.id, 'contradicts', 'in') || hasRelation(value, record.id, 'contradicts', 'out');
      if (!inConflict && !(hasSupport && hasContradiction))
        push(issues, 'CONTESTED_WITHOUT_CONFLICT', path, 'contested record needs a conflict or both supporting and contradicting relations');
    }
    if (['supported', 'verified'].includes(record.epistemicStatus) && record.kind !== 'question' && record.kind !== 'method') {
      const derivedFromRecord = value.links.some((link: any) => link.from === record.id && link.relation === 'derived_from' && recordById.has(link.to));
      if (evidenceIdsFor(value, record.id).length === 0 && !derivedFromRecord)
        push(issues, 'MISSING_EVIDENCE', path, 'supported/verified scientific record needs an evidence or derived_from reference');
    }
  }

  // Link contract.
  const relationContract: Record<string, (from: any, to: any) => string | null> = {
    supports: (from, to) => to && to.kind ? null : 'target must be a record',
    contradicts: (from, to) => to && to.kind ? null : 'target must be a record',
    constrains: (from, to) => to && to.kind ? null : 'target must be a record',
    derived_from: (from, to) => from && from.kind ? null : 'source must be a record',
    supersedes: (from, to) => from && to && from.kind && to.kind ? null : 'source and target must be records',
    addresses: (from, to) => from && from.kind && to && to.kind === 'question' ? null : 'source must be a record and target a question',
    depends_on: (from, to) => from && ['task', 'next_action'].includes(from.kind) && to && to.kind === 'task' ? null : 'source must be task/next_action and target a task',
    reproduces: (from, to) => from && from.kind === 'calculation' && to && ['calculation', 'observation'].includes(to.kind) ? null : 'source must be a calculation and target a calculation/observation',
    references: (from, to) => to && to.kind ? null : 'target must be a record',
    uses_method: (from, to) => from && ['observation', 'hypothesis', 'calculation'].includes(from.kind) && to && to.kind === 'method' ? null : 'source must be observation/hypothesis/calculation and target a method',
  };
  const supersedesTargets = new Map<string, number>();
  for (const [index, link] of value.links.entries()) {
    const path = '$.links[' + index + ']';
    const fromRecord = recordById.get(link.from);
    const toRecord = recordById.get(link.to);
    const fromEvidence = evidenceById.get(link.from);
    const toEvidence = evidenceById.get(link.to);
    if (!fromRecord && !fromEvidence) push(issues, 'DANGLING_REFERENCE', path + '.from', 'unknown source id: ' + link.from);
    if (!toRecord && !toEvidence) push(issues, 'DANGLING_REFERENCE', path + '.to', 'unknown target id: ' + link.to);
    const check = relationContract[link.relation];
    if (check) {
      if (['supports', 'contradicts', 'constrains', 'references'].includes(link.relation) && fromEvidence) {
        if (!toRecord) push(issues, 'INVALID_RELATION_ENDPOINT', path, 'evidence relation must target a record');
      } else if (fromRecord || fromEvidence) {
        const error = check(fromRecord, toRecord);
        if (error) push(issues, 'INVALID_RELATION_ENDPOINT', path, error);
      }
    } else {
      push(issues, 'INVALID_RELATION', path + '.relation', 'unknown relation');
    }
    if (link.relation === 'supersedes') {
      if (!toRecord || !fromRecord) push(issues, 'INVALID_SUPERSESSION', path, 'supersedes needs record endpoints');
      else {
        supersedesTargets.set(link.to, (supersedesTargets.get(link.to) ?? 0) + 1);
        if (toRecord.lifecycle !== 'superseded')
          push(issues, 'INVALID_SUPERSESSION', path, 'superseded target must have lifecycle superseded');
      }
    }
    if (link.relation === 'contradicts') {
      const target = toRecord;
      if (target && ['supported', 'verified', 'contested'].includes(target.epistemicStatus)) {
        const covered = value.conflicts.some((conflict: any) => conflict.recordIds?.includes(target.id) || conflict.recordIds?.includes(link.from));
        if (!covered) push(issues, 'UNDECLARED_CONFLICT', path, 'contradiction against supported/verified record needs an explicit conflict');
      }
    }
  }

  for (const [index, conflict] of value.conflicts.entries()) {
    const path = '$.conflicts[' + index + ']';
    if (!Array.isArray(conflict.recordIds)) continue;
    for (const id of conflict.recordIds) if (!recordById.has(id)) push(issues, 'DANGLING_REFERENCE', path + '.recordIds', 'unknown record: ' + id);
    for (const id of conflict.evidenceIds ?? []) if (!evidenceById.has(id)) push(issues, 'DANGLING_REFERENCE', path + '.evidenceIds', 'unknown evidence: ' + id);
    const contradicts = value.links.some((link: any) => link.relation === 'contradicts' &&
      conflict.recordIds.includes(link.from) && conflict.recordIds.includes(link.to) ||
      link.relation === 'contradicts' && conflict.recordIds.includes(link.to) && evidenceById.has(link.from));
    if (!contradicts) push(issues, 'CONFLICT_WITHOUT_CONTRADICTION', path, 'conflict must be backed by a contradicts relation');
  }

  // Supersession cardinality and cycles.
  for (const [id, count] of supersedesTargets) {
    if (count !== 1) push(issues, 'INVALID_SUPERSESSION', '$.links', 'record ' + id + ' has ' + count + ' incoming supersedes relations');
  }
  for (const record of value.records) {
    if (record.lifecycle === 'superseded' && !supersedesTargets.has(record.id))
      push(issues, 'INVALID_SUPERSESSION', '$.records', 'superseded record ' + record.id + ' has no incoming supersedes relation');
  }
  const supersedesEdges = new Map<string, string[]>();
  for (const link of value.links) {
    if (link.relation !== 'supersedes') continue;
    const list = supersedesEdges.get(link.from) ?? [];
    list.push(link.to);
    supersedesEdges.set(link.from, list);
  }
  checkCycles(supersedesEdges, issues, 'supersession', 'SUPERSESSION_CYCLE');

  // Task/next-action dependency cycles.
  const dependencyEdges = new Map<string, string[]>();
  for (const link of value.links) {
    if (link.relation !== 'depends_on') continue;
    const list = dependencyEdges.get(link.from) ?? [];
    list.push(link.to);
    dependencyEdges.set(link.from, list);
  }
  checkCycles(dependencyEdges, issues, 'dependency', 'DEPENDENCY_CYCLE');

  // Digest.
  if (value.digest?.algorithm !== 'sha256' || value.digest?.canonicalization !== 'rfc8785' || value.digest?.scope !== 'state-excluding-digest')
    push(issues, 'INVALID_DIGEST_DECLARATION', '$.digest', 'digest declaration is not supported');
  else {
    try {
      const clone = JSON.parse(JSON.stringify(value));
      delete clone.digest;
      const digest = createHash('sha256').update(canonicalize(clone), 'utf8').digest('hex');
      if (digest !== value.digest.value) push(issues, 'DIGEST_MISMATCH', '$.digest.value', 'canonical digest does not match');
    } catch (error) {
      push(issues, 'DIGEST_CANONICALIZATION', '$.digest', error instanceof Error ? error.message : 'canonicalization failed');
    }
  }

  return issues;
}

export function validateStateFile(path: string, schemas = loadSchemas()): ValidationResult {
  let text: string;
  try {
    text = decodeUtf8Strict(readFileSync(path));
  } catch (error) {
    return {ok: false, issues: [{code: 'FILE_READ', path: '$', message: error instanceof Error ? error.message : 'read failed'}]};
  }
  let state: any;
  try {
    state = parseJsonStrict(text) as any;
  } catch (error) {
    const issue = error instanceof JsonSyntaxError
      ? {code: error.code, path: '$', message: error.message + ' at offset ' + error.offset}
      : {code: 'INVALID_JSON', path: '$', message: error instanceof Error ? error.message : 'parse failed'};
    return {ok: false, issues: [issue]};
  }
  const issues = validateProjectState(state, schemas);
  return {ok: issues.length === 0, issues, state};
}

export function digestOf(state: any): string {
  const clone = JSON.parse(JSON.stringify(state));
  delete clone.digest;
  return createHash('sha256').update(canonicalize(clone), 'utf8').digest('hex');
}

export function validateHandoff(value: any, state: any, schemas = loadSchemas()): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  validateSchemaValue(value, schemas.handoff, schemas.handoff, schemas, '$', issues);
  if (!value || typeof value !== 'object') return issues;
  if (state) {
    if (value.stateRef?.revision !== state.revision || value.stateRef?.sha256 !== state.digest?.value)
      push(issues, 'HANDOFF_STATE_MISMATCH', '$.stateRef', 'handoff does not bind the supplied state revision and digest');
    const recordIds = new Set(state.records.map((record: any) => record.id));
    const evidenceIds = new Set(state.evidence.map((item: any) => item.id));
    const conflictIds = new Set(state.conflicts.map((conflict: any) => conflict.id));
    for (const [index, entry] of (value.taskContext ?? []).entries()) {
      if (!recordIds.has(entry.id)) push(issues, 'HANDOFF_DANGLING_RECORD', '$.taskContext[' + index + '].id', 'unknown record: ' + entry.id);
    }
    for (const [index, entry] of (value.evidenceRefs ?? []).entries()) {
      if (!evidenceIds.has(entry.id)) push(issues, 'HANDOFF_DANGLING_EVIDENCE', '$.evidenceRefs[' + index + '].id', 'unknown evidence: ' + entry.id);
    }
    for (const id of value.resumeCore?.evidenceIds ?? []) if (!evidenceIds.has(id)) push(issues, 'HANDOFF_DANGLING_EVIDENCE', '$.resumeCore.evidenceIds', 'unknown evidence: ' + id);
    for (const id of value.resumeCore?.conflictIds ?? []) if (!conflictIds.has(id)) push(issues, 'HANDOFF_DANGLING_CONFLICT', '$.resumeCore.conflictIds', 'unknown conflict: ' + id);
    if (disclosureRank(value.maxDisclosure) > disclosureRank(state.project.disclosure))
      push(issues, 'HANDOFF_DISCLOSURE_ESCALATION', '$.maxDisclosure', 'handoff disclosure exceeds project disclosure');
  }
  return issues;
}
