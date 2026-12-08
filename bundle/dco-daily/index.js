// Linked local bundle: keep the implementation in src/ so the verified
// Manual modules and this Daily layer share one source tree. Install the
// repository directory, not a copied snapshot, unless the bundle is rebuilt.
export {apply, inject} from '../../src/dsh/daily-plugin.ts';
