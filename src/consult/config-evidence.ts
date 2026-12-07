import {createHash} from 'node:crypto';
import {existsSync,lstatSync,realpathSync} from 'node:fs';
import {basename,dirname,isAbsolute,relative,resolve,sep} from 'node:path';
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
type InactiveContext={model:string;argvDigest:string;coverageDigest:string;managedRoot:string;programFilesRoot?:string;now?:number;approvalIssuedAt?:number;requireExternalSources?:boolean};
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
      if(!context||! /^[a-f0-9]{64}$/.test(context.coverageDigest)||!Number.isSafeInteger(context.now)||!Number.isSafeInteger(context.approvalIssuedAt)||
        context.approvalIssuedAt!>context.now!||!Array.isArray(doc.externalSources)||doc.externalSources.length!==2)throw Error('invalid');
      const kinds=new Set<string>();
      for(const source of doc.externalSources){
        if(!source||typeof source!=='object'||Array.isArray(source)||Object.keys(source).sort().join(',')!=='assertion,evidenceDigest,kind,observedAt'||
          !['windows-registry','server-managed'].includes(source.kind)||source.assertion!=='operator-attested'||
          source.evidenceDigest!==context.coverageDigest||!Number.isSafeInteger(source.observedAt)||source.observedAt>context.approvalIssuedAt!||
          context.now!-source.observedAt>3600000||kinds.has(source.kind))throw Error('invalid');
        kinds.add(source.kind);
      }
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
