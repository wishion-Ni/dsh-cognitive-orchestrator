'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
assert.ok(globalThis.__DCO_OFFLINE_GUARD__);
const base=process.env.DCO_ASAR_ROOT+'/node_modules/@deepseek-ai/';
const {Context}=require(base+'cordis/lib/index.js');
const persistence=require(base+'dsh-session-persistence-jsonl/lib/index.js');
const {SESSION_FORMAT_VERSION}=require(base+'dsh-session/lib/index.js');
const {seedNativeSession}=require('../../src/dsh/session-seed.ts');
const id='session-inert-123',root=path.join(process.env.DSH_HOME,'sessions'),ctx=new Context();
(async()=>{try{
 await seedNativeSession(ctx,persistence,root,id,process.cwd(),SESSION_FORMAT_VERSION);
 const h=await ctx.sessionPersistence.open(id,'read');
 try{const data=await h.read();assert.equal(data.events.length,0);}finally{await h.close();}
 const second=new Context();try{await assert.rejects(seedNativeSession(second,persistence,root,id,process.cwd(),SESSION_FORMAT_VERSION));}finally{await second.fiber.dispose();}
 assert.throws(()=>require('node:net').connect(1,'127.0.0.1'),/offline guard/);
 console.log(JSON.stringify({emptySession:true,duplicateDenied:true,modelCalls:0,guard:globalThis.__DCO_OFFLINE_GUARD__.blocked}));
}finally{await ctx.fiber.dispose();}})().catch(e=>{console.error(e.stack);process.exitCode=1;});
