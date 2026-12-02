import {SyntheticReleaseAuthority} from './release.ts';

// A scripted adapter only: it contains no network provider and accepts no
// model-selected authority. The launcher privately owns getBinding and script.
export function createGuardedSyntheticAdapter(BaseAdapter,getBinding,script,{LlmError,retryPolicy}={}) {
  if(typeof BaseAdapter!=='function'||typeof getBinding!=='function'||typeof script!=='function')throw Error('trusted synthetic adapter wiring required');
  return new class extends BaseAdapter {
    providerRetryPolicy(){return retryPolicy;}
    async *stream(options) {
      try {
        const binding=getBinding();
        if(!binding||!(binding.authority instanceof SyntheticReleaseAuthority)||
          !binding.agent||binding.agent.session!==binding.session||options.sessionId!==binding.session.id)throw Error('execution identity denied');
        binding.authority.checkExecution({agent:binding.agent,session:binding.session,provider:options.provider,model:options.model,purpose:binding.purpose,signal:options.signal});
      } catch(error) {
        // AUTH is deliberately outside the synthetic native retryable set.
        if(typeof LlmError==='function')throw new LlmError('synthetic execution authorization denied','AUTH');
        throw error;
      }
      // Script sees the assembled request only after the independent check.
      yield* script(options);
    }
  }();
}
