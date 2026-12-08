'use strict';
const {dirname,join}=require('node:path'),{pathToFileURL}=require('node:url');
const {digestStableFile}=require('../consult/file-integrity.ts'),{loadSetupAuthority}=require('./setup-authority.ts');
const {installInspectionFence}=require('./setup-inference-guard.cjs');
async function main(){
 const host=loadSetupAuthority(true),a=host.record;
 if(process.execPath.toLowerCase()!==a.dshExecutable.toLowerCase()||digestStableFile(process.execPath)!==a.dshExecutableDigest)throw Error('DSH setup denied');
 const base=join(dirname(process.execPath),'resources','app.asar','dsh','node_modules','@deepseek-ai');
 const {LlmRuntime}=require(join(base,'dsh-llm','lib','index.js'));
 const {DeepSeekAdapter}=require(join(base,'dsh-llm-deepseek','lib','index.js'));
 const fence=installInspectionFence(LlmRuntime,DeepSeekAdapter);
 Object.defineProperty(globalThis,'__DCO_SETUP_INSPECTION__',{value:fence,writable:false,configurable:false});
 process.env.DCO_MANUAL_INSPECTION='1';
 const cli=join(base,'dsh','lib','bin.js');
 process.argv=[process.execPath,cli,'--profile','dco-manual','--session-id',a.sessionId,'DCO context inspection'];
 const {runCli}=await import(pathToFileURL(cli).href);
 await runCli();
 if(!fence.verify())throw Error('DSH setup inference fence unavailable');
}
main().catch(()=>{process.stderr.write('DCO setup inspection failed.\n');process.exitCode=1;});
