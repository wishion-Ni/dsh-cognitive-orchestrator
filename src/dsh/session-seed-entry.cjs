'use strict';
const {dirname,join}=require('node:path'),{createHash}=require('node:crypto'),{readFileSync}=require('node:fs');
const {loadFixedManualHost}=require('../consult/manual-host.ts');
const {seedNativeSession}=require('./session-seed.ts');
const {verifyWindowsPrivateRoot}=require('../consult/windows-private-root.ts');
let failureStage='authorization_or_identity';
async function main(){
 const host=loadFixedManualHost('manual'),a=host.record;
 if(process.execPath.toLowerCase()!==a.dshExecutable.toLowerCase()||createHash('sha256').update(readFileSync(process.execPath)).digest('hex')!==a.dshExecutableDigest)throw Error('DSH identity denied');
 const bundle=JSON.parse(readFileSync(join(host.root,'manual-evidence.json'),'utf8')),id=bundle.dshSessionId;
 if(typeof id!=='string'||createHash('sha256').update(id).digest('hex')!==a.sessionDigest)throw Error('session denied');
 failureStage='module_loading';
 const runtime=join(dirname(process.execPath),'resources','app.asar','dsh','node_modules','@deepseek-ai');
 const {Context}=require(join(runtime,'cordis','lib','index.js'));
 const persistence=require(join(runtime,'dsh-session-persistence-jsonl','lib','index.js'));
 const {SESSION_FORMAT_VERSION}=require(join(runtime,'dsh-session','lib','index.js'));
 failureStage='authorization_or_identity';
 verifyWindowsPrivateRoot(join(host.root,'dsh-home','sessions'),host.root,[]);
 failureStage='session_or_cleanup';
 const ctx=new Context();
 try{await seedNativeSession(ctx,persistence,join(host.root,'dsh-home','sessions'),id,host.cwd,SESSION_FORMAT_VERSION);}
 finally{await ctx.fiber.dispose();}
 process.stdout.write('{"status":"empty_session_prepared","modelCalls":0}\n');
}
main().catch(()=>{process.stderr.write('DCO_SESSION_FAILURE:'+failureStage+'\n');process.exitCode=1;});
