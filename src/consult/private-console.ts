import {openSync,closeSync,fstatSync} from 'node:fs';
import {isatty,WriteStream} from 'node:tty';
import {createInterface} from 'node:readline/promises';

// The Windows console device is opened with OPEN_EXISTING semantics. No
// relative pathname, file creation, truncation or stdout fallback is used.
const device='\\\\.\\CONOUT$';
export function verifyConsoleDescriptor(fd:number){
  if(process.platform!=='win32'||!Number.isInteger(fd)||fd<0||!fstatSync(fd).isCharacterDevice()||!isatty(fd))throw Error('private console denied');
  // uv_tty_get_winsize additionally queries the actual Windows screen buffer.
  const terminal=new WriteStream(fd),size=terminal.getWindowSize();
  if(!Array.isArray(size)||size.length!==2||size.some(x=>!Number.isSafeInteger(x)||x<1))throw Error('private console denied');
  return terminal;
}
export function acquirePrivateConsole(operatorApproved:boolean){
  if(operatorApproved!==true||process.platform!=='win32'||!isatty(0)||!isatty(1)||
    !fstatSync(0).isCharacterDevice()||!fstatSync(1).isCharacterDevice())throw Error('private console denied');
  let fd:number|undefined;
  try{
    fd=openSync(device,'r+');const terminal=verifyConsoleDescriptor(fd);let closed=false;
    return Object.freeze({fd,verify(){if(closed||!isatty(fd!)||!fstatSync(fd!).isCharacterDevice())throw Error('private console denied');
      const size=terminal.getWindowSize();if(size.some(x=>!Number.isSafeInteger(x)||x<1))throw Error('private console denied');},
      close(){if(!closed){closed=true;try{closeSync(fd!);}catch{}}}});
  }catch{if(fd!==undefined)try{closeSync(fd);}catch{}throw Error('private console denied');}
}
export async function confirmPrivateConsole(expiresAt:number,output:{verify:()=>void}){
  if(!Number.isSafeInteger(expiresAt)||Date.now()>=expiresAt)throw Error('private console denied');
  output.verify();const rl=createInterface({input:process.stdin,output:process.stdout,terminal:true});
  let answer:string;
  try{answer=await rl.question('Confirm this is the approved private console. Type CONFIRM PRIVATE CONSOLE: ',
    {signal:AbortSignal.timeout(Math.max(1,Math.min(60000,expiresAt-Date.now())))});}finally{rl.close();}
  if(answer!=='CONFIRM PRIVATE CONSOLE'||Date.now()>=expiresAt)return false;
  output.verify();return true;
}
