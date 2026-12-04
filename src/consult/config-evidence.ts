import {createHash} from 'node:crypto';
import {existsSync,lstatSync,realpathSync} from 'node:fs';
import {basename,dirname,isAbsolute,relative,resolve,sep} from 'node:path';

// Metadata-only comparison for an operator-reviewed configuration inventory.
// No configuration, credential or authentication file contents are read.
// This checker does not establish that the inventory covers all effective
// configuration sources; that requires separate trusted-host evidence.
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const names=new Set(['settings.json','settings.local.json','managed-settings.json','managed-mcp.json','mcp.json','.mcp.json']);
const absentDirectories=new Set(['hooks','plugins','skills']);
function samePath(a:string,b:string){return a.toLowerCase()===b.toLowerCase();}
function inside(root:string,path:string){const r=relative(root,path);return r!==''&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r);}
function checkAncestors(path:string,root:string){
  let p=path;
  while(!samePath(p,root)){
    if(!existsSync(p))throw Error('configuration denied');
    const stat=lstatSync(p);if(stat.isSymbolicLink()||!samePath(realpathSync(p),p))throw Error('configuration denied');
    const parent=dirname(p);if(parent===p)throw Error('configuration denied');p=parent;
  }
  if(!existsSync(root)||lstatSync(root).isSymbolicLink()||!samePath(realpathSync(root),root))throw Error('configuration denied');
}
export function verifyConfigurationEvidence(evidence:unknown,allowedRoots:readonly string[],expectedDigest:string){
  try{
    if(!evidence||typeof evidence!=='object'||Array.isArray(evidence)||Object.keys(evidence).sort().join(',')!=='entries,version'||
      !Array.isArray(allowedRoots)||allowedRoots.length===0||allowedRoots.some(x=>typeof x!=='string'||!isAbsolute(x))||
      !/^[a-f0-9]{64}$/.test(expectedDigest))throw Error('invalid');
    const doc=evidence as {version:number;entries:any[]};
    if(doc.version!==1||!Array.isArray(doc.entries)||doc.entries.length<1||doc.entries.length>64||hash(doc)!==expectedDigest)throw Error('invalid');
    const seen=new Set<string>();
    for(const item of doc.entries){
      if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).sort().join(',')!=='ctimeMs,exists,mtimeMs,path,size'||
        typeof item.path!=='string'||!isAbsolute(item.path)||resolve(item.path)!==item.path||
        (!names.has(basename(item.path).toLowerCase())&&!absentDirectories.has(basename(item.path).toLowerCase()))||
        typeof item.exists!=='boolean'||seen.has(item.path.toLowerCase()))throw Error('invalid');
      seen.add(item.path.toLowerCase());const root=allowedRoots.map(x=>resolve(x)).find(x=>inside(x,item.path));if(!root)throw Error('invalid');
      checkAncestors(dirname(item.path),root);
      if(!item.exists){
        if(item.size!==null||item.mtimeMs!==null||item.ctimeMs!==null)throw Error('invalid');
        try{lstatSync(item.path);throw Error('invalid');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
        continue;
      }
      if(absentDirectories.has(basename(item.path).toLowerCase()))throw Error('invalid');
      if(!Number.isSafeInteger(item.size)||item.size<0||!Number.isFinite(item.mtimeMs)||!Number.isFinite(item.ctimeMs)||!existsSync(item.path))throw Error('invalid');
      const stat=lstatSync(item.path);
      if(!stat.isFile()||stat.isSymbolicLink()||!samePath(realpathSync(item.path),item.path)||stat.size!==item.size||stat.mtimeMs!==item.mtimeMs||stat.ctimeMs!==item.ctimeMs)throw Error('invalid');
    }
    return true;
  }catch{throw Error('configuration denied');}
}
