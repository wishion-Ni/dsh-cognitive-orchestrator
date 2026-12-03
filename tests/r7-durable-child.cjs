'use strict';
const {fixture}=require('../fixtures/synthetic.ts');
const {DurableOfflineCoordinator}=require('../src/durable.ts');
const {createR7SyntheticBackend,r7Identity}=require('../src/providers/r7-synthetic.ts');
(async()=>{
 const f=fixture();Object.assign(f.options.host,r7Identity);Object.assign(f.options.grant,r7Identity);
 const {mockOnly,...capability}=f.options.capability;f.options.capability={...capability,provider:r7Identity.provider,adapterVersion:r7Identity.adapterVersion,syntheticProcessOnly:true};
 const backend=createR7SyntheticBackend('invalid-utf8');const d=new DurableOfflineCoordinator(process.argv[2],{...f.options,syntheticBackend:backend},null,null,'create');
 const result=await d.submit(f.request);if(result.status!=='unknown_in_flight')throw Error('expected unknown');console.log('synthetic unknown');process.exit(77);
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
