import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join,resolve} from 'node:path';

const files=['src/contracts.ts','src/evidence.ts','src/run.ts','src/providers/mock.ts','src/providers/manual-backend.ts',
 'src/providers/manual-process.ts','src/providers/manual-response.ts','src/providers/manual-inert.ts','src/consult/capture.ts',
 'src/consult/cancellation.ts','src/consult/file-integrity.ts','src/consult/code-integrity.ts','src/consult/operator.ts','src/consult/config-evidence.ts','src/consult/manual-host.ts','src/consult/manual-manifest.ts',
 'src/consult/manual-record.ts','src/consult/operator-evidence.ts','src/consult/windows-private-root.ts',
 'src/consult/expert-availability.ts',
 'src/providers/claude-launch.ts','src/providers/daily-backend.ts','src/consult/daily-policy.ts','src/consult/daily-process.ts',
 'src/consult/daily-host.ts','src/dsh/daily-plugin.ts','bundle/dco-daily/package.json','bundle/dco-daily/cordis.patch.yml',
 'bundle/dco-daily/index.js','bundle/dco-daily/client.js',
 'src/dsh/coop-tool.ts','bundle/dco-coop/package.json','bundle/dco-coop/cordis.patch.yml','bundle/dco-coop/index.js','bundle/dco-coop/README.md',
 'src/dsh/provider.ts','src/dsh/managed-tool.ts','src/dsh/release.ts','src/dsh/manual-host.ts',
 'src/dsh/native-manual-plugin.ts','src/dsh/recipient-guard.ts','src/dsh/manual-profile.ts','src/dsh/profile-storage.ts',
 'src/dsh/setup-authority.ts','src/dsh/setup-inference-guard.cjs','src/dsh/setup-session-entry.cjs','src/dsh/setup-inspection-entry.cjs','skills/dco/SKILL.md','skills/dco-manual/dco/SKILL.md','skills/dco-cooperative/SKILL.md','src/dsh/session-seed.ts','src/dsh/session-seed-entry.cjs',
 'src/telemetry/contracts.ts','src/telemetry/store.ts','src/telemetry/current.ts','src/dsh/telemetry-plugin.ts',
 'bundle/dco-telemetry/package.json','bundle/dco-telemetry/cordis.patch.yml','bundle/dco-telemetry/index.js','bundle/dco-telemetry/README.md'];
export function implementationDigest(){
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),h=createHash('sha256');
 for(const name of files){const path=join(root,...name.split('/')),stat=lstatSync(path);
  if(!stat.isFile()||stat.isSymbolicLink()||realpathSync(path).toLowerCase()!==path.toLowerCase())throw Error('implementation denied');
  const data=readFileSync(path);h.update(name+'\0'+data.byteLength+'\0');h.update(data);
 }
 return h.digest('hex');
}
