import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join,resolve} from 'node:path';
const sha=(x:string)=>createHash('sha256').update(x,'utf8').digest('hex');

// Deterministic native profile: ordinary app bundles plus a scoped project
// plugin. A subsequent live review must verify the effective loaded graph.
export function manualProfileArtifacts(route:{provider:string;model:string}){
 if(!route||typeof route.provider!=='string'||typeof route.model!=='string'||
  !/^[A-Za-z0-9._:-]{1,128}$/.test(route.provider)||!/^[A-Za-z0-9._:-]{1,128}$/.test(route.model))throw Error('profile route denied');
 const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),pluginPath=join(repo,'src','dsh','native-manual-plugin.ts'),skillPath=join(repo,'skills','dco-manual');
 const manifest=JSON.stringify({name:'dco-manual-profile',private:true,dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-headless']}}});
 const disabled=['plugin-manager','tool-plugin-manager','hmr','typert-gateway','remote-access','session-title-llm','llm-retry',
  'config-editor','settings','session-telemetry-otel','compaction-basic','command-compact','agent-team','tool-agent-team',
  'subagent-spawn-in-process','subagent-fork-in-process','tool-subagent','tool-subagent-fork','tool-subagent-control',
  'llm-pi-ai','llm-deepseek','tool-bash','tool-pwsh','tool-jobs','tool-fs','tool-fs-search',
  'ptc-runtime','workflow-ptc','tool-workflow','tool-todo','tool-goal','goal','goal-round-driver','command-goal',
  'web','web-search-deepseek','web-deepseek-api','web-fetch-http','tool-web','mcp-resources','tool-executor-ptc',
  'spill-local','spill-policy','tool-result-pruner','image-offload','command-feedback','plan-mode'];
 const patch=JSON.stringify([...disabled.map(id=>({id,disabled:true})),
  {id:'authorization',disabled:false},{id:'credentials',disabled:false},{id:'deepseek-account',disabled:false},{id:'llm-deepseek-account',disabled:false},
  {id:'agent-default-model',config:{provider:route.provider,model:route.model}},
  {id:'skill-filesystem',config:{includeDefaultRoots:false,customSkillDirs:[skillPath],watch:false}},
  {insert:[{id:'dco-manual-native',name:'@dco/dsh-manual',config:{}}]}]);
 const pluginManifest=JSON.stringify({name:'@dco/dsh-manual',version:'1.0.0',private:true,main:'index.cjs',engines:{dsh:'0.2.2-rc.5'}});
 const pluginCode='module.exports=require('+JSON.stringify(pluginPath)+');\n';
 const artifacts=Object.freeze({manifest,patch,pluginManifest,pluginCode});
 return Object.freeze({...artifacts,digest:sha(JSON.stringify(artifacts))});
}
