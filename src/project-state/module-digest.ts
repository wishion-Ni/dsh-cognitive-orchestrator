import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';

const FILES = [
  'src/project-state/json.ts',
  'src/project-state/jcs.ts',
  'src/project-state/schema.ts',
  'src/project-state/validator.ts',
  'src/project-state/exporter.ts',
  'src/project-state/content.ts',
  'src/project-state/proposal.ts',
  'src/project-state/writer.ts',
  'src/project-state/module-digest.ts',
  'scripts/project-state.ts',
  'schemas/self008/project-state.schema.json',
  'schemas/self008/evidence-reference.schema.json',
  'schemas/self008/handoff.schema.json',
  'schemas/self008/update-proposal.schema.json',
  'schemas/self008/material-review.schema.json',
  'skills/dco-project-state/SKILL.md',
];

export function projectStateModuleDigest(root: string): {digest: string; files: {path: string; bytes: number; sha256: string}[]} {
  const files = FILES.map(path => {
    const bytes = readFileSync(join(root, path));
    return {path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')};
  });
  const manifest = JSON.stringify({schema: 'self008.project-state-module.v1', files});
  return {digest: createHash('sha256').update(manifest, 'utf8').digest('hex'), files};
}
