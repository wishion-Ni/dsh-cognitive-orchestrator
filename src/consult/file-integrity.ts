import {createHash} from 'node:crypto';
import * as nodeFs from 'node:fs';
import {createRequire} from 'node:module';
import {dirname,isAbsolute,join,resolve} from 'node:path';

// The caller selects a host-verified path. Never infer physical file contents
// from Electron's virtual ASAR metadata. No global ASAR setting is changed.
function stableDigest(path:string,fs:typeof nodeFs){
 const before=fs.lstatSync(path);
 if(!before.isFile()||before.isSymbolicLink()||fs.realpathSync(path).toLowerCase()!==path.toLowerCase())throw Error('file identity denied');
 const hash=createHash('sha256'),buffer=Buffer.alloc(1024*1024),fd=fs.openSync(path,'r');
 const same=(a:nodeFs.Stats,b:nodeFs.Stats)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
 try{
  const opened=fs.fstatSync(fd);if(!same(opened,before))throw Error('file identity denied');
  let n;while((n=fs.readSync(fd,buffer,0,buffer.length,null))>0)hash.update(buffer.subarray(0,n));
  const after=fs.fstatSync(fd),current=fs.lstatSync(path);
  if(!same(after,before)||!same(current,before)||!current.isFile()||current.isSymbolicLink()||fs.realpathSync(path).toLowerCase()!==path.toLowerCase())throw Error('file identity denied');
  return hash.digest('hex');
 }finally{buffer.fill(0);fs.closeSync(fd);}
}
export function digestStableFile(path:string){return stableDigest(path,nodeFs);}

// executable is supplied only by the validated, host-owned DSH scope; the
// archive location and filesystem implementation are fixed here.
export function digestDshArchive(executable:string){
 if(typeof executable!=='string'||!isAbsolute(executable)||resolve(executable)!==executable)throw Error('file identity denied');
 let physical:typeof nodeFs=nodeFs;
 if(process.versions.electron){
  try{physical=createRequire(import.meta.url)('original-fs') as typeof nodeFs;}
  catch{throw Error('file identity denied');}
  if(!physical||!['lstatSync','realpathSync','openSync','readSync','fstatSync','closeSync'].every(k=>typeof (physical as any)[k]==='function'))throw Error('file identity denied');
 }
 return stableDigest(join(dirname(executable),'resources','app.asar'),physical);
}
