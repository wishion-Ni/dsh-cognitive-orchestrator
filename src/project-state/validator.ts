import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {canonicalize} from './jcs.ts';
import {decodeUtf8Strict, parseJsonStrict, JsonSyntaxError} from './json.ts';
import {loadSchemas, validateSchemaValue, type ValidationIssue} from './schema.ts';
import {buildProjection, evidenceIdsForProjection, recordView, resumeCoreOf} from './exporter.ts';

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

const supportingEvidenceIds = (state: any, id: string): string[] => {
  const result: string[] = [];
  for (const link of state.links) {
    if (link.to === id && link.relation === 'supports' && typeof link.from === 'string' && link.from.startsWith('EV-'))
      result.push(link.from);
  }
  return result;
};

const grounded = (state: any, id: string, visiting = new Set<string>()): boolean => {
  if (visiting.has(id)) return false;
  if (supportingEvidenceIds(state, id).length > 0) return true;
  const record = state.records.find((entry: any) => entry.id === id);
  if (!record || !['supported', 'verified'].includes(record.epistemicStatus) || !['active', 'superseded'].includes(record.lifecycle)) return false;
  visiting.add(id);
  try {
    for (const link of state.links) {
      if (link.from !== id) continue;
      if (!['derived_from', 'reproduces'].includes(link.relation)) continue;
      if (typeof link.to === 'string' && link.to.startsWith('EV-')) {
        if (state.evidence.some((item: any) => item.id === link.to)) return true;
        continue;
      }
      if (grounded(state, link.to, visiting)) return true;
    }
    return false;
  } finally {
    visiting.delete(id);
  }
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
  if (issues.some(issue => issue.code.startsWith('SCHEMA_'))) return issues;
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
    if (record.review?.attestation === 'evidence_backed') {
      const reviewEvidence = evidenceById.get(record.review.evidenceId);
      if (!reviewEvidence) {
        push(issues, 'REVIEW_EVIDENCE_MISSING', path + '.review.evidenceId', 'evidence-backed review needs an evidence reference');
      } else {
        if (reviewEvidence.integrity?.status !== 'sha256')
          push(issues, 'REVIEW_EVIDENCE_UNVERIFIED', path + '.review.evidenceId', 'evidence-backed review needs a hashed evidence reference');
        const related = value.links.some((link: any) => link.from === reviewEvidence.id && link.to === record.id &&
          ['supports', 'references'].includes(link.relation));
        if (!related) push(issues, 'REVIEW_EVIDENCE_UNRELATED', path + '.review.evidenceId', 'review evidence is not bound to this record');
        const captured = Date.parse(reviewEvidence.capturedAt);
        const reviewed = Date.parse(record.review.at ?? '');
        if (Number.isFinite(captured) && Number.isFinite(reviewed) && captured > reviewed)
          push(issues, 'REVIEW_EVIDENCE_ORDER', path + '.review.evidenceId', 'review evidence postdates the review');
      }
    }
    if (record.epistemicStatus === 'verified') {
      if (record.kind === 'proposition') {
        if (record.review?.status !== 'reviewed' || record.review?.kind !== 'human' || record.review?.attestation !== 'evidence_backed')
          push(issues, 'UNSUPPORTED_VERIFICATION', path + '.review', 'a verified proposition needs evidence-backed human review');
        if (!grounded(value, record.id))
          push(issues, 'UNGROUNDED_VERIFICATION', path, 'a verified proposition needs a grounded supporting or derived_from path');
      } else if (record.kind === 'observation') {
        if (record.review?.status !== 'reviewed' || !['deterministic', 'human'].includes(record.review?.kind) ||
          (record.review?.kind === 'human' && record.review?.attestation !== 'evidence_backed'))
          push(issues, 'UNSUPPORTED_VERIFICATION', path + '.review', 'verified observation needs deterministic or evidence-backed human review');
        if (!record.conditions?.text) push(issues, 'MISSING_CONDITIONS', path + '.conditions', 'verified observation needs explicit conditions');
        if (supportingEvidenceIds(value, record.id).length === 0)
          push(issues, 'MISSING_EVIDENCE', path, 'verified observation needs supporting evidence');
      } else if (record.kind === 'calculation') {
        if (record.review?.status !== 'reviewed' || !['deterministic', 'human'].includes(record.review?.kind) ||
          (record.review?.kind === 'human' && record.review?.attestation !== 'evidence_backed'))
          push(issues, 'UNSUPPORTED_VERIFICATION', path + '.review', 'verified calculation needs deterministic or evidence-backed human review');
        if (!record.conditions?.text) push(issues, 'MISSING_CONDITIONS', path + '.conditions', 'verified calculation needs explicit conditions');
        if (!grounded(value, record.id))
          push(issues, 'UNGROUNDED_VERIFICATION', path, 'verified calculation needs supporting evidence or a grounded derived_from path');
      } else if (record.kind === 'method') {
        if (record.review?.status !== 'reviewed' || record.review?.kind !== 'human' || record.review?.attestation !== 'evidence_backed')
          push(issues, 'UNSUPPORTED_VERIFICATION', path + '.review', 'verified method needs evidence-backed human review');
      } else {
        push(issues, 'UNSUPPORTED_VERIFICATION', path + '.epistemicStatus', 'verified is not allowed for kind ' + record.kind);
      }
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
      const inConflict = value.conflicts.some((conflict: any) => conflict.status === 'open' && conflict.recordIds?.includes(record.id));
      const hasSupport = hasRelation(value, record.id, 'supports', 'in') || hasRelation(value, record.id, 'supports', 'out');
      const hasContradiction = hasRelation(value, record.id, 'contradicts', 'in') || hasRelation(value, record.id, 'contradicts', 'out');
      if (!inConflict && !(hasSupport && hasContradiction))
        push(issues, 'CONTESTED_WITHOUT_CONFLICT', path, 'contested record needs an open conflict or both supporting and contradicting relations');
    }
    if (record.lifecycle === 'retracted' && (record.review?.status !== 'reviewed' || !record.review?.notes))
      push(issues, 'RETRACTION_WITHOUT_REVIEW', path, 'retracted record needs a reviewed note');
    if (['supported', 'verified'].includes(record.epistemicStatus) && record.kind !== 'question' && record.kind !== 'method') {
      if (!grounded(value, record.id))
        push(issues, 'UNGROUNDED_CLAIM', path, 'supported/verified record needs supporting evidence or a grounded derived_from path');
    }
  }

  const activeObjectives = value.records.filter((record: any) => record.kind === 'objective' && record.lifecycle === 'active' && record.details?.status === 'active');
  if (activeObjectives.length !== 1)
    push(issues, 'OBJECTIVE_INVARIANT', '$.records', 'exactly one active objective is required');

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
        const covered = value.conflicts.some((conflict: any) => {
          const recordCovered = conflict.recordIds?.includes(target.id) && conflict.recordIds?.includes(link.from);
          const evidenceCovered = conflict.recordIds?.includes(target.id) && conflict.evidenceIds?.includes(link.from);
          return recordCovered || evidenceCovered;
        });
        if (!covered) push(issues, 'UNDECLARED_CONFLICT', path, 'contradiction against supported/verified record needs a conflict covering both endpoints');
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
    if (conflict.status === 'resolved') {
      for (const id of conflict.recordIds) {
        const member = recordById.get(id);
        if (member?.epistemicStatus === 'contested')
          push(issues, 'CONFLICT_STATE_MISMATCH', path, 'resolved conflict cannot leave member ' + id + ' contested');
      }
    }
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
  if (issues.some(issue => issue.code.startsWith('SCHEMA_'))) return issues;
  if (!value || typeof value !== 'object') return issues;
  if (!state) return issues;

  const same = (a: any, b: any): boolean => {
    try { return canonicalize(a) === canonicalize(b); } catch { return false; }
  };
  const mode = value.exportMode;
  const maxDisclosure = state.project.disclosure;
  let projection: any = null;
  if (mode === 'resume') projection = buildProjection(state, 'resume', maxDisclosure);
  else if (mode === 'task') projection = buildProjection(state, 'task', maxDisclosure, (value.taskContext ?? []).map((entry: any) => entry.id));
  else if (mode === 'evidence') projection = buildProjection(state, 'evidence', maxDisclosure, [], (value.evidenceRequests ?? []).map((entry: any) => entry.evidenceId));
  else if (mode === 'delta') {
    if (value.kind !== 'state_delta') push(issues, 'HANDOFF_KIND_MISMATCH', '$.kind', 'delta export must use kind state_delta');
    if (value.stateRef?.revision !== state.revision || value.stateRef?.sha256 !== state.digest?.value)
      push(issues, 'HANDOFF_STATE_MISMATCH', '$.stateRef', 'handoff does not bind the supplied state');
    if (value.target?.revision !== value.stateRef?.revision || value.target?.sha256 !== value.stateRef?.sha256)
      push(issues, 'HANDOFF_TARGET_MISMATCH', '$.target', 'delta target must equal stateRef');
    if (!value.base || !value.target || !value.delta)
      push(issues, 'HANDOFF_DELTA_INCOMPLETE', '$', 'delta needs base, target and delta');
    else {
      if (value.base.revision >= value.target.revision)
        push(issues, 'HANDOFF_BASE_ORDER', '$.base', 'base revision must be older than target');
      if (!same(value.delta.base, value.base) || !same(value.delta.target, value.target))
        push(issues, 'HANDOFF_DELTA_BINDING', '$.delta', 'delta base/target do not match the handoff');
    }
    return issues;
  } else {
    return issues;
  }

  if (value.projectId !== state.project.id) push(issues, 'HANDOFF_PROJECT_MISMATCH', '$.projectId', 'project id does not match');
  if (value.maxDisclosure !== maxDisclosure) push(issues, 'HANDOFF_DISCLOSURE_MISMATCH', '$.maxDisclosure', 'disclosure declaration changed');
  if (value.stateRef?.path !== 'project-state.json' || value.stateRef?.revision !== state.revision || value.stateRef?.sha256 !== state.digest?.value)
    push(issues, 'HANDOFF_STATE_MISMATCH', '$.stateRef', 'verification reference does not bind the supplied state');
  if (value.exportMode === 'resume' && value.kind !== 'resume_capsule') push(issues, 'HANDOFF_KIND_MISMATCH', '$.kind', 'resume export must use resume_capsule');
  if (value.exportMode === 'task' && value.kind !== 'resume_capsule') push(issues, 'HANDOFF_KIND_MISMATCH', '$.kind', 'task export must use resume_capsule');
  if (value.exportMode === 'evidence' && value.kind !== 'evidence_request') push(issues, 'HANDOFF_KIND_MISMATCH', '$.kind', 'evidence export must use evidence_request');
  if (value.exportMode !== 'evidence' && value.kind === 'evidence_request') push(issues, 'HANDOFF_KIND_MISMATCH', '$.kind', 'evidence_request requires exportMode evidence');

  const expectedRecords = projection.records.map((record: any) => recordView(record, projection));
  if (!same(value.taskContext, expectedRecords)) push(issues, 'HANDOFF_CONTENT_MISMATCH', '$.taskContext', 'record content, conditions, review or relation roles do not match the source projection');
  const expectedConflicts = projection.conflicts.map((conflict: any) => ({id: conflict.id, summary: conflict.summary, status: conflict.status, disclosure: conflict.disclosure}));
  if (!same(value.conflicts, expectedConflicts)) push(issues, 'HANDOFF_CONFLICT_MISMATCH', '$.conflicts', 'conflict content does not match the source projection');

  if (value.exportMode !== 'evidence') {
    const expectedCore = resumeCoreOf(projection);
    if (!same(value.resumeCore, expectedCore)) push(issues, 'HANDOFF_RESUME_CORE_MISMATCH', '$.resumeCore', 'resume core IDs or summary do not match the source projection');
    const coreIds = Object.entries(value.resumeCore ?? {})
      .filter(([key]) => !['summary', 'evidenceIds', 'conflictIds'].includes(key))
      .flatMap(([, entries]: [string, any]) => Array.isArray(entries) ? entries : [])
      .filter((entry: any) => typeof entry === 'string');
    const contextIds = new Set((value.taskContext ?? []).map((entry: any) => entry.id));
    for (const id of coreIds) if (!contextIds.has(id)) push(issues, 'HANDOFF_CORE_NOT_IN_CONTEXT', '$.resumeCore', 'resume core id is not present in taskContext');
  }

  const expectedEvidenceIds = value.exportMode === 'evidence'
    ? (value.evidenceRequests ?? []).map((entry: any) => entry.evidenceId)
    : evidenceIdsForProjection(projection);
  const expectedEvidence = projection.evidence.filter((item: any) => expectedEvidenceIds.includes(item.id));
  const actualEvidence = value.evidenceRefs ?? [];
  for (const item of actualEvidence) {
    const expected = expectedEvidence.find((entry: any) => entry.id === item.id);
    if (!expected) push(issues, 'HANDOFF_EVIDENCE_EXTRA', '$.evidenceRefs', 'evidence is not in the expected projection: ' + item.id);
    else if (!same(item, expected)) push(issues, 'HANDOFF_EVIDENCE_MISMATCH', '$.evidenceRefs', 'evidence locator, integrity or disclosure changed: ' + item.id);
  }
  const actualIds = new Set(actualEvidence.map((item: any) => item.id));
  const missingEvidence = expectedEvidence.filter((item: any) => !actualIds.has(item.id));
  if (missingEvidence.length && value.exportMode === 'evidence')
    push(issues, 'HANDOFF_EVIDENCE_MISSING', '$.evidenceRefs', 'selected evidence is missing');
  if (missingEvidence.length && value.exportMode !== 'evidence' && !(value.omitted ?? []).some((entry: any) => entry.category === 'budget' || entry.category === 'disclosure'))
    push(issues, 'HANDOFF_EVIDENCE_MISSING', '$.evidenceRefs', 'optional evidence is missing without an omission declaration');

  if (value.completeness === 'complete' && (value.omitted ?? []).length > 0)
    push(issues, 'HANDOFF_COMPLETENESS_MISMATCH', '$.completeness', 'complete cannot carry omissions');
  if (value.completeness !== 'complete' && (value.omitted ?? []).length === 0)
    push(issues, 'HANDOFF_COMPLETENESS_MISMATCH', '$.completeness', 'non-complete needs an explicit omission');
  if (value.exportMode !== 'evidence' && (projection.optionalHidden.length > 0 || missingEvidence.length > 0) && value.completeness === 'complete')
    push(issues, 'HANDOFF_COMPLETENESS_MISMATCH', '$.completeness', 'hidden optional context must not report complete');

  const actualBytes = Buffer.byteLength(canonicalize(value), 'utf8');
  if (value.budget?.usedBytes !== actualBytes) push(issues, 'HANDOFF_BUDGET_MISMATCH', '$.budget.usedBytes', 'declared usedBytes does not equal canonical output bytes');
  if (value.budget?.maxBytes < actualBytes) push(issues, 'HANDOFF_BUDGET_EXCEEDED', '$.budget.maxBytes', 'canonical output exceeds declared budget');
  if (value.budget?.estimatedTokens !== Math.ceil(actualBytes / 4)) push(issues, 'HANDOFF_BUDGET_MISMATCH', '$.budget.estimatedTokens', 'estimatedTokens is not ceil(bytes/4)');

  const expectedObjective = projection.records.find((record: any) => record.kind === 'objective')?.statement;
  if (value.objective !== expectedObjective) push(issues, 'HANDOFF_OBJECTIVE_MISMATCH', '$.objective', 'objective changed or was reintroduced from unfiltered state');
  const expectedNext = projection.records.find((record: any) => record.kind === 'next_action')?.statement ?? 'Review the project state before proceeding.';
  if (value.nextStep !== expectedNext) push(issues, 'HANDOFF_NEXT_STEP_MISMATCH', '$.nextStep', 'next step changed or was reintroduced from unfiltered state');
  for (const entry of value.omitted ?? []) if (entry.category === 'disclosure' && entry.id !== undefined)
    push(issues, 'HANDOFF_DISCLOSURE_ID_LEAK', '$.omitted', 'disclosure omission must not carry an id');
  return issues;
}
