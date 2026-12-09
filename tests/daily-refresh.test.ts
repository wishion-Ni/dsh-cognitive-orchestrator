import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {canonical} from '../src/contracts.ts';
import {handleDailyCommand} from '../src/consult/daily-host.ts';
import {prepareDailyPolicy} from '../scripts/prepare-daily-policy.ts';
import {officialClientObservationDigest,officialClientProvenanceDigest} from '../src/consult/config-evidence.ts';
import {canonicalLedger,dailyPolicy,depsFor,observeResponse,sha,workspace} from './fixtures/daily.ts';

function freshEvidence(ws:any,old:any,now:number){
  const configuration=structuredClone(old.configuration);
  const server=configuration.externalSources.find((s:any)=>s.kind==='server-managed');
  const windows=configuration.externalSources.find((s:any)=>s.kind==='windows-registry');
  server.observedAt=now-2000;server.applicableAt=now-1000;
  server.reportDigest=sha('fresh-doctor-report');
  server.provenanceDigest=officialClientProvenanceDigest(server.reportDigest,server.observedAt);
  server.observationDigest=officialClientObservationDigest(server);
  windows.observedAt=now-3000;windows.applicableAt=now-1000;
  const economic=structuredClone(old.economicEvidence);
  economic.confirmedAt=now-2000;economic.sourceDigest=sha('fresh-owner-confirmation');
  economic.limitations='Synthetic fresh owner evidence is not a billing guarantee.';
  const attestations=old.attestations.map((a:any)=>({...a,observedAt:now-2000}));
  const approval={policyAdopted:true,resourceAuthorized:true,nativeRoute:true,noTools:true,retentionApproved:true,
    noMaterialConflict:true,residualRiskAuthorized:true,allocationAuthorized:true,manualApproved:true,implementationReviewed:true,
    disclosureAuthorized:true,resourceDigest:old.resourceDigest,executable:old.executable,executableDigest:old.executableDigest,
    model:old.model,executableVersion:old.executableVersion,configurationDigest:sha(JSON.stringify(configuration)),
    coordinatorProvider:old.coordinatorProvider,coordinatorModel:old.coordinatorModel,
    coverageDigest:old.coverageDigest,responseEvidenceDigest:old.responseCompatibility.resultDigest,
    economicEvidence:economic,baseline:old.baseline};
  return {approval,configuration,attestations};
}

function expirePolicy(ws:any,now:number){
  const inputDigest=sha(canonical({scope:'daily-public-safe-text'}));
  const sessionDigest=sha(canonical({scope:'daily-caller-session'}));
  const dshConfigDigest=sha(canonical({scope:'daily-caller-context'}));
  const old=dailyPolicy(ws.folders,now-7200000,{inputDigest,sessionDigest,dshConfigDigest});
  writeFileSync(join(ws.daily,'policy.json'),JSON.stringify(old),'utf8');
  observeResponse(ws.folders,old);
  return old;
}

function prepared(ws:any,old:any,now:number){
  const evidence=freshEvidence(ws,old,now);
  return prepareDailyPolicy(evidence,{responseObservedAt:old.responseCompatibility.observedAt,
    implementationReview:sha('fresh-implementation-review'),reviewObservedAt:now,now,cooperativeAuthorized:true,
    folders:ws.folders});
}

test('expired observation -> synthetic fresh evidence -> prepare -> update -> ready',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=expirePolicy(ws,now);
    const next=prepared(ws,old,now).policy,path=join(ws.base,'fresh-policy.json');
    writeFileSync(path,JSON.stringify(next),'utf8');
    const h={ctx:{} as any,agent:{session:{id:'refresh-session'}} as any};
    const deps={...depsFor(ws,canonicalLedger(ws.folders)),verifyRoot:false,verifyExecutable:()=>{}};
    const update=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy update '+path,signal:new AbortController().signal,root:ws.daily,deps});
    assert.equal(update.kind,'success',update.text);
    const current=JSON.parse(readFileSync(join(ws.daily,'policy.json'),'utf8'));
    const server=current.configuration.externalSources.find((s:any)=>s.kind==='server-managed');
    assert.ok(server.observedAt>old.configuration.externalSources.find((s:any)=>s.kind==='server-managed').observedAt);
    assert.equal(server.observationDigest,officialClientObservationDigest(server));
    assert.equal(existsSync(join(ws.daily,'policies',sha(canonical(old))+'.json')),true,'old policy archived');
    const ready=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'ready',signal:new AbortController().signal,root:ws.daily,deps});
    assert.equal(ready.kind,'success',ready.text);
    assert.equal(existsSync(join(ws.daily,'daily.enabled')),true);
    assert.equal(existsSync(join(ws.daily,'daily.disabled')),false);
  }finally{ws.cleanup();}
});

test('refresh rejects a changed configuration inventory as material change',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=expirePolicy(ws,now);
    const next=structuredClone(prepared(ws,old,now).policy);
    next.configuration.entries[0].path=join(ws.folders.profile,'other-settings.json');
    next.configurationDigest=sha(JSON.stringify(next.configuration));
    const path=join(ws.base,'changed-config.json');writeFileSync(path,JSON.stringify(next),'utf8');
    const h={ctx:{} as any,agent:{session:{id:'refresh-material'}} as any};
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy update '+path,signal:new AbortController().signal,root:ws.daily,
      deps:{...depsFor(ws,canonicalLedger(ws.folders)),verifyRoot:false,verifyExecutable:()=>{},verifyConfiguration:()=>{}}});
    assert.equal(r.kind,'error');assert.match(r.text,/POLICY_UPDATE_REJECTED: configuration.entries/);
  }finally{ws.cleanup();}
});

test('refresh rejects an older doctor observation instead of fabricating freshness',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=expirePolicy(ws,now),built=prepared(ws,old,now);
    const next=structuredClone(built.policy);
    const server=next.configuration.externalSources.find((s:any)=>s.kind==='server-managed');
    const oldServer=old.configuration.externalSources.find((s:any)=>s.kind==='server-managed');
    server.observedAt=oldServer.observedAt-1000;
    server.provenanceDigest=officialClientProvenanceDigest(server.reportDigest,server.observedAt);
    server.observationDigest=officialClientObservationDigest(server);
    next.configurationDigest=sha(JSON.stringify(next.configuration));
    const path=join(ws.base,'older-doctor.json');writeFileSync(path,JSON.stringify(next),'utf8');
    const h={ctx:{} as any,agent:{session:{id:'refresh-older'}} as any};
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy update '+path,signal:new AbortController().signal,root:ws.daily,
      deps:{...depsFor(ws,canonicalLedger(ws.folders)),verifyRoot:false,verifyExecutable:()=>{},verifyConfiguration:()=>{}}});
    assert.equal(r.kind,'error');assert.match(r.text,/POLICY_UPDATE_REJECTED: source.server-managed.observedAt/);
  }finally{ws.cleanup();}
});

test('refresh rejects a changed economic evidence kind without review',async()=>{
  const ws=workspace();try{
    const now=Date.now(),old=expirePolicy(ws,now),built=prepared(ws,old,now);
    const next=structuredClone(built.policy);
    next.economicEvidence={...next.economicEvidence,kind:'official_control_verified',source:'official_control_evidence',
      assertion:'official_credits_disabled',confirmedAt:now,observedAt:now};
    const path=join(ws.base,'changed-economic.json');writeFileSync(path,JSON.stringify(next),'utf8');
    const h={ctx:{} as any,agent:{session:{id:'refresh-economic'}} as any};
    const r=await handleDailyCommand({ctx:h.ctx,agent:h.agent,line:'policy update '+path,signal:new AbortController().signal,root:ws.daily,
      deps:{...depsFor(ws,canonicalLedger(ws.folders)),verifyRoot:false,verifyExecutable:()=>{},verifyConfiguration:()=>{}}});
    assert.equal(r.kind,'error');assert.match(r.text,/POLICY_UPDATE_REJECTED: economic.kind, economic.source, economic.assertion/);
  }finally{ws.cleanup();}
});
