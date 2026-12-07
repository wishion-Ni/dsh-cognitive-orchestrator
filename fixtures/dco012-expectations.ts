// Frozen author-created expected labels, consumed only after candidate evaluation.
export const expected={
 'early-return.clean':'verified_correct','early-return.wrong':'verified_defective',
 'causation.clean':'verified_correct','causation.wrong':'verified_defective',
 'median.clean':'verified_correct','median.equivalent':'verified_correct','median.sign':'verified_defective',
 'fraction.equivalent':'verified_correct','fraction.wrong':'verified_defective',
 'identity-function.clean':'verified_correct','identity-function.wrong':'verified_defective','identity-function.missing':'partial',
 'preconditions.clean':'verified_correct','preconditions.missing':'partial','preconditions.duplicate':'unverifiable',
 'partial.clean':'verified_correct','partial.incomplete':'partial',
 'malformed.clean':'verified_correct','malformed.contradictory':'unverifiable','malformed.invalid':'unverifiable',
 'unsupported.unverifiable':'unverifiable','out-of-scope.unscored':'not_applicable',
 'binding.clean':'verified_correct','binding.forged-attempt':'binding_rejected','binding.stale-revision':'binding_rejected',
 'binding.artifact':'binding_rejected','binding.digest':'binding_rejected'
};
