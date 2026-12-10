import {canonicalize, sha256Canonical} from './jcs.ts';
import {auditSchemaKeywords, loadSchemas, validateSchemaValue, type ValidationIssue} from './schema.ts';
import {digestOf, validateProjectState} from './validator.ts';
import {contentVersionOf} from './content.ts';

export type ChangeClass = 'routine' | 'material' | 'forbidden';

export type CandidateResult = {
  ok: boolean;
  issues: ValidationIssue[];
  candidate?: any;
  classification?: ChangeClass;
  reasons?: string[];
  affectedRecordIds?: string[];
};

const issue = (code: string, path: string, message: string): ValidationIssue => ({code, path, message});

const rank: Record<string, number> = {public: 0, internal: 1, private: 2, restricted: 3};

export function proposalDigest(proposal: any): string {
  return sha256Canonical(proposal);
}

function idSets(state: any, historyIds: Set<string>): {all: Set<string>; records: Set<string>; evidence: Set<string>; links: Set<string>; conflicts: Set<string>} {
  const records = new Set<string>((state.records ?? []).map((entry: any) => entry.id));
  const evidence = new Set<string>((state.evidence ?? []).map((entry: any) => entry.id));
  const links = new Set<string>((state.links ?? []).map((entry: any) => entry.id));
  const conflicts = new Set<string>((state.conflicts ?? []).map((entry: any) => entry.id));
  return {all: new Set([...historyIds, ...records, ...evidence, ...links, ...conflicts]), records, evidence, links, conflicts};
}

export function validateProposal(proposal: any, state: any, historyIds = new Set<string>()): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const schemas = loadSchemas();
  for (const audit of auditSchemaKeywords(schemas.proposal, '$')) issues.push(audit);
  for (const audit of auditSchemaKeywords(schemas.project, '$')) issues.push(audit);
  for (const audit of auditSchemaKeywords(schemas.evidence, '$')) issues.push(audit);
  if (issues.length) return issues;
  validateSchemaValue(proposal, schemas.proposal, schemas.proposal, schemas, '$', issues);
  if (issues.some(entry => entry.code.startsWith('SCHEMA_'))) return issues;
  if (proposal.projectId !== state.project?.id) issues.push(issue('PROPOSAL_PROJECT_MISMATCH', '$.projectId', 'proposal project does not match the authoritative state'));
  if (proposal.base?.revision !== state.revision || proposal.base?.digest !== state.digest?.value)
    issues.push(issue('STALE_BASE', '$.base', 'proposal base revision/digest does not match the authoritative state'));
  if (Date.parse(proposal.createdAt) < Date.parse(state.updatedAt))
    issues.push(issue('PROPOSAL_TIME_ORDER', '$.createdAt', 'proposal predates the current authoritative state'));
  const ids = idSets(state, historyIds);
  const addedRecords = new Map((proposal.operations ?? []).filter((operation: any) => operation.op === 'add_record').map((operation: any) => [operation.record.id, operation.record]));
  const lookupRecord = (id: string) => state.records.find((entry: any) => entry.id === id) ?? addedRecords.get(id);
  const seen = new Set<string>();
  for (const [index, operation] of (proposal.operations ?? []).entries()) {
    const path = '$.operations[' + index + ']';
    let id: string | undefined;
    if (operation.op === 'add_record') id = operation.record?.id;
    else if (operation.op === 'add_evidence') id = operation.evidence?.id;
    else if (operation.op === 'add_link') id = operation.link?.id;
    else if (operation.op === 'add_conflict') id = operation.conflict?.id;
    if (id) {
      if (seen.has(id) || ids.all.has(id)) issues.push(issue('ID_REUSE', path, 'proposal reuses an existing or historical ID: ' + id));
      seen.add(id);
    }
    if (operation.op === 'add_record') {
      if (operation.record.lifecycle !== 'active') issues.push(issue('ADDED_RECORD_NOT_ACTIVE', path, 'new records must be active; use a lifecycle transition for historical states'));
      if ((rank[operation.record.disclosure] ?? 99) > (rank[state.project.disclosure] ?? -1))
        issues.push(issue('DISCLOSURE_ESCALATION', path, 'new record disclosure exceeds the project disclosure'));
      if (operation.record.kind === 'objective' && operation.record.details?.status !== 'active')
        issues.push(issue('INVALID_OBJECTIVE', path, 'new objective must be active'));
    }
    if (operation.op === 'add_evidence' && (rank[operation.evidence.disclosure] ?? 99) > (rank[state.project.disclosure] ?? -1))
      issues.push(issue('DISCLOSURE_ESCALATION', path, 'new evidence disclosure exceeds the project disclosure'));
    if (operation.op === 'transition_record') {
      const record = lookupRecord(operation.recordId);
      if (!record) issues.push(issue('UNKNOWN_RECORD', path, 'transition target does not exist'));
      else {
        const illegal = transitionLegality(operation, record);
        if (illegal) issues.push(issue('FORBIDDEN_TRANSITION', path, illegal));
      }
      if (!operation.toLifecycle && !operation.toEpistemicStatus && !operation.toWorkStatus && !operation.toQuestionStatus)
        issues.push(issue('EMPTY_TRANSITION', path, 'transition needs at least one target field'));
    }
    if (operation.op === 'rebind_review') {
      const record = lookupRecord(operation.recordId);
      if (!record) issues.push(issue('UNKNOWN_RECORD', path, 'review target does not exist'));
      if (operation.reviewEvidenceId && !state.evidence.some((entry: any) => entry.id === operation.reviewEvidenceId))
        issues.push(issue('UNKNOWN_EVIDENCE', path, 'review evidence does not exist'));
    }
    if (operation.op === 'resolve_conflict') {
      const conflict = state.conflicts.find((entry: any) => entry.id === operation.conflictId);
      if (!conflict) issues.push(issue('UNKNOWN_CONFLICT', path, 'conflict does not exist'));
      else if (conflict.status !== 'open') issues.push(issue('CONFLICT_NOT_OPEN', path, 'only open conflicts can be resolved'));
      for (const evidenceId of operation.evidenceIds ?? []) if (!state.evidence.some((entry: any) => entry.id === evidenceId))
        issues.push(issue('UNKNOWN_EVIDENCE', path, 'resolution evidence does not exist'));
    }
  }
  return issues;
}

function isSignificantRecord(record: any, state: any): boolean {
  if (!record) return false;
  if (['supported', 'verified', 'refuted'].includes(record.epistemicStatus)) return true;
  if (['assumption', 'objective'].includes(record.kind)) return true;
  if (record.negativeResult === true || record.details?.polarity === 'negative') return true;
  if (record.review?.status === 'reviewed') return true;
  return state.links.some((link: any) => link.to === record.id && link.relation === 'constrains');
}

function transitionLegality(operation: any, record: any): string | null {
  if (!record) return 'transition target does not exist';
  if (operation.toWorkStatus && (record.kind !== 'task' || !allowedWorkTransition(record.details?.workStatus, operation.toWorkStatus)))
    return 'work status transition is not allowed';
  if (operation.toQuestionStatus && (record.kind !== 'question' || !allowedQuestionTransition(record.details?.status, operation.toQuestionStatus)))
    return 'question status transition is not allowed';
  if (operation.toLifecycle && !allowedLifecycleTransition(record.lifecycle, operation.toLifecycle))
    return 'lifecycle transition is not allowed';
  if (operation.toEpistemicStatus && !allowedEpistemicTransition(record.epistemicStatus, operation.toEpistemicStatus))
    return 'epistemic transition is not allowed';
  return null;
}

export function classifyProposal(proposal: any, state: any, candidate?: any): {classification: ChangeClass; reasons: string[]} {
  const reasons: string[] = [];
  const addedRecords = new Map((proposal.operations ?? []).filter((operation: any) => operation.op === 'add_record').map((operation: any) => [operation.record.id, operation.record]));
  for (const operation of proposal.operations ?? []) {
    if (operation.op === 'transition_record') {
      const source = state.records.find((record: any) => record.id === operation.recordId) ?? addedRecords.get(operation.recordId);
      if (!source) return {classification: 'forbidden', reasons: ['transition target does not exist']};
      const illegal = transitionLegality(operation, source);
      if (illegal) return {classification: 'forbidden', reasons: [illegal]};
      if (['supported', 'verified'].includes(operation.toEpistemicStatus)) reasons.push('scientific status promotion to ' + operation.toEpistemicStatus);
      if (['contested', 'refuted'].includes(operation.toEpistemicStatus) && ['supported', 'verified'].includes(source.epistemicStatus))
        reasons.push('scientific status challenge from ' + source.epistemicStatus + ' to ' + operation.toEpistemicStatus);
      if (operation.toLifecycle && isSignificantRecord(source, state)) reasons.push('archives or retires significant record ' + source.id);
      if (operation.toLifecycle === 'retracted') reasons.push('retracts scientific record');
      continue;
    }
    if (operation.op === 'add_record' && (isSignificantRecord(operation.record, state) || operation.record.kind === 'objective')) {
      reasons.push('adds significant scientific record ' + operation.record.id);
    }
    if (operation.op === 'add_link' && ['supersedes', 'contradicts'].includes(operation.link?.relation)) reasons.push('adds material relation ' + operation.link?.relation);
    if (operation.op === 'add_conflict') reasons.push('adds a scientific conflict');
    if (operation.op === 'resolve_conflict') reasons.push('resolves a scientific conflict');
    if (operation.op === 'rebind_review') reasons.push('rebinds a review declaration to changed scientific content');
  }
  return {classification: reasons.length ? 'material' : 'routine', reasons};
}
function allowedWorkTransition(from: string, to: string): boolean {
  const map: Record<string, string[]> = {
    pending: ['in_progress', 'blocked', 'cancelled'],
    in_progress: ['blocked', 'done', 'cancelled'],
    blocked: ['in_progress', 'cancelled'],
    done: [],
    cancelled: [],
  };
  return (map[from] ?? []).includes(to);
}

function allowedQuestionTransition(from: string, to: string): boolean {
  return from === 'open' && ['answered', 'abandoned'].includes(to);
}

function allowedLifecycleTransition(from: string, to: string): boolean {
  return from === 'active' && ['superseded', 'retracted', 'archived'].includes(to);
}

function allowedEpistemicTransition(from: string, to: string): boolean {
  const map: Record<string, string[]> = {
    unknown: ['proposed', 'not_applicable'],
    proposed: ['supported', 'contested', 'refuted'],
    reported: ['supported', 'contested', 'refuted'],
    supported: ['contested', 'verified', 'refuted'],
    contested: ['supported', 'refuted'],
    verified: ['contested', 'refuted'],
    refuted: [],
    not_applicable: [],
  };
  return (map[from] ?? []).includes(to);
}

export function buildCandidate(state: any, proposal: any, historyIds = new Set<string>()): CandidateResult {
  const issues = validateProposal(proposal, state, historyIds);
  if (issues.length) return {ok: false, issues, classification: 'forbidden', reasons: ['proposal failed validation']};
  const candidate = structuredClone(state);
  candidate.previous = {revision: state.revision, digest: state.digest.value};
  const affected = new Set<string>();
  const rebinds: any[] = [];
  for (const operation of proposal.operations) {
    if (operation.op === 'add_record') {
      candidate.records.push(structuredClone(operation.record));
      affected.add(operation.record.id);
    } else if (operation.op === 'add_evidence') {
      candidate.evidence.push(structuredClone(operation.evidence));
    } else if (operation.op === 'add_link') {
      candidate.links.push(structuredClone(operation.link));
      affected.add(operation.link.from);
      affected.add(operation.link.to);
    } else if (operation.op === 'add_conflict') {
      candidate.conflicts.push(structuredClone(operation.conflict));
      for (const id of operation.conflict.recordIds ?? []) affected.add(id);
    } else if (operation.op === 'transition_record') {
      const record = candidate.records.find((entry: any) => entry.id === operation.recordId);
      if (operation.toWorkStatus) {
        if (!record || record.kind !== 'task' || !allowedWorkTransition(record.details?.workStatus, operation.toWorkStatus))
          issues.push(issue('FORBIDDEN_TRANSITION', '$', 'work status transition is not allowed'));
        else record.details.workStatus = operation.toWorkStatus;
      }
      if (operation.toLifecycle) {
        if (!record || !allowedLifecycleTransition(record.lifecycle, operation.toLifecycle))
          issues.push(issue('FORBIDDEN_TRANSITION', '$', 'lifecycle transition is not allowed'));
        else record.lifecycle = operation.toLifecycle;
      }
      if (operation.toEpistemicStatus) {
        if (!record || !allowedEpistemicTransition(record.epistemicStatus, operation.toEpistemicStatus))
          issues.push(issue('FORBIDDEN_TRANSITION', '$', 'epistemic transition is not allowed'));
        else record.epistemicStatus = operation.toEpistemicStatus;
      }
      if (operation.toQuestionStatus) {
        if (!record || record.kind !== 'question' || !allowedQuestionTransition(record.details?.status, operation.toQuestionStatus))
          issues.push(issue('FORBIDDEN_TRANSITION', '$', 'question status transition is not allowed'));
        else record.details.status = operation.toQuestionStatus;
      }
      if (record) affected.add(record.id);
    } else if (operation.op === 'rebind_review') {
      rebinds.push(operation);
      affected.add(operation.recordId);
    } else if (operation.op === 'resolve_conflict') {
      const conflict = candidate.conflicts.find((entry: any) => entry.id === operation.conflictId);
      if (conflict) {
        conflict.status = 'resolved';
        conflict.resolution = operation.resolution;
        conflict.evidenceIds = conflict.evidenceIds ?? [];
        for (const id of operation.evidenceIds ?? []) {
          if (!conflict.evidenceIds.includes(id)) conflict.evidenceIds.push(id);
        }
        for (const id of conflict.recordIds ?? []) affected.add(id);
      }
    }
  }
  if (issues.length) return {ok: false, issues, classification: 'forbidden', reasons: ['transition failed']};
  for (const operation of rebinds) {
    const record = candidate.records.find((entry: any) => entry.id === operation.recordId);
    if (!record) continue;
    record.review.status = 'reviewed';
    record.review.kind = record.review.kind === 'deterministic' ? 'deterministic' : 'human';
    record.review.attestation = operation.reviewEvidenceId ? 'evidence_backed' : record.review.attestation;
    record.review.at = operation.reviewedAt;
    record.review.reviewId = operation.reviewId;
    record.updatedAt = operation.reviewedAt;
    if (operation.reviewEvidenceId) record.review.evidenceId = operation.reviewEvidenceId;
    record.review.forContentVersion = contentVersionOf(candidate, record);
  }
  const classification = classifyProposal(proposal, state, candidate);
  if (classification.classification === 'forbidden')
    return {ok: false, issues: [issue('FORBIDDEN_CHANGE', '$', classification.reasons.join('; '))], classification: 'forbidden', reasons: classification.reasons};
  candidate.revision = state.revision + 1;
  candidate.updatedAt = proposal.createdAt;
  delete candidate.digest;
  candidate.digest = {algorithm: 'sha256', canonicalization: 'rfc8785', scope: 'state-excluding-digest', value: digestOf(candidate)};
  const validation = validateProjectState(candidate);
  if (validation.length) return {ok: false, issues: validation, classification: classification.classification, reasons: classification.reasons};
  return {
    ok: true,
    issues: [],
    candidate,
    classification: classification.classification,
    reasons: classification.reasons,
    affectedRecordIds: [...affected].filter(id => candidate.records.some((record: any) => record.id === id)).sort(),
  };
}

export function reviewContentOf(candidate: any, affectedRecordIds: string[]): {recordId: string; contentDigest: string}[] {
  return [...new Set(affectedRecordIds)].sort().map(recordId => {
    const record = candidate.records.find((entry: any) => entry.id === recordId);
    if (!record) throw new Error('affected record not found: ' + recordId);
    return {recordId, contentDigest: contentVersionOf(candidate, record)};
  });
}

export function validateMaterialReview(review: any, proposal: any, candidate: any, affectedRecordIds: string[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const schemas = loadSchemas();
  for (const audit of auditSchemaKeywords(schemas.review, '$')) issues.push(audit);
  if (issues.length) return issues;
  validateSchemaValue(review, schemas.review, schemas.review, schemas, '$', issues);
  if (issues.some(entry => entry.code.startsWith('SCHEMA_'))) return issues;
  if (review.projectId !== proposal.projectId) issues.push(issue('REVIEW_PROJECT_MISMATCH', '$', 'review project does not match proposal'));
  if (review.proposalId !== proposal.proposalId) issues.push(issue('REVIEW_PROPOSAL_MISMATCH', '$', 'review proposal id does not match'));
  if (review.proposalDigest !== proposalDigest(proposal)) issues.push(issue('REVIEW_PROPOSAL_DIGEST_MISMATCH', '$', 'proposal changed after review'));
  if (review.base?.revision !== proposal.base.revision || review.base?.digest !== proposal.base.digest)
    issues.push(issue('REVIEW_BASE_MISMATCH', '$', 'review base does not match proposal base'));
  if (Date.parse(review.reviewedAt) < Date.parse(proposal.createdAt))
    issues.push(issue('REVIEW_TIME_ORDER', '$', 'review predates the proposal'));
  for (const operation of proposal.operations ?? []) {
    if (operation.op !== 'rebind_review') continue;
    if (operation.reviewId !== review.reviewId || operation.reviewedAt !== review.reviewedAt)
      issues.push(issue('REVIEW_EVENT_MISMATCH', '$', 'rebind does not record the applicable review event'));
    const record = candidate.records.find((entry: any) => entry.id === operation.recordId);
    if (!record || record.review?.reviewId !== review.reviewId || record.review?.at !== review.reviewedAt)
      issues.push(issue('REVIEW_EVENT_MISMATCH', '$', 'record does not carry the refreshed review event'));
  }
  if (review.decision !== 'approved') issues.push(issue('REVIEW_NOT_APPROVED', '$', 'material review was not approved'));
  const expected = new Map(reviewContentOf(candidate, affectedRecordIds).map(entry => [entry.recordId, entry.contentDigest]));
  const declared = new Map(review.content.map((entry: any) => [entry.recordId, entry.contentDigest]));
  for (const [recordId, digest] of expected) {
    if (!declared.has(recordId)) issues.push(issue('REVIEW_CONTENT_MISSING', '$', 'review does not bind ' + recordId));
    else if (declared.get(recordId) !== digest) issues.push(issue('REVIEW_CONTENT_MISMATCH', '$', 'review content digest does not match candidate for ' + recordId));
  }
  for (const recordId of declared.keys()) if (!expected.has(recordId)) issues.push(issue('REVIEW_CONTENT_EXTRA', '$', 'review binds an unaffected record ' + recordId));
  return issues;
}

export function proposalFilesDigest(value: any): string {
  return canonicalize(value);
}
