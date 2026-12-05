import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,lstatSync,realpathSync,rmSync,utimesSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {verifyConfigurationEvidence} from '../src/consult/config-evidence.ts';
import {p0Argv} from '../src/consult/p0-manifest.ts';
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const context=(root:string)=>({model:'fixture-model',argvDigest:hash(p0Argv('fixture-model')),coverageDigest:hash('coverage'),managedRoot:join(root,'ClaudeCode'),now:10000000,approvalIssuedAt:10000000});
test('metadata-only configuration evidence detects changes and cannot inspect arbitrary files',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));
  try{
    const path=join(root,'settings.json');writeFileSync(path,'inert configuration');const s=lstatSync(path);
    const evidence={version:1,entries:[{path,exists:true,size:s.size,mtimeMs:s.mtimeMs,ctimeMs:s.ctimeMs}]};
    assert.equal(verifyConfigurationEvidence(evidence,[root],hash(evidence)),true);
    assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash('other')),/denied/);
    const bad={version:1,entries:[{...evidence.entries[0],path:join(root,'credentials.json')}]};
    assert.throws(()=>verifyConfigurationEvidence(bad,[root],hash(bad)),/denied/);
    const absent={version:1,entries:[{path:join(root,'hooks'),exists:false,size:null,mtimeMs:null,ctimeMs:null}]};
    assert.equal(verifyConfigurationEvidence(absent,[root],hash(absent)),true);
    mkdirSync(join(root,'hooks'));assert.throws(()=>verifyConfigurationEvidence(absent,[root],hash(absent)),/denied/);
    writeFileSync(path,'changed inert configuration');assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash(evidence)),/denied/);
  }finally{
    const actual=realpathSync(root),parent=realpathSync(tmpdir());
    assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);
    rmSync(actual,{recursive:true,force:true});
  }
});

test('an existing customization directory requires exact safe-mode and inactivity evidence binding',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));
  try{
    const path=join(root,'plugins');mkdirSync(path);const stat=lstatSync(path),ctx=context(root);
    const entry={path,exists:true,size:stat.size,mtimeMs:stat.mtimeMs,ctimeMs:stat.ctimeMs,disposition:'operator-attested-inactive',
      componentScope:'operator-attested-user-project-only',inactivityEvidenceDigest:ctx.coverageDigest};
    const externalSources=['windows-registry','server-managed'].map(kind=>({kind,assertion:'operator-attested',evidenceDigest:ctx.coverageDigest,observedAt:ctx.now}));
    const evidence={version:1,entries:[entry],externalSources};assert.equal(verifyConfigurationEvidence(evidence,[root],hash(evidence),ctx),true);
    assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash(evidence)),/denied/);
    assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash(evidence),{...ctx,argvDigest:hash('other')}),/denied/);
    const withoutSafeMode=p0Argv(ctx.model).filter(x=>x!=='--safe-mode');
    assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash(evidence),{...ctx,argvDigest:hash(withoutSafeMode)}),/denied/);
    assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash(evidence),{...ctx,coverageDigest:hash('other')}),/denied/);
    const missingExternal={version:1,entries:[entry]};assert.throws(()=>verifyConfigurationEvidence(missingExternal,[root],hash(missingExternal),ctx),/denied/);
    const managedComponent={...evidence,entries:[{...entry,componentScope:'managed'}]};
    assert.throws(()=>verifyConfigurationEvidence(managedComponent,[root],hash(managedComponent),ctx),/denied/);
    const unsupported={...evidence,externalSources:[externalSources[0],{...externalSources[1],assertion:'verified-by-runtime'}]};
    assert.throws(()=>verifyConfigurationEvidence(unsupported,[root],hash(unsupported),ctx),/denied/);
    const unbound={version:1,entries:[{path,exists:true,size:stat.size,mtimeMs:stat.mtimeMs,ctimeMs:stat.ctimeMs}]};
    assert.throws(()=>verifyConfigurationEvidence(unbound,[root],hash(unbound),ctx),/denied/);
    utimesSync(path,new Date('2000-01-01T00:00:00Z'),new Date('2000-01-01T00:00:00Z'));
    assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash(evidence),ctx),/denied/);
  }finally{
    const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());
    assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
  }
});

test('missing configuration ancestors are explicitly bound and creation invalidates evidence',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));
  try{
    const missingAncestor=join(root,'.claude'),path=join(missingAncestor,'settings.json');
    const entry={path,exists:false,size:null,mtimeMs:null,ctimeMs:null,missingAncestor},evidence={version:1,entries:[entry]};
    assert.equal(verifyConfigurationEvidence(evidence,[root],hash(evidence)),true);
    const unbound={version:1,entries:[{path,exists:false,size:null,mtimeMs:null,ctimeMs:null}]};
    assert.throws(()=>verifyConfigurationEvidence(unbound,[root],hash(unbound)),/denied/);
    const outside={version:1,entries:[{...entry,missingAncestor:root}]};assert.throws(()=>verifyConfigurationEvidence(outside,[root],hash(outside)),/denied/);
    mkdirSync(missingAncestor);assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash(evidence)),/denied/);
  }finally{
    const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());
    assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
  }
});

test('missing-ancestor evidence cannot traverse an aliased directory',(t)=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));
  try{
    const target=join(root,'target'),alias=join(root,'alias');mkdirSync(target);
    try{symlinkSync(target,alias,process.platform==='win32'?'junction':'dir');}
    catch(e){if(['EPERM','EACCES','ENOTSUP'].includes((e as NodeJS.ErrnoException).code??'')){t.skip('directory alias fixture unavailable');return;}throw e;}
    const missingAncestor=join(alias,'.claude'),path=join(missingAncestor,'settings.json');
    const evidence={version:1,entries:[{path,exists:false,size:null,mtimeMs:null,ctimeMs:null,missingAncestor}]};
    assert.throws(()=>verifyConfigurationEvidence(evidence,[root],hash(evidence)),/denied/);
    const managedAlias=join(root,'ClaudeCode');symlinkSync(target,managedAlias,process.platform==='win32'?'junction':'dir');
    const managedPath=join(managedAlias,'managed-settings.json');
    const managedEvidence={version:1,entries:[{path:managedPath,exists:false,size:null,mtimeMs:null,ctimeMs:null}]};
    assert.throws(()=>verifyConfigurationEvidence(managedEvidence,[root],hash(managedEvidence),{...context(root),programFilesRoot:root}),/denied/);
  }finally{
    const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());
    assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
  }
});

test('only the exact Windows managed-file location is accepted; managed directories cannot be declared inactive',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));
  try{
    const ctx=context(root),managed=ctx.managedRoot;
    const entries=['managed-settings.json','managed-mcp.json','managed-settings.d'].map(name=>({path:join(managed,name),exists:false,size:null,mtimeMs:null,ctimeMs:null,missingAncestor:managed}));
    const evidence={version:1,entries};assert.equal(verifyConfigurationEvidence(evidence,[root],hash(evidence),ctx),true);
    const wrong={version:1,entries:[{...entries[0],path:join(root,'other','managed-settings.json'),missingAncestor:join(root,'other')}]};
    assert.throws(()=>verifyConfigurationEvidence(wrong,[root],hash(wrong),ctx),/denied/);
    mkdirSync(managed);mkdirSync(join(managed,'managed-settings.d'));const s=lstatSync(join(managed,'managed-settings.d'));
    const active={version:1,entries:[{path:join(managed,'managed-settings.d'),exists:true,size:s.size,mtimeMs:s.mtimeMs,ctimeMs:s.ctimeMs,
      disposition:'operator-attested-inactive',inactivityEvidenceDigest:ctx.coverageDigest}]};
    assert.throws(()=>verifyConfigurationEvidence(active,[root],hash(active),ctx),/denied/);
    for(const nonFile of ['HKLM:\\SOFTWARE\\Policies\\ClaudeCode','https://invalid.example/managed-settings.json']){
      const other={version:1,entries:[{path:nonFile,exists:false,size:null,mtimeMs:null,ctimeMs:null}]};assert.throws(()=>verifyConfigurationEvidence(other,[root],hash(other),ctx),/denied/);
    }
  }finally{
    const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());
    assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
  }
});

test('Program Files is restricted to exact managed locations even when roots overlap',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));
  try{
    const programFiles=join(root,'Program Files');mkdirSync(programFiles);
    const ctx={...context(programFiles),programFilesRoot:programFiles},managed=ctx.managedRoot;
    const missing=(path:string,missingAncestor:string)=>({path,exists:false,size:null,mtimeMs:null,ctimeMs:null,missingAncestor});
    for(const name of ['managed-settings.json','managed-mcp.json','managed-settings.d']){
      const doc={version:1,entries:[missing(join(managed,name),managed)]};
      assert.equal(verifyConfigurationEvidence(doc,[root],hash(doc),ctx),true);
    }
    for(const name of ['settings.json','plugins','hooks','skills','managed-settings.json']){
      const doc={version:1,entries:[missing(join(programFiles,'unrelated',name),join(programFiles,'unrelated'))]};
      assert.throws(()=>verifyConfigurationEvidence(doc,[root,programFiles],hash(doc),ctx),/denied/);
    }
    const managedPlugin={version:1,entries:[missing(join(managed,'plugins'),managed)]};
    assert.throws(()=>verifyConfigurationEvidence(managedPlugin,[root],hash(managedPlugin),ctx),/denied/);
    mkdirSync(managed);const path=join(managed,'managed-settings.json');writeFileSync(path,'inert');const s=lstatSync(path);
    const present={version:1,entries:[{path,exists:true,size:s.size,mtimeMs:s.mtimeMs,ctimeMs:s.ctimeMs}]};
    assert.equal(verifyConfigurationEvidence(present,[root],hash(present),ctx),true);
    const contradictory={version:1,entries:[missing(path,managed)]};
    assert.throws(()=>verifyConfigurationEvidence(contradictory,[root],hash(contradictory),ctx),/denied/);
  }finally{
    const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());
    assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
  }
});

test('host admission requires separately attested registry and server sources',()=>{
  const root=mkdtempSync(join(tmpdir(),'dco-consult-'));
  try{
    const path=join(root,'settings.json'),entry={path,exists:false,size:null,mtimeMs:null,ctimeMs:null},ctx={...context(root),requireExternalSources:true};
    const missing={version:1,entries:[entry]};assert.throws(()=>verifyConfigurationEvidence(missing,[root],hash(missing),ctx),/denied/);
    const externalSources=['windows-registry','server-managed'].map(kind=>({kind,assertion:'operator-attested',evidenceDigest:ctx.coverageDigest,observedAt:ctx.now}));
    const attested={version:1,entries:[entry],externalSources};assert.equal(verifyConfigurationEvidence(attested,[root],hash(attested),ctx),true);
    const partial={...attested,externalSources:[externalSources[0]]};assert.throws(()=>verifyConfigurationEvidence(partial,[root],hash(partial),ctx),/denied/);
    const duplicate={...attested,externalSources:[externalSources[0],externalSources[0]]};assert.throws(()=>verifyConfigurationEvidence(duplicate,[root],hash(duplicate),ctx),/denied/);
    const stale={...attested,externalSources:[{...externalSources[0],observedAt:ctx.now-3600001},externalSources[1]]};
    assert.throws(()=>verifyConfigurationEvidence(stale,[root],hash(stale),ctx),/denied/);
    const future={...attested,externalSources:[externalSources[0],{...externalSources[1],observedAt:ctx.now+1}]};
    assert.throws(()=>verifyConfigurationEvidence(future,[root],hash(future),ctx),/denied/);
    assert.throws(()=>verifyConfigurationEvidence(attested,[root],hash(attested),{...ctx,approvalIssuedAt:ctx.now-1}),/denied/);
  }finally{
    const actual=realpathSync(root),parent=realpathSync(tmpdir());assert.equal(actual.slice(0,parent.length+1).toLowerCase(),(parent+sep).toLowerCase());
    assert.match(actual.slice(parent.length+1),/^dco-consult-[A-Za-z0-9]+$/);rmSync(actual,{recursive:true,force:true});
  }
});
