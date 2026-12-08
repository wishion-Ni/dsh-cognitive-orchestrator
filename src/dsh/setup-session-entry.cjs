'use strict';
const {dirname,join}=require('node:path');
const {digestStableFile}=require('../consult/file-integrity.ts');
const {loadSetupAuthority}=require('./setup-authority.ts');
const {seedNativeSession}=require('./session-seed.ts');
let failureStage='authorization_or_identity';
async function main(){
 const host=loadSetupAuthority(true),a=host.record;
 if(process.execPath.toLowerCase()!==a.dshExecutable.toLowerCase()||digestStableFile(process.execPath)!==a.dshExecutableDigest)throw Error('DSH setup denied');
 failureStage='module_loading';
 const runtime=join(dirname(process.execPath),'resources','app.asar','dsh','node_modules','@deepseek-ai');
 const {Context}=require(join(runtime,'cordis','lib','index.js'));
 const persistence=require(join(runtime,'dsh-session-persistence-jsonl','lib','index.js'));
 const {SESSION_FORMAT_VERSION}=require(join(runtime,'dsh-session','lib','index.js'));
 failureStage='session_or_cleanup';
 const ctx=new Context();try{await seedNativeSession(ctx,persistence,join(host.home,'sessions'),a.sessionId,host.cwd,SESSION_FORMAT_VERSION);}
 finally{await ctx.fiber.dispose();}
 process.stdout.write('{"status":"empty_setup_session_prepared","modelCalls":0}\n');
}
main().catch(()=>{process.stderr.write('DCO_SESSION_FAILURE:'+failureStage+'\n');process.exitCode=1;});
