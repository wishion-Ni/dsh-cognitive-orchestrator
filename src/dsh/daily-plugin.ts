import {dailyRoot,handleDailyCommand} from '../consult/daily-host.ts';
import {getTelemetryStore} from '../telemetry/current.ts';

// Host-only Daily entry. It registers one human command; it exposes no model
// tool and creates no state until a human invokes /dco consult. Daily remains
// off unless a validated policy and current enablement exist.
// A Loader entry context exposes a service only when it is injected. dailyContext
// reads these core services; omitting one made GUI dry-run fail as SESSION_MISMATCH.
// Optional retention services are probed with a guarded ctx.get below.
export const inject=['commands','tools','llm','workingDirectory','agentDefaultModel'];

export function apply(ctx:any,testOptions?:{root?:string;deps?:any}){
  if(!ctx||typeof ctx.commands?.register!=='function')throw Error('daily command host unavailable');
  const testGuard=!!(globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild;
  const hasTestOptions=!!testOptions&&(Object.hasOwn(testOptions,'root')||Object.hasOwn(testOptions,'deps'));
  if(hasTestOptions&&!testGuard)throw Error('daily test options denied');
  const configuredRoot=hasTestOptions?testOptions.root:undefined;
  const deps=hasTestOptions?testOptions.deps:undefined;
  const dispose=ctx.commands.register({
    name:'dco',
    description:'DCO bounded Claude consultation (human-initiated; Daily is default-off).',
    input:{hint:'ready | consult [--dry-run] [--mode review] <task> | status | enable | disable | expert status|enable|disable|refresh | policy template|validate|install|update|renew | stats [session|last|today|week] | stats clear | feedback <proposalId> <0-4>'},
    async handler(invocation:any){
      const raw=String(invocation.rawInput??'').trim();
      if(/^(stats|feedback)(?:\s|$)/.test(raw)){
        const telemetry=getTelemetryStore();
        if(!telemetry)return {kind:'error' as const,text:'DCO telemetry is not loaded. Install the independent @dco/dsh-telemetry bundle.'};
        return telemetry.command(raw, invocation.agent?.session?.id);
      }
      const root=configuredRoot??dailyRoot();
      const result=await handleDailyCommand({ctx,agent:invocation.agent,line:invocation.rawInput,signal:invocation.signal,root,deps});
      return result.kind==='success'?{kind:'success' as const,text:result.text}:{kind:'error' as const,text:result.text};
    },
  });
  if(typeof ctx.effect==='function')ctx.effect(()=>dispose);
  return dispose;
}
