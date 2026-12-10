import {readFileSync} from 'node:fs';
import {applyProposal} from '../src/project-state/writer.ts';

const [project, proposalPath, reviewPath] = process.argv.slice(2);
const proposal = JSON.parse(readFileSync(proposalPath, 'utf8'));
const review = reviewPath ? JSON.parse(readFileSync(reviewPath, 'utf8')) : undefined;
const hooks = process.env.R2B_CRASH_BEFORE === '1'
  ? {beforeRename: () => process.exit(42)}
  : undefined;
const result = applyProposal(project, proposal, {review, hooks});
process.stdout.write(JSON.stringify(result));
if (result.outcome !== 'committed' && result.outcome !== 'committed_with_cleanup_warning') process.exit(2);
