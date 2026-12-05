import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import {digest,type TaskPacket} from '../src/contracts.ts';
import {SyntheticConsultSession,syntheticPacketDigest} from '../src/consult/synthetic-session.ts';
import {SyntheticReleaseAuthority} from '../src/dsh/release.ts';

// This example uses only a disposable synthetic ledger and the pinned fixture.
const now=Date.now();
const grant={id:'example-grant',resource:'inert-resource' as const,authority:'synthetic-authority' as const,purpose:'offline-test' as const,
  classification:'public-synthetic' as const,scope:'P0-no-tools' as const,recipient:'synthetic-coordinator' as const,
  agent:'synthetic-agent' as const,session:'example-session',envelope:'synthetic-echo-only' as const,generation:1,expiresAt:now+60000,revoked:false,capacity:2,maxTasks:2,overlap:true,bootstrapManifestDigest:null,retained:[],allowedTargets:['coordinator','result-observer','session-history']};
const evidence=['authority','configuration','economic','route','disclosure'].map(kind=>({kind,source:'example-fixture',provenance:'synthetic',
  resource:grant.resource,purpose:grant.purpose,observedAt:now-1000,expiresAt:now+60000,status:'current' as const,complete:true,invalidated:false}));
const packet=(taskId:string,text:string):TaskPacket=>({taskId,baseline:'synthetic-baseline',logicalId:'logical-'+taskId,attemptId:randomUUID(),
  resourceId:grant.resource,provider:'synthetic-process',adapterVersion:'synthetic-v1',grantId:grant.id,inputHashes:{input:digest(text)},
  inputContents:{input:text},reviewTarget:null,reviewContent:null,effectiveScope:[],deadline:new Date(now+60000).toISOString(),
  request:{mode:'consult',objective:'synthetic demonstration',bottleneck:'synthetic question',facts:[],inputRefs:['input'],requestedScope:[],acceptanceCriteria:['exact echo']}});
const packets=[packet('one','first synthetic consultation'),packet('two','second synthetic consultation')];
const entries=Object.fromEntries(packets.map(p=>[p.taskId,{packetDigest:syntheticPacketDigest(p),input:p.inputContents.input,distinctness:p.taskId}]));
const root=realpathSync(mkdtempSync(join(tmpdir(),'dco-r15-example-')));
const runtime=new SyntheticConsultSession(root,'create',grant,evidence,entries);
try{
  for(const p of packets){
    const session={id:grant.session,snapshotEvents:()=>[]},agent={id:grant.agent,session},token=Symbol('synthetic'),signal=new AbortController().signal;
    const binding={taskId:p.taskId,classification:'synthetic',grantId:grant.id,generation:grant.generation};
    const authority=new SyntheticReleaseAuthority({agent,session,task:p.taskId,route:{provider:'dco-scripted',model:'synthetic'},
      cwd:'synthetic-cwd',config:'synthetic-config',readCwd:()=> 'synthetic-cwd',readConfig:()=> 'synthetic-config',now:()=>Date.now(),
      releaseExpires:grant.expiresAt,executionExpires:grant.expiresAt,classification:'synthetic',expectedBinding:binding,
      allowedTargets:['session-history','result-observer','coordinator']});
    try{
      authority.admit({agent,session,token,task:p.taskId,signal});authority.claimDispatch({agent,session,token,signal});
      const result=await runtime.consult(p);
      if(result.status!=='usable_synthetic')throw Error('synthetic consultation unavailable');
      const released=runtime.releaseToScriptedHost(result.attempt,p,{authority,agent,session,token});
      console.log(JSON.stringify({task:p.taskId,recipient:session.id,result:JSON.parse(released.json).text,attempt:result.attempt}));
    }finally{authority.dispose();}
  }
  console.log(JSON.stringify({durableAttempts:runtime.state().attempts.length,releases:runtime.state().releases.length}));
}finally{
  runtime.close();const parent=realpathSync(tmpdir());
  if(root.slice(0,parent.length+1).toLowerCase()!==(parent+sep).toLowerCase()||!/^dco-r15-example-[A-Za-z0-9]+$/.test(root.slice(parent.length+1)))throw Error('unsafe example cleanup');
  rmSync(root,{recursive:true,force:true});
}
