import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';

let hostAuthorized=true,revokedOnBegin=false,launches=0,records:any[]=[];
const input='synthetic observation input';
const approval={inputDigest:createHash('sha256').update(input).digest('hex'),resourceDigest:'a'.repeat(64),
 grantDigest:'b'.repeat(64),allocationDigest:'c'.repeat(64),executableDigest:'d'.repeat(64),
 executable:'INERT_NOT_EXECUTED',expiresAt:Date.now()+60000};
const host={record:approval,recordDigest:'e'.repeat(64),configurationDigest:'f'.repeat(64),
 root:'INERT_ROOT',argv:[],cwd:'INERT_ROOT',env:{}};
mock.module('../src/consult/manual-host.ts',{namedExports:{loadFixedManualHost:(mode:string)=>{
 assert.equal(mode,'observation');if(!hostAuthorized)throw Error('host denied');return host;
}}});
mock.module('../src/consult/manual-record.ts',{namedExports:{ManualAttemptRecord:class{
 begin(binding:any){records.push({binding});if(revokedOnBegin)hostAuthorized=false;}
 observe(binding:any,digest:any,closure:any,frame:any){records.push({binding,digest,closure,frame});}
 close(){}
}}});
mock.module('node:child_process',{namedExports:{spawn:()=>{
 launches++;return {stdin:{end(){}},on(){},kill(){},stdout:{destroy(){}},stderr:{destroy(){}}};
}}});
mock.module('../src/consult/capture.ts',{namedExports:{captureConsultProcess:async()=>{
 const stdout=Buffer.from(JSON.stringify({type:'result',subtype:'success',is_error:false,result:'INERT_PRIVATE_VALUE'}));
 return {evidence:{executionExit:'successful',localClosure:'observed'},inspect(){return {stdout,stderr:Buffer.alloc(0)};},discard(){}};
}}});
const api=await import('../src/providers/manual-process.ts');

test('observation gate keeps manual closed and demands fixed-host authorization',async()=>{
 assert.equal(api.REAL_MANUAL_ENABLED,false);assert.equal(api.REAL_OBSERVATION_ENABLED,true);
 assert.equal(api.realModeEnabled('observation'),true);assert.equal(api.realModeEnabled('manual'),false);
 assert.equal(api.realModeEnabled('auto'),false);assert.equal(api.realModeEnabled(undefined),false);
 hostAuthorized=false;assert.throws(()=>api.issueOfficialObservationCapability(),/host denied/);
 assert.throws(()=>api.issueOfficialManualCapability(),/disabled/);
 await assert.rejects(()=>api.runOfficialObservation({},input,undefined,randomUUID()),/capability unavailable/);
 assert.equal(launches,0);hostAuthorized=true;
});

test('observation capability cannot issue or run Manual and yields only structural evidence',async()=>{
 const cap=api.issueOfficialObservationCapability();
 assert.throws(()=>api.officialManualBinding(cap),/disabled/);
 await assert.rejects(()=>api.runOfficialManualProcess(cap,input,undefined,randomUUID(),()=>{}),/disabled/);
 const before=launches,result=await api.runOfficialObservation(cap,input,undefined,randomUUID());
 assert.equal(launches,before+1);assert.equal(result.status,'observed');assert.equal('candidate' in result,false);
 assert.ok(!JSON.stringify(result).includes('INERT_PRIVATE_VALUE'));
 assert.equal(result.usage,'unknown');assert.equal(result.billing,'unknown');
 assert.equal(records.at(-1).frame,'object');assert.equal(records.at(-1).closure,'observed');
 await assert.rejects(()=>api.runOfficialObservation(cap,input,undefined,randomUUID()),/capability unavailable/);
});

test('cancellation and revoked host evidence prevent launch after intent',async()=>{
 let before=launches;const controller=new AbortController(),cap=api.issueOfficialObservationCapability();controller.abort();
 const cancelled=await api.runOfficialObservation(cap,input,controller.signal,randomUUID());
 assert.equal(launches,before);assert.equal(cancelled.dispatch,'not_started_locally');
 const cap2=api.issueOfficialObservationCapability();revokedOnBegin=true;
 const revoked=await api.runOfficialObservation(cap2,input,undefined,randomUUID());
 assert.equal(launches,before);assert.equal(revoked.dispatch,'not_started_locally');
 hostAuthorized=true;revokedOnBegin=false;
});
