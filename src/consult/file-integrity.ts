import {createHash} from 'node:crypto';
import {openSync,readSync,fstatSync,closeSync,lstatSync,realpathSync} from 'node:fs';
// Read only public program files selected by the trusted host. Stable metadata
// is rechecked around the bounded-buffer hash; this is not hostile-host proof.
export function digestStableFile(path:string){
 const before=lstatSync(path);if(!before.isFile()||before.isSymbolicLink()||realpathSync(path).toLowerCase()!==path.toLowerCase())throw Error('file identity denied');
 const fd=openSync(path,'r'),hash=createHash('sha256'),buffer=Buffer.alloc(1024*1024);
 try{const opened=fstatSync(fd);if(opened.size!==before.size||opened.mtimeMs!==before.mtimeMs||opened.ctimeMs!==before.ctimeMs)throw Error('file identity denied');
  let n;while((n=readSync(fd,buffer,0,buffer.length,null))>0)hash.update(buffer.subarray(0,n));
  const after=fstatSync(fd);if(after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error('file identity denied');
  return hash.digest('hex');
 }finally{buffer.fill(0);closeSync(fd);}
}
