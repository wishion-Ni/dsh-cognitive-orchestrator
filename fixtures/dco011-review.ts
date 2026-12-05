import {canonical} from '../src/contracts.ts';
import {review} from '../src/evidence.ts';

// This fixture uses the controller's own current packet and candidate as the
// authority for identity. A proposed review never supplies its expected target.
export function checkSyntheticReview(controller,proposed) {
  const packet=controller.inspectSyntheticTransfer();
  if(!packet)throw Error('trusted attempt unavailable');
  const candidate=controller.projectCandidate(packet.logicalId,packet.attemptId);
  if(candidate.logicalId!==packet.logicalId||candidate.attemptId!==packet.attemptId)
    throw Error('candidate attempt mismatch');
  if(canonical([...proposed.criteria].sort())!==canonical([...packet.request.acceptanceCriteria].sort()))
    throw Error('review criteria mismatch');
  const identity=Object.freeze({logicalId:packet.logicalId,attemptId:packet.attemptId});
  return review(candidate.manifest,proposed,'implementer',identity);
}
