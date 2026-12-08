import {dailyRoot,handleDailyCommand} from '../consult/daily-host.ts';

// Host-only Daily entry. It registers one human command; it exposes no model
// tool and creates no state until a human invokes /dco consult. Daily remains
// off unless a validated policy and current enablement exist.
export const inject=['commands'];

export function apply(ctx:any,config?:{root?:string}){
  if(!ctx||typeof ctx.commands?.register!=='function')throw Error('daily command host unavailable');
  const configuredRoot=typeof config?.root==='string'?config.root:undefined;
  const dispose=ctx.commands.register({
    name:'dco',
    description:'DCO bounded Claude consultation (human-initiated; Daily is default-off).',
    input:{hint:'consult [--dry-run] [--mode review] [--read] [--input <file>] <task> | status | enable | disable | policy template|validate|install'},
    async handler(invocation:any){
      const root=configuredRoot??dailyRoot();
      const result=await handleDailyCommand({ctx,agent:invocation.agent,line:invocation.rawInput,signal:invocation.signal,root});
      return result.kind==='success'?{kind:'success' as const,text:result.text}:{kind:'error' as const,text:result.text};
    },
  });
  if(typeof ctx.effect==='function')ctx.effect(()=>dispose);
  return dispose;
}
