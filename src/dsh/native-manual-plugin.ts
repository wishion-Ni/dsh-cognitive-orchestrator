import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join} from 'node:path';
import {createRequire} from 'node:module';
import {loadFixedManualHost} from '../consult/manual-host.ts';
import {createManualDshComponents} from './manual-host.ts';
import {createInspectionDcoTool} from './managed-tool.ts';

// Native DSH plugin entry. The profile owns configuration and mounting;
// no model-controlled request can select the backend or host evidence.
export const inject=['tools','llm','agents','workingDirectory','subagents'];
export function nativeContextDigestInput(ctx:any,agent:any){
 const forbidden=['sessionController','typertGateway','remoteAccess','sdkSessionActivation','pluginManager','configEditor','compaction'];
 const services=forbidden.map(name=>[name,!!ctx.get(name)]);
 if(services.some(([,present])=>present)||ctx.subagents.getProvider('fork')||ctx.subagents.getProvider('dco'))throw Error('DSH handling envelope denied');
 const selection=agent.model.current();
 if(!selection||typeof selection.provider!=='string'||typeof selection.model!=='string')throw Error('DSH route unavailable');
 const retention=['sessionPersistence','sessionQuery','sessionProjections','storage','attachment'].map(name=>[name,!!ctx.get(name)]);
 const tools=ctx.tools.schemas(agent).sort((a:any,b:any)=>a.name.localeCompare(b.name));
 if(tools.some((tool:any)=>!['dco_delegate','working_directory','skill'].includes(tool.name))||!tools.some((tool:any)=>tool.name==='dco_delegate'))throw Error('DSH tool envelope denied');
 return JSON.stringify({selection,tools,
  providers:ctx.llm.listProviders(),forbidden:services,retention});
}
export function attachNativeManual(ctx:any,components:any){
 if(!ctx||typeof ctx.on!=='function'||!ctx.workingDirectory||!components||typeof components.bindAgent!=='function')throw Error('DSH startup denied');
 let bound=false;
 components.apply(ctx);
 ctx.on('agent/created',({agent}:any)=>{
  if(bound||!agent?.session)throw Error('DSH agent denied');
  if(process.env.DCO_MANUAL_INSPECTION==='1'){
   const context=nativeContextDigestInput(ctx,agent);
   process.stdout.write('DCO_PROFILE_CONTEXT '+Buffer.from(context,'utf8').toString('base64')+'\n');
   if((globalThis as any).__DCO_OFFLINE_GUARD__){(globalThis as any).__DCO_NATIVE_INSPECTED__=context;(globalThis as any).__DCO_CLI_NOTIFY__?.();}
   throw Error('DCO_PROFILE_INSPECTION_COMPLETE');
  }
  components.bindAgent(agent,(session:any)=>ctx.workingDirectory.get(session),()=>nativeContextDigestInput(ctx,agent));
  bound=true;
 });
 ctx.effect(()=>()=>components.dispose(),'dco-manual-cleanup');
}
// Installed only in an explicitly prepared private profile. Issuance is
// code-disabled before the private root, evidence, or DSH adapter is read.
export function apply(ctx:any){
 if(process.env.DCO_SETUP_INSPECTION==='1'){
  const fence=(globalThis as any).__DCO_SETUP_INSPECTION__;
  if(!fence||typeof fence.verify!=='function'||fence.verify()!==true||typeof fence.verifyRuntime!=='function'||fence.verifyRuntime(ctx.llm)!==true||process.env.DCO_MANUAL_INSPECTION!=='1')throw Error('DSH setup inspection denied');
  const dshRoot=join(dirname(process.execPath),'resources','app.asar','dsh');
  const requireFromDsh=createRequire(join(dshRoot,'package.json')),{defineTool}=requireFromDsh('@deepseek-ai/dsh-tools');
  const components={apply(c:any){return c.tools.register(createInspectionDcoTool(defineTool));},
   bindAgent(){throw Error('DSH setup binding denied');},dispose(){}};
  attachNativeManual(ctx,components);return;
 }
 if((globalThis as any).__DCO_OFFLINE_GUARD__?.r7SyntheticChild===true&&process.versions.electron){
  const requireFixture=createRequire(import.meta.url),{fixture}=requireFixture('../../fixtures/synthetic.ts');
  const {createInertManualBackend}=requireFixture('../providers/manual-inert.ts');
  const {createInertManualDshComponents}=requireFixture('./manual-host.ts');
  const f=fixture(),host=f.options.host,grant=f.options.grant,cap=f.options.capability;
  Object.assign(host,{provider:'manual-inert',resourceId:'manual-inert-resource',adapterVersion:'manual-inert-v1'});
  Object.assign(grant,{provider:host.provider,resourceId:host.resourceId,adapterVersion:host.adapterVersion});
  Object.assign(cap,{provider:host.provider,adapterVersion:host.adapterVersion});
  const dshRoot=join(dirname(process.execPath),'resources','app.asar','dsh');
  const requireFromDsh=createRequire(join(dshRoot,'package.json')),{defineTool}=requireFromDsh('@deepseek-ai/dsh-tools');
  const mode=process.env.DCO_R7_TEST_MODE;if(!['normal','exit-nonzero','hang','inspect'].includes(mode??''))throw Error('inert CLI mode denied');
  const backend=createInertManualBackend(mode==='inspect'?'normal':mode),components=createInertManualDshComponents(f.options,defineTool,backend);
  const previous=(globalThis as any).__DCO_NATIVE_INERT_TESTS__??[];previous.push({backend,components});(globalThis as any).__DCO_NATIVE_INERT_TESTS__=previous;
  attachNativeManual(ctx,components);return;
 }
 const host=loadFixedManualHost('manual');
 const st=lstatSync(process.execPath);
 if(!st.isFile()||st.isSymbolicLink()||realpathSync(process.execPath).toLowerCase()!==host.record.dshExecutable.toLowerCase()||
  createHash('sha256').update(readFileSync(process.execPath)).digest('hex')!==host.record.dshExecutableDigest)throw Error('DSH runtime denied');
 const bundle=JSON.parse(readFileSync(join(host.root,'manual-evidence.json'),'utf8'));
 if(!bundle.controllerOptions)throw Error('DSH host options unavailable');
 const dshRoot=join(dirname(process.execPath),'resources','app.asar','dsh');
 const requireFromDsh=createRequire(join(dshRoot,'package.json'));
 const {defineTool}=requireFromDsh('@deepseek-ai/dsh-tools');
 const components=createManualDshComponents(bundle.controllerOptions,defineTool);
 attachNativeManual(ctx,components);
}
