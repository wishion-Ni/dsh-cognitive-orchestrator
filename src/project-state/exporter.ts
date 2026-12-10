import {sha256Canonical, canonicalize} from './jcs.ts';
import {contentVersionOf} from './content.ts';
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

export type Projection = {
  mode: ExportMode;
  maxDisclosure: string;
  records: any[];
  evidence: any[];
  conflicts: any[];
  links: any[];
  mandatoryHidden: string[];
  optionalHidden: string[];
  missingDependencies: string[];
};

const rank: Record<string, number> = {public: 0, internal: 1, private: 2, restricted: 3};
export const disclosureRank = (value: string): number => rank[value] ?? 99;

const bytesOf = (value: any): number => Buffer.byteLength(canonicalize(value), 'utf8');

const fail = (code: string, path: string, message: string): {ok: false; issues: ValidationIssue[]} =>
  ({ok: false, issues: [{code, path, message}]});

const allowed = (value: string, maxRank: number): boolean => disclosureRank(value) <= maxRank;

function linkEvidenceRole(link: any, recordId: string): {role: string; evidenceId: string} | null {
  if (link.from === recordId && link.to?.startsWith?.('EV-')) {
    if (link.relation === 'derived_from' || link.relation === 'reproduces') return {role: 'derivedFrom', evidenceId: link.to};
    return null;
  }
  if (link.to === recordId && link.from?.startsWith?.('EV-')) {
    if (link.relation === 'supports') return {role: 'supports', evidenceId: link.from};
    if (link.relation === 'contradicts') return {role: 'contradicts', evidenceId: link.from};
    if (link.relation === 'constrains') return {role: 'constrains', evidenceId: link.from};
    if (link.relation === 'references') return {role: 'references', evidenceId: link.from};
  }
  return null;
}

export function recordView(record: any, projection: Projection, state?: any): any {
  const maxRank = disclosureRank(projection.maxDisclosure);
  const evidenceRoles: any = {supports: [], contradicts: [], constrains: [], derivedFrom: [], references: []};
  const relations: any[] = [];
  for (const link of projection.links) {
    const role = linkEvidenceRole(link, record.id);
    if (role && !evidenceRoles[role.role].includes(role.evidenceId)) evidenceRoles[role.role].push(role.evidenceId);
    if ((link.from === record.id || link.to === record.id) && !link.from?.startsWith?.('EV-') && !link.to?.startsWith?.('EV-')) {
      const other = link.from === record.id ? link.to : link.from;
      if (projection.records.some(item => item.id === other))
        relations.push({from: link.from, to: link.to, relation: link.relation});
    }
  }
  const review: any = {
    status: record.review?.status ?? 'unreviewed',
    kind: record.review?.kind ?? 'none',
    attestation: record.review?.attestation ?? 'self_declared',
    forContentVersion: record.review?.forContentVersion ?? contentVersionOf(state ?? {records: [], evidence: [], links: []}, record),
  };
  if (record.review?.scope) review.scope = record.review.scope;
  if (record.review?.at) review.at = record.review.at;
  if (record.review?.reviewId) review.reviewId = record.review.reviewId;
  if (record.review?.notes) review.notes = record.review.notes;
  if (record.review?.evidenceId && projection.evidence.some((item: any) => item.id === record.review.evidenceId))
    review.evidenceId = record.review.evidenceId;
  return {
    id: record.id,
    kind: record.kind,
    statement: record.statement,
    epistemicStatus: record.epistemicStatus,
    lifecycle: record.lifecycle,
    review,
    scope: record.scope,
    disclosure: record.disclosure,
    ...(record.conditions ? {conditions: structuredClone(record.conditions)} : {}),
    details: structuredClone(record.details ?? {}),
    evidenceRoles,
    relations,
    ...(record.kind === 'observation' ? {negativeResult: record.details?.polarity === 'negative'} : {}),
    ...(record.epistemicStatus === 'refuted' ? {refuted: true} : {}),
  };
}

function objectiveRecord(state: any): any | undefined {
  return state.records.find((record: any) => record.kind === 'objective' && record.lifecycle === 'active' &&
    record.details?.status === 'active');
}

function resumeRecords(state: any): any[] {
  return state.records.filter((record: any) => record.lifecycle === 'active' && (
    record.kind === 'objective' ||
    (record.kind === 'question' && record.details?.status === 'open') ||
    ['hypothesis', 'proposition', 'assumption', 'decision', 'next_action'].includes(record.kind) ||
    (record.kind === 'task' && ['pending', 'in_progress', 'blocked'].includes(record.details?.workStatus))
  ));
}

function taskRecords(state: any, selected: string[], maxRank: number): {records: any[]; missingDependencies: string[]} {
  const byId = new Map(state.records.map((record: any) => [record.id, record]));
  const result: any[] = [];
  const seen = new Set<string>();
  const missingDependencies: string[] = [];
  const add = (id: string): void => {
    if (seen.has(id)) return;
    const record = byId.get(id);
    if (!record) return;
    seen.add(id);
    if (!allowed(record.disclosure, maxRank)) { missingDependencies.push(id); return; }
    result.push(record);
    for (const link of state.links) {
      if (link.from !== id) continue;
      if (link.relation === 'uses_method' || link.relation === 'depends_on') add(link.to);
    }
  };
  for (const id of selected) add(id);
  return {records: result, missingDependencies};
}

export function buildProjection(state: any, mode: ExportMode, maxDisclosure: string, recordIds: string[] = [], evidenceIds: string[] = []): Projection {
  const maxRank = disclosureRank(maxDisclosure);
  const mandatoryHidden: string[] = [];
  const optionalHidden: string[] = [];
  let records: any[] = [];
  if (mode === 'resume') {
    if (recordIds.length) {
      const expanded = taskRecords(state, recordIds, maxRank);
      records = expanded.records;
      mandatoryHidden.push(...expanded.missingDependencies);
    } else {
      const allResume = resumeRecords(state);
      const base = allResume.filter((record: any) => allowed(record.disclosure, maxRank));
      for (const record of allResume) if (!allowed(record.disclosure, maxRank)) mandatoryHidden.push(record.id);
      const expanded = taskRecords(state, base.map((record: any) => record.id), maxRank);
      records = expanded.records;
      mandatoryHidden.push(...expanded.missingDependencies);
    }
    const objective = objectiveRecord(state);
    if (!objective || !allowed(objective.disclosure, maxRank)) mandatoryHidden.push('objective');
    else if (!records.some(record => record.id === objective.id)) records = [objective, ...records];
  } else if (mode === 'task') {
    const expanded = taskRecords(state, recordIds, maxRank);
    records = expanded.records;
    mandatoryHidden.push(...expanded.missingDependencies);
    if (!records.some(record => record.id === objectiveRecord(state)?.id)) {
      const objective = objectiveRecord(state);
      if (objective && allowed(objective.disclosure, maxRank)) records = [objective, ...records];
      else mandatoryHidden.push('objective');
    }
  }
  const recordSet = new Set(records.map(record => record.id));
  const evidenceAllowed = state.evidence.filter((item: any) => allowed(item.disclosure, maxRank));
  const evidenceSet = new Set(evidenceAllowed.map((item: any) => item.id));
  for (const link of state.links) {
    if (!recordSet.has(link.from) && !recordSet.has(link.to)) continue;
    const other = recordSet.has(link.from) ? link.to : link.from;
    if (typeof other === 'string' && other.startsWith('EV-')) {
      const item = state.evidence.find((entry: any) => entry.id === other);
      if (item && !allowed(item.disclosure, maxRank)) optionalHidden.push(other);
    }
  }
  for (const conflict of state.conflicts) for (const id of conflict.evidenceIds ?? []) {
    const item = state.evidence.find((entry: any) => entry.id === id);
    if (item && !allowed(item.disclosure, maxRank)) optionalHidden.push(id);
  }
  for (const record of records) if (record.review?.evidenceId && !evidenceSet.has(record.review.evidenceId)) optionalHidden.push(record.review.evidenceId);
  const links = state.links.filter((link: any) => {
    const fromRecord = recordSet.has(link.from) || recordSet.has(link.to);
    const endpointAllowed = (id: string): boolean => recordSet.has(id) || evidenceSet.has(id);
    return fromRecord && endpointAllowed(link.from) && endpointAllowed(link.to);
  });
  const recordById = new Map(state.records.map((record: any) => [record.id, record]));
  const conflicts = state.conflicts.filter((conflict: any) => {
    const recordsOk = conflict.recordIds.every((id: string) => {
      const record = recordById.get(id);
      return !!record && allowed(record.disclosure, maxRank);
    });
    const evidenceOk = (conflict.evidenceIds ?? []).every((id: string) => {
      const item = state.evidence.find((entry: any) => entry.id === id);
      return !!item && allowed(item.disclosure, maxRank);
    });
    return recordsOk && evidenceOk && allowed(conflict.disclosure, maxRank) &&
      conflict.recordIds.some((id: string) => recordSet.has(id));
  });
  for (const conflict of state.conflicts) {
    if (conflict.recordIds.some((id: string) => recordSet.has(id)) && !conflicts.includes(conflict))
      mandatoryHidden.push('conflict');
  }
  if (mode === 'evidence') {
    records = [];
    const selected = new Set(evidenceIds);
    for (const item of state.evidence) if (selected.has(item.id) && !allowed(item.disclosure, maxRank)) mandatoryHidden.push(item.id);
    return {mode, maxDisclosure, records, evidence: state.evidence.filter((item: any) => selected.has(item.id) && allowed(item.disclosure, maxRank)), conflicts: [], links: [], mandatoryHidden, optionalHidden, missingDependencies: []};
  }
  const missingDependencies: string[] = [];
  for (const link of state.links) {
    if (!recordSet.has(link.from) || String(link.to).startsWith('EV-')) continue;
    if (!['derived_from', 'reproduces'].includes(link.relation) || recordSet.has(link.to)) continue;
    const target = state.records.find((record: any) => record.id === link.to);
    if (!target) continue;
    if (!allowed(target.disclosure, maxRank)) mandatoryHidden.push(link.to);
    else missingDependencies.push(link.to);
  }
  return {mode, maxDisclosure, records, evidence: evidenceAllowed, conflicts, links, mandatoryHidden, optionalHidden, missingDependencies};
}

export function evidenceIdsForProjection(projection: Projection): string[] {
  const ids = new Set<string>();
  for (const record of projection.records) {
    for (const link of projection.links) {
      const role = linkEvidenceRole(link, record.id);
      if (role) ids.add(role.evidenceId);
    }
    if (record.review?.evidenceId && projection.evidence.some((item: any) => item.id === record.review.evidenceId))
      ids.add(record.review.evidenceId);
  }
  for (const conflict of projection.conflicts) for (const id of conflict.evidenceIds ?? []) ids.add(id);
  for (const id of [...ids]) if (!projection.evidence.some((item: any) => item.id === id)) ids.delete(id);
  return [...ids];
}

export function summaryOf(projection: Projection): string {
  const objective = projection.records.find(record => record.kind === 'objective');
  const questions = projection.records.filter(record => record.kind === 'question').length;
  const hypotheses = projection.records.filter(record => record.kind === 'hypothesis').length;
  const tasks = projection.records.filter(record => record.kind === 'task').length;
  const conflicts = projection.conflicts.filter(conflict => conflict.status === 'open').length;
  return (objective?.statement ?? 'Project state summary') +
    ' Active questions: ' + questions + '; hypotheses: ' + hypotheses + '; active tasks: ' + tasks + '; open conflicts: ' + conflicts + '.';
}

export function resumeCoreOf(projection: Projection): any {
  const records = projection.records;
  return {
    summary: summaryOf(projection),
    activeQuestionIds: records.filter(record => record.kind === 'question').map(record => record.id),
    activeHypothesisIds: records.filter(record => ['hypothesis', 'proposition'].includes(record.kind)).map(record => record.id),
    observationIds: records.filter(record => record.kind === 'observation').map(record => record.id),
    calculationIds: records.filter(record => record.kind === 'calculation').map(record => record.id),
    methodIds: records.filter(record => record.kind === 'method').map(record => record.id),
    constraintIds: records.filter(record => record.kind === 'assumption').map(record => record.id),
    decisionIds: records.filter(record => record.kind === 'decision').map(record => record.id),
    blockerIds: records.filter(record => record.kind === 'task').map(record => record.id),
    nextActionIds: records.filter(record => record.kind === 'next_action').map(record => record.id),
    evidenceIds: evidenceIdsForProjection(projection),
    conflictIds: projection.conflicts.filter(conflict => conflict.status === 'open').map(conflict => conflict.id),
  };
}

function buildHandoff(state: any, projection: Projection, options: ExportOptions, mode: ExportMode): any {
  const evidenceIds = mode === 'evidence'
    ? (options.evidence ?? [])
    : evidenceIdsForProjection(projection);
  const evidence = projection.evidence.filter((item: any) => evidenceIds.includes(item.id));
  const objective = projection.records.find(record => record.kind === 'objective')?.statement;
  const nextStep = projection.records.find(record => record.kind === 'next_action')?.statement ?? 'Review the project state before proceeding.';
  const handoff: any = {
    schemaVersion: '1.0.0',
    handoffId: 'HO-' + sha256Canonical({
      projectId: state.project.id,
      revision: state.revision,
      digest: state.digest.value,
      mode,
      taskId: options.taskId,
      records: projection.records.map(record => record.id),
      evidence: evidence.map(item => item.id),
      maxDisclosure: projection.maxDisclosure,
    }).slice(0, 16),
    kind: mode === 'evidence' ? 'evidence_request' : 'resume_capsule',
    exportMode: mode,
    selection: {explicit: mode === 'resume' ? (options.records?.length ?? 0) > 0 : true, recordIds: projection.records.map(record => record.id), evidenceIds: evidence.map(item => item.id)},
    projectId: state.project.id,
    taskId: options.taskId,
    ...(objective ? {objective} : {}),
    createdAt: state.updatedAt,
    author: {kind: 'tool', actor: 'dco-project-state-exporter'},
    review: {status: 'unreviewed', kind: 'none', attestation: 'self_declared'},
    maxDisclosure: projection.maxDisclosure,
    stateRef: {path: 'project-state.json', revision: state.revision, sha256: state.digest.value},
    budget: {maxBytes: options.maxBytes, usedBytes: 0, estimatedTokens: 0, tokenEstimate: 'heuristic'},
    taskContext: projection.records.map(record => recordView(record, projection, state)),
    conflicts: projection.conflicts.map(conflict => ({id: conflict.id, summary: conflict.summary, status: conflict.status, disclosure: conflict.disclosure, ...(conflict.resolution ? {resolution: conflict.resolution} : {})})),
    evidenceRefs: evidence.map(item => structuredClone(item)),
    omitted: projection.missingDependencies.map(id => ({id, category: 'not_selected', reason: 'derived_from dependency is not included in this bounded selection'})),
    completeness: projection.missingDependencies.length ? 'bounded' : 'complete',
    permissions: {grants: false, description: 'This handoff describes context only. It grants no execution, disclosure, or resource authority.'},
    contextRequirements: {mustRead: [], mayRead: [], doNotSend: ['private research data', 'credentials', 'raw session dumps', 'external provider without separate authorization']},
    nextStep,
  };
  if (mode !== 'evidence') handoff.resumeCore = resumeCoreOf(projection);
  else handoff.evidenceRequests = evidence.map(item => ({evidenceId: item.id, reason: 'Requested evidence reference for the selected task.'}));
  handoff.contextRequirements.mayRead = [...new Set(evidence.map((item: any) => item.locator?.path).filter((value: unknown): value is string => typeof value === 'string'))];
  return handoff;
}

function finalize(base: any, options: ExportOptions): ExportResult {
  let used = 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    base.budget.usedBytes = used;
    base.budget.estimatedTokens = Math.ceil(used / 4);
    const bytes = bytesOf(base);
    if (bytes > options.maxBytes) return {ok: false, issues: [{code: 'CONTEXT_BUDGET_EXCEEDED', path: '$', message: 'required context exceeds ' + options.maxBytes + ' bytes'}]};
    if (bytes === used) return {ok: true, handoff: base, bytes, completeness: base.completeness};
    used = bytes;
  }
  return {ok: false, issues: [{code: 'CONTEXT_BUDGET_EXCEEDED', path: '$', message: 'could not stabilize the canonical byte budget'}]};
}

export function exportResume(state: any, options: ExportOptions): ExportResult {
  const projectRank = disclosureRank(state.project.disclosure);
  const maxRank = disclosureRank(options.maxDisclosure ?? state.project.disclosure);
  if (maxRank > projectRank) return fail('DISCLOSURE_ESCALATION', '$.maxDisclosure', 'requested disclosure is broader than the project disclosure');
  if (maxRank < projectRank) return fail('PROJECT_DISCLOSURE_EXCEEDED', '$.maxDisclosure', 'project metadata cannot be exported below its disclosure class');
  if ((options.records ?? []).some(id => !state.records.some((record: any) => record.id === id)))
    return fail('UNKNOWN_RECORD', '$.records', 'a selected record does not exist');
  const projection = buildProjection(state, 'resume', options.maxDisclosure ?? state.project.disclosure, options.records ?? []);
  if (projection.mandatoryHidden.length) return fail('MUST_READ_DISCLOSURE_BLOCKED', '$', 'a required resume record or conflict is above the export disclosure class');
  const handoff = buildHandoff(state, projection, options, 'resume');
  if (projection.optionalHidden.length || projection.records.some(record => record.review?.evidenceId && !projection.evidence.some((item: any) => item.id === record.review.evidenceId))) {
    handoff.omitted.push({category: 'disclosure', reason: 'some optional evidence references are above the export disclosure class'});
    handoff.completeness = 'bounded';
  }
  return finalize(handoff, options);
}

export function exportTask(state: any, options: ExportOptions): ExportResult {
  if (!options.records?.length) return fail('NO_TASK_RECORDS', '$.records', 'task export needs at least one --record');
  const projectRank = disclosureRank(state.project.disclosure);
  const maxRank = disclosureRank(options.maxDisclosure ?? state.project.disclosure);
  if (maxRank > projectRank) return fail('DISCLOSURE_ESCALATION', '$.maxDisclosure', 'requested disclosure is broader than the project disclosure');
  if (maxRank < projectRank) return fail('PROJECT_DISCLOSURE_EXCEEDED', '$.maxDisclosure', 'project metadata cannot be exported below its disclosure class');
  const selected = options.records.map(id => state.records.find((record: any) => record.id === id));
  if (selected.some(record => !record)) return fail('UNKNOWN_RECORD', '$.records', 'a selected record does not exist');
  const projection = buildProjection(state, 'task', options.maxDisclosure ?? state.project.disclosure, options.records);
  if (projection.mandatoryHidden.length) return fail('MUST_READ_DISCLOSURE_BLOCKED', '$.records', 'a selected record or required dependency is above the export disclosure class');
  const handoff = buildHandoff(state, projection, options, 'task');
  if (projection.optionalHidden.length) {
    handoff.omitted.push({category: 'disclosure', reason: 'some optional evidence references are above the export disclosure class'});
    handoff.completeness = 'bounded';
  }
  return finalize(handoff, options);
}

export function exportEvidence(state: any, options: ExportOptions): ExportResult {
  if (!options.evidence?.length) return fail('NO_EVIDENCE_SELECTED', '$.evidence', 'evidence export needs at least one --evidence');
  const projectRank = disclosureRank(state.project.disclosure);
  const maxRank = disclosureRank(options.maxDisclosure ?? state.project.disclosure);
  if (maxRank > projectRank) return fail('DISCLOSURE_ESCALATION', '$.maxDisclosure', 'requested disclosure is broader than the project disclosure');
  if (maxRank < projectRank) return fail('PROJECT_DISCLOSURE_EXCEEDED', '$.maxDisclosure', 'project metadata cannot be exported below its disclosure class');
  const requested = options.evidence.map(id => state.evidence.find((item: any) => item.id === id));
  if (requested.some(item => !item)) return fail('UNKNOWN_EVIDENCE', '$.evidence', 'a selected evidence reference does not exist');
  const projection = buildProjection(state, 'evidence', options.maxDisclosure ?? state.project.disclosure, [], options.evidence);
  if (projection.mandatoryHidden.length) return fail('SELECTED_DISCLOSURE_BLOCKED', '$.evidence', 'a selected evidence reference is above the export disclosure class');
  const handoff = buildHandoff(state, projection, options, 'evidence');
  return finalize(handoff, options);
}

export function regenerateHandoff(state: any, mode: ExportMode, options: ExportOptions): ExportResult {
  if (mode === 'resume') return exportResume(state, options);
  if (mode === 'task') return exportTask(state, options);
  return exportEvidence(state, options);
}