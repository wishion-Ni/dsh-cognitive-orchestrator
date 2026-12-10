import {basename} from 'node:path';
import {createHash} from 'node:crypto';
import {canonicalize, sha256Canonical} from './jcs.ts';
import type {ValidationIssue} from './schema.ts';

export type ExportMode = 'resume' | 'task' | 'evidence';

export type ExportOptions = {
  statePath: string;
  taskId: string;
  maxBytes: number;
  maxDisclosure?: string;
  records?: string[];
  evidence?: string[];
};

export type ExportResult =
  | {ok: true; handoff: any; bytes: number; completeness: string}
  | {ok: false; issues: ValidationIssue[]};

const rank: Record<string, number> = {public: 0, internal: 1, private: 2, restricted: 3};
export const disclosureRank = (value: string): number => rank[value] ?? 99;

const bytesOf = (value: any): number => Buffer.byteLength(canonicalize(value), 'utf8');
const id = (value: any): string => String(value?.id ?? '');

function fail(code: string, path: string, message: string): {ok: false; issues: ValidationIssue[]} {
  return {ok: false, issues: [{code, path, message}]};
}

function recordLinkEvidence(state: any, recordId: string): string[] {
  const result = new Set<string>();
  for (const link of state.links) {
    if (link.from === recordId && link.to?.startsWith?.('EV-') && ['derived_from', 'references', 'reproduces'].includes(link.relation)) result.add(link.to);
    if (link.to === recordId && link.from?.startsWith?.('EV-') && ['supports', 'contradicts', 'constrains'].includes(link.relation)) result.add(link.from);
  }
  return [...result];
}

function viewRecord(record: any, state: any, maxRank: number): any {
  return {
    id: record.id,
    kind: record.kind,
    statement: record.statement,
    epistemicStatus: record.epistemicStatus,
    lifecycle: record.lifecycle,
    reviewStatus: record.review?.status ?? 'unreviewed',
    scope: record.scope?.level ?? 'project',
    ...(record.kind === 'observation' ? {negativeResult: record.details?.polarity === 'negative'} : {}),
    ...(record.epistemicStatus === 'refuted' ? {refuted: true} : {}),
    ...(record.conditions?.text ? {conditions: record.conditions.text + (record.conditions.units ? ' [' + record.conditions.units + ']' : '')} : {}),
    evidenceIds: recordLinkEvidence(state, record.id).filter(evidenceId => {
      const item = state.evidence.find((entry: any) => entry.id === evidenceId);
      return !!item && disclosureRank(item.disclosure) <= maxRank;
    }),
    disclosure: record.disclosure,
  };
}

function conflictsFor(state: any, recordIds: string[]): any[] {
  return state.conflicts.filter((conflict: any) => conflict.recordIds.some((id: string) => recordIds.includes(id)));
}

function coreRecords(state: any): any[] {
  const active = (record: any): boolean => record.lifecycle === 'active';
  const objective = state.records.filter((record: any) => record.kind === 'objective' && record.details?.status === 'active');
  return [
    ...(objective.length ? [objective[0]] : state.records.filter((record: any) => record.kind === 'objective').slice(0, 1)),
    ...state.records.filter((record: any) => record.kind === 'question' && record.details?.status === 'open' && active(record)),
    ...state.records.filter((record: any) => ['hypothesis', 'proposition', 'assumption'].includes(record.kind) && active(record)),
    ...state.records.filter((record: any) => ['observation', 'calculation', 'method'].includes(record.kind) && active(record)),
    ...state.records.filter((record: any) => record.kind === 'decision' && active(record)),
    ...state.records.filter((record: any) => record.kind === 'task' && record.details?.workStatus === 'blocked' && active(record)),
    ...state.records.filter((record: any) => record.kind === 'next_action' && active(record)),
  ];
}

function chooseCoreIds(state: any, records: any[]): any {
  const ids = new Set(records.map(record => record.id));
  return {
    activeQuestionIds: records.filter(record => record.kind === 'question').map(record => record.id),
    activeHypothesisIds: records.filter(record => ['hypothesis', 'proposition'].includes(record.kind)).map(record => record.id),
    observationIds: records.filter(record => record.kind === 'observation').map(record => record.id),
    calculationIds: records.filter(record => record.kind === 'calculation').map(record => record.id),
    methodIds: records.filter(record => record.kind === 'method').map(record => record.id),
    constraintIds: records.filter(record => record.kind === 'assumption').map(record => record.id),
    decisionIds: records.filter(record => record.kind === 'decision').map(record => record.id),
    blockerIds: records.filter(record => record.kind === 'task').map(record => record.id),
    nextActionIds: records.filter(record => record.kind === 'next_action').map(record => record.id),
    conflictIds: state.conflicts.filter((conflict: any) => conflict.status === 'open' && conflict.recordIds.some((id: string) => ids.has(id))).map((conflict: any) => conflict.id),
  };
}

function summaryOf(state: any, records: any[]): string {
  const objective = records.find(record => record.kind === 'objective');
  const questions = records.filter(record => record.kind === 'question').length;
  const hypotheses = records.filter(record => record.kind === 'hypothesis').length;
  const blocked = records.filter(record => record.kind === 'task').length;
  const conflicts = state.conflicts.filter((conflict: any) => conflict.status === 'open').length;
  return (objective?.statement ?? 'Project state summary') +
    ' Active questions: ' + questions + '; hypotheses: ' + hypotheses + '; blocked tasks: ' + blocked + '; open conflicts: ' + conflicts + '.';
}

function buildBase(state: any, options: ExportOptions, kind: 'resume_capsule' | 'evidence_request', records: any[], evidence: any[], conflicts: any[]): any {
  const ids = chooseCoreIds(state, records);
  const maxRank = disclosureRank(options.maxDisclosure ?? state.project.disclosure);
  const evidenceIds = [...new Set([...records.flatMap(record => recordLinkEvidence(state, record.id)), ...conflicts.flatMap(conflict => conflict.evidenceIds ?? [])])]
    .filter((evidenceId: string) => {
      const item = state.evidence.find((entry: any) => entry.id === evidenceId);
      return !!item && disclosureRank(item.disclosure) <= maxRank;
    });
  const base: any = {
    schemaVersion: '1.0.0',
    handoffId: 'HO-' + sha256Canonical({kind, state: state.digest.value, taskId: options.taskId, records: records.map(id)}).slice(0, 16),
    kind,
    projectId: state.project.id,
    taskId: options.taskId,
    objective: records.find(record => record.kind === 'objective')?.statement ?? 'Resume the project.',
    createdAt: state.updatedAt,
    author: {kind: 'tool', actor: 'dco-project-state-exporter'},
    review: {status: 'unreviewed', kind: 'none', attestation: 'self_declared'},
    maxDisclosure: options.maxDisclosure ?? state.project.disclosure,
    stateRef: {path: basename(options.statePath), revision: state.revision, sha256: state.digest.value},
    completeness: 'complete',
    budget: {maxBytes: options.maxBytes, usedBytes: 0, estimatedTokens: 0, tokenEstimate: 'heuristic'},
    taskContext: records.map(record => viewRecord(record, state, maxRank)),
    conflicts: conflicts.map(conflict => ({id: conflict.id, summary: conflict.summary, status: conflict.status, disclosure: conflict.disclosure})),
    evidenceRefs: evidence.map(item => structuredClone(item)),
    omitted: [],
    permissions: {grants: false, description: 'This handoff describes context only. It grants no execution, disclosure, or resource authority.'},
    contextRequirements: {
      mustRead: [basename(options.statePath)],
      mayRead: evidence.map(item => item.locator?.path).filter((value: unknown): value is string => typeof value === 'string'),
      doNotSend: ['private research data', 'credentials', 'raw session dumps', 'external provider without separate authorization'],
    },
    nextStep: records.find(record => record.kind === 'next_action')?.statement ?? 'Review the project state before proceeding.',
  };
  if (kind === 'resume_capsule') base.resumeCore = {summary: summaryOf(state, records), ...ids, evidenceIds};
  else base.evidenceRequests = evidence.map(item => ({evidenceId: item.id, reason: 'Requested evidence reference for the selected task.'}));
  return base;
}

function refreshMayRead(base: any): void {
  base.contextRequirements.mayRead = [...new Set(base.evidenceRefs.map((item: any) => item.locator?.path).filter((value: unknown): value is string => typeof value === 'string'))];
}

function finalize(base: any, options: ExportOptions): ExportResult {
  base.maxDisclosure = options.maxDisclosure ?? base.maxDisclosure;
  let used = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    base.budget.usedBytes = used;
    base.budget.estimatedTokens = Math.ceil(used / 4);
    const bytes = bytesOf(base);
    if (bytes > options.maxBytes) {
      return {ok: false, issues: [{code: 'CONTEXT_BUDGET_EXCEEDED', path: '$', message: 'required context exceeds ' + options.maxBytes + ' bytes'}]};
    }
    if (bytes === used) break;
    used = bytes;
  }
  return {ok: true, handoff: base, bytes: bytesOf(base), completeness: base.completeness};
}

export function exportResume(state: any, options: ExportOptions): ExportResult {
  const projectRank = disclosureRank(state.project.disclosure);
  const maxRank = disclosureRank(options.maxDisclosure ?? state.project.disclosure);
  if (maxRank > projectRank) return fail('DISCLOSURE_ESCALATION', '$.maxDisclosure', 'requested disclosure is broader than the project disclosure');
  if (maxRank < projectRank) return fail('PROJECT_DISCLOSURE_EXCEEDED', '$.maxDisclosure', 'project metadata cannot be exported below its disclosure class');

  const core = coreRecords(state);
  if (core.length === 0) return fail('NO_RESUME_CORE', '$', 'project has no active resume records');
  const blocked = core.find(record => disclosureRank(record.disclosure) > maxRank);
  if (blocked) return fail('MUST_READ_DISCLOSURE_BLOCKED', '$', 'a required resume record is above the export disclosure class');

  const selectedEvidenceIds = new Set(core.flatMap(record => recordLinkEvidence(state, record.id)));
  const hiddenEvidenceIds = [...selectedEvidenceIds].filter(id => {
    const item = state.evidence.find((entry: any) => entry.id === id);
    return !!item && disclosureRank(item.disclosure) > maxRank;
  });
  const evidence = state.evidence.filter((item: any) => selectedEvidenceIds.has(item.id) && disclosureRank(item.disclosure) <= maxRank);
  const conflicts = state.conflicts.filter((conflict: any) =>
    conflict.status === 'open' && conflict.recordIds.some((id: string) => core.some(record => record.id === id)) &&
    disclosureRank(conflict.disclosure) <= maxRank);
  if (state.conflicts.some((conflict: any) => conflict.status === 'open' && conflict.recordIds.some((id: string) => core.some(record => record.id === id)) && disclosureRank(conflict.disclosure) > maxRank))
    return fail('MUST_READ_DISCLOSURE_BLOCKED', '$', 'an open conflict involving the resume core is above the export disclosure class');

  const base = buildBase(state, options, 'resume_capsule', core, [], conflicts);
  const result = finalize(base, options);
  if (!result.ok) return result;

  // Add evidence references while they fit; otherwise report a bounded budget omission.
  for (const item of evidence) {
    const candidate = structuredClone(result.handoff);
    candidate.evidenceRefs.push(structuredClone(item));
    const bytes = bytesOf(candidate);
    if (bytes <= options.maxBytes) {
      result.handoff.evidenceRefs.push(structuredClone(item));
      continue;
    }
    break;
  }
  if (hiddenEvidenceIds.length) {
    result.handoff.omitted.push({category: 'disclosure', reason: 'some evidence references are above the export disclosure class'});
    result.handoff.completeness = 'bounded';
  }
  if (result.handoff.evidenceRefs.length < evidence.length) {
    result.handoff.omitted.push({category: 'budget', reason: 'some evidence references were omitted to respect the export budget'});
    result.handoff.completeness = 'bounded';
  }
  refreshMayRead(result.handoff);
  return finalize(result.handoff, options);
}

export function exportTask(state: any, options: ExportOptions): ExportResult {
  if (!options.records?.length) return fail('NO_TASK_RECORDS', '$.records', 'task export needs at least one --record');
  const projectRank = disclosureRank(state.project.disclosure);
  const maxRank = disclosureRank(options.maxDisclosure ?? state.project.disclosure);
  if (maxRank > projectRank) return fail('DISCLOSURE_ESCALATION', '$.maxDisclosure', 'requested disclosure is broader than the project disclosure');
  if (maxRank < projectRank) return fail('PROJECT_DISCLOSURE_EXCEEDED', '$.maxDisclosure', 'project metadata cannot be exported below its disclosure class');

  const selected = options.records.map(id => state.records.find((record: any) => record.id === id));
  if (selected.some(record => !record)) return fail('UNKNOWN_RECORD', '$.records', 'a selected record does not exist');
  if (selected.some(record => disclosureRank(record.disclosure) > maxRank)) return fail('SELECTED_DISCLOSURE_BLOCKED', '$.records', 'a selected record is above the export disclosure class');

  const selectedConflictIds = new Set(selected.flatMap(record => conflictsFor(state, [record.id]).map((conflict: any) => conflict.id)));
  const conflicts = state.conflicts.filter((conflict: any) => selectedConflictIds.has(conflict.id) && disclosureRank(conflict.disclosure) <= maxRank);
  const relatedEvidence = state.evidence.filter((item: any) => selected.some(record => recordLinkEvidence(state, record.id).includes(item.id)) && disclosureRank(item.disclosure) <= maxRank);
  const base = buildBase(state, options, 'resume_capsule', selected, [], conflicts);
  base.objective = state.records.find((record: any) => record.kind === 'objective' && record.lifecycle === 'active')?.statement ?? base.objective;
  base.resumeCore = {
    summary: summaryOf(state, selected),
    activeQuestionIds: selected.filter(record => record.kind === 'question').map(record => record.id),
    activeHypothesisIds: selected.filter(record => ['hypothesis', 'proposition'].includes(record.kind)).map(record => record.id),
    observationIds: selected.filter(record => record.kind === 'observation').map(record => record.id),
    calculationIds: selected.filter(record => record.kind === 'calculation').map(record => record.id),
    methodIds: selected.filter(record => record.kind === 'method').map(record => record.id),
    constraintIds: selected.filter(record => record.kind === 'assumption').map(record => record.id),
    decisionIds: selected.filter(record => record.kind === 'decision').map(record => record.id),
    blockerIds: selected.filter(record => record.kind === 'task').map(record => record.id),
    nextActionIds: selected.filter(record => record.kind === 'next_action').map(record => record.id),
    evidenceIds: relatedEvidence.map(item => item.id),
    conflictIds: conflicts.map((conflict: any) => conflict.id),
  };
  const result = finalize(base, options);
  if (!result.ok) return result;
  for (const item of relatedEvidence) {
    const candidate = structuredClone(result.handoff);
    candidate.evidenceRefs.push(structuredClone(item));
    if (bytesOf(candidate) <= options.maxBytes) result.handoff.evidenceRefs.push(structuredClone(item));
    else break;
  }
  if (result.handoff.evidenceRefs.length < relatedEvidence.length) {
    result.handoff.omitted.push({category: 'budget', reason: 'some related evidence references were omitted to respect the export budget'});
    result.handoff.completeness = 'bounded';
  }
  refreshMayRead(result.handoff);
  return finalize(result.handoff, options);
}

export function exportEvidence(state: any, options: ExportOptions): ExportResult {
  if (!options.evidence?.length) return fail('NO_EVIDENCE_SELECTED', '$.evidence', 'evidence export needs at least one --evidence');
  const projectRank = disclosureRank(state.project.disclosure);
  const maxRank = disclosureRank(options.maxDisclosure ?? state.project.disclosure);
  if (maxRank > projectRank) return fail('DISCLOSURE_ESCALATION', '$.maxDisclosure', 'requested disclosure is broader than the project disclosure');
  if (maxRank < projectRank) return fail('PROJECT_DISCLOSURE_EXCEEDED', '$.maxDisclosure', 'project metadata cannot be exported below its disclosure class');
  const selected = options.evidence.map(id => state.evidence.find((item: any) => item.id === id));
  if (selected.some(item => !item)) return fail('UNKNOWN_EVIDENCE', '$.evidence', 'a selected evidence reference does not exist');
  if (selected.some(item => disclosureRank(item.disclosure) > maxRank)) return fail('SELECTED_DISCLOSURE_BLOCKED', '$.evidence', 'a selected evidence reference is above the export disclosure class');
  const base = buildBase(state, options, 'evidence_request', [], selected, []);
  base.resumeCore = undefined;
  delete base.resumeCore;
  base.objective = 'Evidence references for ' + options.taskId;
  const result = finalize(base, options);
  if (!result.ok) return result;
  refreshMayRead(result.handoff);
  return finalize(result.handoff, options);
}
