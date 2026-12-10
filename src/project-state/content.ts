import {sha256Canonical} from './jcs.ts';

/**
 * Stable scientific content version for one record.
 *
 * Binds identity/kind, statement, conditions, applicability, immutable
 * details, the typed evidence basis (identity, integrity, relation and
 * direction), record-level derivation dependencies, and method references.
 * Nested record dependencies are deliberately acyclic: a repeated record is
 * represented by a deterministic cycle marker rather than recursively hashed.
 */
export function contentVersionOf(state: any, record: any): string {
  return contentDigest(state, record, new Set<string>());
}

function contentDigest(state: any, record: any, stack: Set<string>): string {
  if (stack.has(record.id)) {
    return sha256Canonical({schema: 'self008.scientific-content-cycle.v1', id: record.id});
  }
  stack.add(record.id);
  try {
    const evidenceBasis: any[] = [];
    const recordBasis: any[] = [];
    for (const link of state.links ?? []) {
      if (link.to === record.id && typeof link.from === 'string' && link.from.startsWith('EV-') &&
        ['supports', 'contradicts', 'constrains', 'references'].includes(link.relation)) {
        const evidence = state.evidence.find((item: any) => item.id === link.from);
        if (evidence) evidenceBasis.push({id: evidence.id, integrity: evidence.integrity, relation: link.relation, direction: 'to_record'});
      }
      if (link.from === record.id && typeof link.to === 'string' && link.to.startsWith('EV-') &&
        ['derived_from', 'reproduces'].includes(link.relation)) {
        const evidence = state.evidence.find((item: any) => item.id === link.to);
        if (evidence) evidenceBasis.push({id: evidence.id, integrity: evidence.integrity, relation: link.relation, direction: 'from_record'});
      }
      if (link.from === record.id && ['derived_from', 'reproduces', 'uses_method'].includes(link.relation)) {
        const target = state.records.find((item: any) => item.id === link.to);
        if (target) recordBasis.push({id: target.id, relation: link.relation, contentDigest: contentDigest(state, target, stack)});
      }
    }
    evidenceBasis.sort((a, b) => (a.id + a.relation + a.direction).localeCompare(b.id + b.relation + b.direction));
    recordBasis.sort((a, b) => (a.id + a.relation).localeCompare(b.id + b.relation));
    const content: any = {
      schema: 'self008.scientific-content.v1',
      id: record.id,
      kind: record.kind,
      statement: record.statement,
      scope: record.scope,
      details: record.details,
      evidenceBasis,
      recordBasis,
      ...(record.negativeResult !== undefined ? {negativeResult: record.negativeResult} : {}),
      ...(record.refuted !== undefined ? {refuted: record.refuted} : {}),
    };
    if (record.conditions !== undefined) content.conditions = record.conditions;
    return sha256Canonical(content);
  } finally {
    stack.delete(record.id);
  }
}
