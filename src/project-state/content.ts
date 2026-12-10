import {sha256Canonical} from './jcs.ts';

/**
 * Stable scientific content version for one record.
 *
 * It binds identity/kind, statement, conditions, applicability, immutable
 * details and the evidence basis (linked evidence identity + integrity). It
 * deliberately excludes lifecycle/status/review declarations and updatedAt,
 * so a review cannot silently follow a content change by re-reading a clock.
 */
export function contentVersionOf(state: any, record: any): string {
  const evidenceBasis = new Map<string, any>();
  for (const link of state.links ?? []) {
    if (link.to === record.id && typeof link.from === 'string' && link.from.startsWith('EV-') &&
      ['supports', 'contradicts', 'constrains', 'references'].includes(link.relation)) {
      const evidence = state.evidence.find((item: any) => item.id === link.from);
      if (evidence) evidenceBasis.set(evidence.id, {id: evidence.id, integrity: evidence.integrity});
    }
    if (link.from === record.id && typeof link.to === 'string' && link.to.startsWith('EV-') &&
      ['derived_from', 'reproduces'].includes(link.relation)) {
      const evidence = state.evidence.find((item: any) => item.id === link.to);
      if (evidence) evidenceBasis.set(evidence.id, {id: evidence.id, integrity: evidence.integrity});
    }
  }
  const basis = [...evidenceBasis.values()].sort((a, b) => a.id.localeCompare(b.id));
  const content: any = {
    schema: 'self008.scientific-content.v1',
    id: record.id,
    kind: record.kind,
    statement: record.statement,
    scope: record.scope,
    details: record.details,
    evidenceBasis: basis,
    ...(record.negativeResult !== undefined ? {negativeResult: record.negativeResult} : {}),
    ...(record.refuted !== undefined ? {refuted: record.refuted} : {}),
  };
  if (record.conditions !== undefined) content.conditions = record.conditions;
  return sha256Canonical(content);
}
