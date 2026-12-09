'use strict';
const {spawnSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const workspace=path.resolve(__dirname,'../..');
const exe=process.env.DSH_EXECUTABLE??'D:\\DeepSeek Harness\\DeepSeek Harness.exe';
const guard=path.join(workspace,'tests','dsh-offline','network-guard.cjs');
const host=process.env.DCO_HOST?path.resolve(process.env.DCO_HOST):path.join(workspace,'tests','dsh-offline','daily-plugin-load.cjs');
const state=fs.mkdtempSync(path.join(os.tmpdir(),'dco-daily-load-'));
const env={SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',ELECTRON_RUN_AS_NODE:'1',DSH_TELEMETRY_DISABLED:'1',DCO_R7_SYNTHETIC_CHILD:'1',
  DSH_HOME:state,HOME:state,USERPROFILE:state,APPDATA:state,LOCALAPPDATA:state,TEMP:state,TMP:state,
  DCO_ASAR_ROOT:path.join(path.dirname(exe),'resources','app.asar','dsh'),
  ...(process.env.COOP_FAST==='1'?{COOP_FAST:'1'}:{}),...(process.env.COOP_REJECT==='1'?{COOP_REJECT:'1'}:{})};
try{
  const r=spawnSync(exe,['--expose-internals','--require',guard,host],{cwd:workspace,env,encoding:'utf8',timeout:30000,windowsHide:true});
  process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');
  if(r.error)throw r.error;
  process.exitCode=r.status??1;
}finally{
  try{fs.rmSync(state,{recursive:true,force:true,maxRetries:10,retryDelay:50});}catch{}
}
