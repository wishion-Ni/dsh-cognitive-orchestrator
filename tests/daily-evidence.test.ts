import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateConfigurationSources} from '../src/consult/config-evidence.ts';
import {dailyPolicy,workspace} from './fixtures/daily.ts';

function sourcesFor(ws:any,now:number){
  const policy=dailyPolicy(ws.folders,now);
  return {policy,sources:structuredClone(policy.configuration.externalSources)};
}

test('configuration evidence accepts a retained observation with fresh applicability',()=>{
  const ws=workspace();try{
    const now=Date.now(),{policy,sources}=sourcesFor(ws,now);
    const windows=sources.find((s:any)=>s.kind==='windows-registry');
    windows.observedAt=now-7*86400000;windows.applicableAt=now-1000;
    assert.doesNotThrow(()=>validateConfigurationSources(sources,policy,now));
  }finally{ws.cleanup();}
});

test('configuration evidence still accepts the legacy single-timestamp registry source',()=>{
  const ws=workspace();try{
    const now=Date.now(),{policy,sources}=sourcesFor(ws,now);
    const windows=sources.find((s:any)=>s.kind==='windows-registry');
    delete windows.applicableAt;windows.observedAt=now-2000;
    assert.doesNotThrow(()=>validateConfigurationSources(sources,policy,now));
  }finally{ws.cleanup();}
});

test('configuration evidence rejects stale or inverted registry applicability',()=>{
  const ws=workspace();try{
    const now=Date.now(),base=sourcesFor(ws,now);
    const current=()=>structuredClone(base.sources);
    let sources=current();sources.find((s:any)=>s.kind==='windows-registry').applicableAt=now-3600001;
    assert.throws(()=>validateConfigurationSources(sources,base.policy,now));
    sources=current();sources.find((s:any)=>s.kind==='windows-registry').applicableAt=now+1;
    assert.throws(()=>validateConfigurationSources(sources,base.policy,now));
    sources=current();const windows=sources.find((s:any)=>s.kind==='windows-registry');
    windows.observedAt=now-1000;windows.applicableAt=now-2000;
    assert.throws(()=>validateConfigurationSources(sources,base.policy,now));
    sources=current();sources.find((s:any)=>s.kind==='windows-registry').observedAt=now+1;
    assert.throws(()=>validateConfigurationSources(sources,base.policy,now));
  }finally{ws.cleanup();}
});

test('legacy registry evidence still expires after one hour',()=>{
  const ws=workspace();try{
    const now=Date.now(),{policy,sources}=sourcesFor(ws,now);
    const windows=sources.find((s:any)=>s.kind==='windows-registry');
    delete windows.applicableAt;windows.observedAt=now-3600001;
    assert.throws(()=>validateConfigurationSources(sources,policy,now));
  }finally{ws.cleanup();}
});
