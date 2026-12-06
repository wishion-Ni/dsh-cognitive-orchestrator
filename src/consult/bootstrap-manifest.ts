import {createHash} from 'node:crypto';
import {p0Argv,P0_EXECUTABLE_SHA256,P0_EXECUTABLE_VERSION,P0_LIMITS} from './p0-manifest.ts';

// Public candidate only; this is not an approval or a real capability.
// The excerpt comes from src/contracts.ts at the pinned accepted main commit.
export const BOOTSTRAP_SOURCE_COMMIT='ffab75a1c00c4727b5114facc769e2389af6c8e5';
export const BOOTSTRAP_MODEL='claude-sonnet-4-6';
export const BOOTSTRAP_INPUT=`Consider these public validation rules from DCO's validateUsage function:

if (u.source !== 'actual' && u.actualBilling !== null) throw Error('billing is not actual');
if (u.source === 'unknown' && (u.coverage !== 'unknown' || [u.inputTokens, u.outputTokens, u.reasoningTokens, u.estimatedCost, u.actualBilling].some(x => x !== null))) throw Error('unknown values invented');

Assume all other required fields are valid, source is 'unknown', coverage is 'unknown', all token and estimated-cost values are null, and actualBilling is 0. Is this Usage accepted? Explain which rules apply and why zero must not be treated as unknown.\n`;
export const BOOTSTRAP_INPUT_SHA256='6c2403e4130edfd18e9d8b37ee95be99f5f0f4f544badd9776fe3cf4e576fd2f';
if(createHash('sha256').update(BOOTSTRAP_INPUT,'utf8').digest('hex')!==BOOTSTRAP_INPUT_SHA256)throw Error('bootstrap candidate mismatch');
export const BOOTSTRAP_CANDIDATE=Object.freeze({sourceCommit:BOOTSTRAP_SOURCE_COMMIT,sourcePath:'src/contracts.ts',model:BOOTSTRAP_MODEL,
  executableVersion:P0_EXECUTABLE_VERSION,executableDigest:P0_EXECUTABLE_SHA256,argv:p0Argv(BOOTSTRAP_MODEL),limits:P0_LIMITS,inputDigest:BOOTSTRAP_INPUT_SHA256});
