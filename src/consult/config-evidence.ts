import {createHash} from 'node:crypto';
import {existsSync,lstatSync,realpathSync} from 'node:fs';
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {manualArgv} from './manual-manifest.ts';

// Metadata-only comparison for an operator-reviewed configuration inventory.
// No configuration, credential or authentication file contents are read.
// This checker does not establish that the inventory covers all effective
// configuration sources; that requires separate trusted-host evidence.
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const names=new Set(['settings.json','settings.local.json','managed-settings.json','managed-mcp.json','mcp.json','.mcp.json']);
const absentDirectories=new Set(['hooks','plugins','skills']);
const managedFiles=new Set(['managed-settings.json','managed-mcp.json']);
const managedDirectory='managed-settings.d';

// The host constructs this environment from Windows known folders, not from
// model input or caller-provided environment overrides.
export function manualExecutionEnvironment(folders:any){
 if(!folders||!['profile','appData','localAppData'].every(k=>typeof folders[k]==='string'&&isAbsolute(folders[k])))throw Error('configuration denied');
 const root=join(folders.localAppData,'DCO','consult-private'),cwd=join(root,'work'),temp=join(root,'temp');
 const env=Object.freeze({SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',
  USERPROFILE:folders.profile,APPDATA:folders.appData,LOCALAPPDATA:folders.localAppData,TEMP:temp,TMP:temp});
 return Object.freeze({cwd,temp,env});
}
export function manualEnvironmentDigest(cwd:string,env:any){
 const names=['SystemRoot','WINDIR','PATH','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP'];
 if(typeof cwd!=='string'||!isAbsolute(cwd)||!env||typeof env!=='object'||Array.isArray(env)||
  Object.keys(env).sort().join(',')!==[...names].sort().join(',')||names.some(k=>typeof env[k]!=='string'||!env[k]))throw Error('configuration denied');
 return hash({cwd,env:Object.fromEntries(names.map(k=>[k,env[k]]))});
}
const exact=(v:any,keys:string[])=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const hex=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hour=3600000,day=86400000;
// reportDigest refers to the retained, sanitized operator evidence record;
// it is not a claim that the client's complete private output was recorded.
export function officialClientProvenanceDigest(reportDigest:string,observedAt:number){
 if(!hex(reportDigest)||!Number.isSafeInteger(observedAt)||observedAt<1)throw Error('configuration denied');
 return hash({reportDigest,observedAt});
}
// A diagnostic's original observation is stable; per-execution applicability
// and recipient bindings are separate and remain in the approved config scope.
export function officialClientObservationDigest(source:any){
 if(!source||typeof source!=='object')throw Error('configuration denied');
 return hash({assertion:source.assertion,diagnostic:source.diagnostic,observedAt:source.observedAt,
  resourceDigest:source.resourceDigest,route:source.route,executableDigest:source.executableDigest,
  executableVersion:source.executableVersion,environmentDigest:source.environmentDigest,
  remoteStatus:source.remoteStatus,organizationPolicy:source.organizationPolicy,reportDigest:source.reportDigest,provenanceDigest:source.provenanceDigest,
  limitations:source.limitations,hookCoverage:source.hookCoverage,destinationCoverage:source.destinationCoverage,scope:source.scope});
}
function freshUntil(time:any,limit:number,issued:any,expires:any,now:number){
 return Number.isSafeInteger(time)&&time>0&&Number.isSafeInteger(time+limit)&&time<=issued&&time<=now&&
  now-time<limit&&expires<=time+limit;
}
// Shared by preparation and host verification. The trusted operator's current
// assertions describe applicability; they do not prove unobserved hooks safe.
export function validateConfigurationSources(sources:any,a:any,now:number){
 if(!Array.isArray(sources)||sources.length!==2||!a||!hex(a.coverageDigest)||
  !Number.isSafeInteger(now)||!Number.isSafeInteger(a.issuedAt)||!Number.isSafeInteger(a.expiresAt)||
  a.issuedAt>now||a.expiresAt<=now||a.expiresAt-a.issuedAt>hour)throw Error('configuration denied');
 const seen=new Set<string>();
 for(const source of sources){
  if(!source||!['windows-registry','server-managed'].includes(source.kind)||seen.has(source.kind)||source.evidenceDigest!==a.coverageDigest)throw Error('configuration denied');
  seen.add(source.kind);
  if(source.assertion==='operator-attested'){
   const legacy=exact(source,['kind','assertion','evidenceDigest','observedAt']);
   const applicable=exact(source,['kind','assertion','evidenceDigest','observedAt','applicableAt']);
   if((!legacy&&!applicable)||!Number.isSafeInteger(source.observedAt)||source.observedAt<1||
     source.observedAt>a.issuedAt||source.observedAt>now)throw Error('configuration denied');
   if(legacy){
    // Historical evidence carried one timestamp that meant both the original
    // observation and its bounded applicability. Keep accepting it.
    if(!freshUntil(source.observedAt,hour,a.issuedAt,a.expiresAt,now))throw Error('configuration denied');
   }else{
    // The original observation is retained; a renewal may refresh only the
    // operator's current applicability. It must not fabricate a new observation.
    if(!Number.isSafeInteger(source.applicableAt)||source.applicableAt<source.observedAt||
      !freshUntil(source.applicableAt,hour,a.issuedAt,a.expiresAt,now))throw Error('configuration denied');
   }
   continue;
  }
  if(source.kind!=='server-managed'||source.assertion!=='official_client_observed'||
   !exact(source,['kind','assertion','evidenceDigest','observedAt','applicableAt','resourceDigest','route','executableDigest','executableVersion','environmentDigest','diagnostic','remoteStatus','organizationPolicy','reportDigest','provenanceDigest','observationDigest','limitations','hookCoverage','destinationCoverage','scope','state','changeStatus','compatibility','inputDigest','recipientSessionDigest','recipientContextDigest','implementationDigest','argvDigest'])||
   !['manual','daily'].includes(a.mode)||!hex(a.environmentDigest)||source.environmentDigest!==a.environmentDigest||
   source.resourceDigest!==a.resourceDigest||source.route!=='native_team_subscription'||a.economicEvidence?.route!==source.route||
   source.executableDigest!==a.executableDigest||source.executableVersion!==a.executableVersion||a.executableVersion!=='2.1.334'||
   source.inputDigest!==a.inputDigest||source.recipientSessionDigest!==a.sessionDigest||source.recipientContextDigest!==a.dshConfigDigest||
   source.implementationDigest!==a.implementationDigest||source.argvDigest!==a.argvDigest||
   !hex(source.observationDigest)||source.observationDigest!==officialClientObservationDigest(source)||
   source.diagnostic!=='claude_doctor'||!['reported_none_configured','reported_configured'].includes(source.remoteStatus)||
   !['reported_loaded','not_reported'].includes(source.organizationPolicy)||!hex(source.reportDigest)||!hex(source.provenanceDigest)||
   source.provenanceDigest!==officialClientProvenanceDigest(source.reportDigest,source.observedAt)||
   typeof source.limitations!=='string'||source.limitations.trim().length<24||source.limitations.length>1024||
   source.hookCoverage!=='unknown'||source.destinationCoverage!=='unknown'||source.scope!=='ordinary_public_safe_p0'||
   source.state!=='current'||source.changeStatus!=='no_known_change'||source.compatibility!=='no_known_incompatibility'||
   a.resourceAuthorized!==true||a.residualRiskAuthorized!==true||a.disclosureAuthorized!==true||a.noTools!==true||
   source.applicableAt<source.observedAt||
   !freshUntil(source.observedAt,day,a.issuedAt,a.expiresAt,now)||!freshUntil(source.applicableAt,hour,a.issuedAt,a.expiresAt,now)||
   hash(manualArgv(a.model))!==a.argvDigest)throw Error('configuration denied');
 }
 return true;
}
function samePath(a:string,b:string){return a.toLowerCase()===b.toLowerCase();}
function inside(root:string,path:string){const r=relative(root,path);return r!==''&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r);}
function checkAncestors(path:string,root:string){
  let p=path;
  while(!samePath(p,root)){
    const stat=lstatSync(p);if(!stat.isDirectory()||stat.isSymbolicLink()||!samePath(realpathSync(p),p))throw Error('configuration denied');
    const parent=dirname(p);if(parent===p)throw Error('configuration denied');p=parent;
  }
  const stat=lstatSync(root);if(!stat.isDirectory()||stat.isSymbolicLink()||!samePath(realpathSync(root),root))throw Error('configuration denied');
}
type InactiveContext={model:string;argvDigest:string;coverageDigest:string;managedRoot:string;programFilesRoot?:string;now?:number;approvalIssuedAt?:number;requireExternalSources?:boolean;approval?:any};
export function verifyConfigurationEvidence(evidence:unknown,allowedRoots:readonly string[],expectedDigest:string,context?:InactiveContext){
  try{
    if(!evidence||typeof evidence!=='object'||Array.isArray(evidence)||
      !['entries,version','entries,externalSources,version'].includes(Object.keys(evidence).sort().join(','))||
      !Array.isArray(allowedRoots)||allowedRoots.length===0||allowedRoots.some(x=>typeof x!=='string'||!isAbsolute(x))||
      !/^[a-f0-9]{64}$/.test(expectedDigest))throw Error('invalid');
    const doc=evidence as {version:number;entries:any[];externalSources?:any[]};
    if(doc.version!==1||!Array.isArray(doc.entries)||doc.entries.length<1||doc.entries.length>64||hash(doc)!==expectedDigest)throw Error('invalid');
    if(context?.requireExternalSources===true&&!doc.externalSources)throw Error('invalid');
    if(doc.externalSources!==undefined){
      if(!context||!context.approval||context.approval.coverageDigest!==context.coverageDigest||
        context.approval.issuedAt!==context.approvalIssuedAt||!Number.isSafeInteger(context.now))throw Error('invalid');
      validateConfigurationSources(doc.externalSources,context.approval,context.now!);
    }
    const seen=new Set<string>();
    for(const item of doc.entries){
      const basic='ctimeMs,exists,mtimeMs,path,size',inactive='componentScope,ctimeMs,disposition,exists,inactivityEvidenceDigest,mtimeMs,path,size',
        missing='ctimeMs,exists,missingAncestor,mtimeMs,path,size';
      const shape=item&&typeof item==='object'&&!Array.isArray(item)?Object.keys(item).sort().join(','):'';
      if((shape!==basic&&shape!==inactive&&shape!==missing)||
        typeof item.path!=='string'||!isAbsolute(item.path)||resolve(item.path)!==item.path||
        (!names.has(basename(item.path).toLowerCase())&&!absentDirectories.has(basename(item.path).toLowerCase())&&basename(item.path).toLowerCase()!==managedDirectory)||
        typeof item.exists!=='boolean'||seen.has(item.path.toLowerCase()))throw Error('invalid');
      const base=basename(item.path).toLowerCase();
      // Program Files is not a general inventory root. Only these direct
      // managed paths qualify, even if another allowed root overlaps it.
      const programFiles=context?.programFilesRoot;
      const inProgramFiles=!!programFiles&&(samePath(resolve(programFiles),item.path)||inside(resolve(programFiles),item.path));
      if(inProgramFiles&&(!context||!isAbsolute(programFiles!)||
        !samePath(resolve(context.managedRoot),resolve(programFiles!,'ClaudeCode'))||
        !samePath(dirname(item.path),resolve(context.managedRoot))||(!managedFiles.has(base)&&base!==managedDirectory)))throw Error('invalid');
      if((managedFiles.has(base)||base===managedDirectory)&&(!context||!isAbsolute(context.managedRoot)||!samePath(dirname(item.path),resolve(context.managedRoot))))throw Error('invalid');
      seen.add(item.path.toLowerCase());const root=inProgramFiles?resolve(programFiles!):allowedRoots.map(x=>resolve(x)).find(x=>inside(x,item.path));if(!root)throw Error('invalid');
      if(shape===missing){
        if(item.exists||typeof item.missingAncestor!=='string'||!isAbsolute(item.missingAncestor)||resolve(item.missingAncestor)!==item.missingAncestor||
          !inside(root,item.missingAncestor)||!inside(item.missingAncestor,item.path))throw Error('invalid');
        checkAncestors(dirname(item.missingAncestor),root);
        try{lstatSync(item.missingAncestor);throw Error('invalid');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
      }else checkAncestors(dirname(item.path),root);
      if(!item.exists){
        if((shape!==basic&&shape!==missing)||item.size!==null||item.mtimeMs!==null||item.ctimeMs!==null)throw Error('invalid');
        try{lstatSync(item.path);throw Error('invalid');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
        continue;
      }
      // Managed policy never becomes inactive merely because safe mode is on.
      if(base===managedDirectory)throw Error('invalid');
      if(!Number.isSafeInteger(item.size)||item.size<0||!Number.isFinite(item.mtimeMs)||!Number.isFinite(item.ctimeMs)||!existsSync(item.path))throw Error('invalid');
      const stat=lstatSync(item.path);
      if(stat.isSymbolicLink()||!samePath(realpathSync(item.path),item.path)||stat.size!==item.size||stat.mtimeMs!==item.mtimeMs||stat.ctimeMs!==item.ctimeMs)throw Error('invalid');
      if(absentDirectories.has(basename(item.path).toLowerCase())){
        if(shape!==inactive||!stat.isDirectory()||item.disposition!=='operator-attested-inactive'||
          item.componentScope!=='operator-attested-user-project-only'||!context||
          !doc.externalSources||
          !manualArgv(context.model).includes('--safe-mode')||hash(manualArgv(context.model))!==context.argvDigest||! /^[a-f0-9]{64}$/.test(context.coverageDigest)||
          item.inactivityEvidenceDigest!==context.coverageDigest)throw Error('invalid');
      }else if(shape!==basic||!stat.isFile())throw Error('invalid');
    }
    return true;
  }catch{throw Error('configuration denied');}
}
