
'use strict';
// Preloaded before any DSH import. This is a test guard, not OS isolation.
const net=require('node:net'),http=require('node:http'),https=require('node:https');
const tls=require('node:tls'),dns=require('node:dns'),dgram=require('node:dgram'),cp=require('node:child_process');
const moduleApi=require('node:module');
const state={blocked:0,r7SyntheticChild:process.env.DCO_R7_SYNTHETIC_CHILD==='1'};
function deny(){state.blocked++;throw new Error('DCO offline guard blocked network or child process');}
net.connect=deny;net.createConnection=deny;net.Socket.prototype.connect=deny;
http.request=deny;http.get=deny;https.request=deny;https.get=deny;
tls.connect=deny;dgram.createSocket=deny;
for(const name of Object.keys(dns))if(name==='lookup'||name==='lookupService'||name.startsWith('resolve')||name==='reverse')if(typeof dns[name]==='function')dns[name]=deny;
for(const name of Object.keys(dns.promises))if(name==='lookup'||name==='lookupService'||name.startsWith('resolve')||name==='reverse')if(typeof dns.promises[name]==='function')dns.promises[name]=deny;
const originalSpawn=cp.spawn;
for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])cp[name]=deny;
// The R7 guarded host test alone may start the exact checked repository fixture
// through this already-running Electron executable. All other children remain denied.
if(state.r7SyntheticChild){
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
 const fixture=path.join(process.cwd(),'tests','fixtures','claude-synthetic.cjs');
 const expected='9c0eee0d9097f72f1074301dc597b3f3f15281bbac82facaa085a0d32988355b';
 const modes=new Set(['normal','hang','invalid-utf8','exit-nonzero']);
 cp.spawn=(file,args,options)=>{
   if(file!==process.execPath||!Array.isArray(args)||args.length!==2||args[0]!==fixture||!modes.has(args[1])||
      !options||options.shell!==false||options.cwd!==fs.realpathSync(process.cwd())||options.env?.ELECTRON_RUN_AS_NODE!=='1'||
      Object.keys(options.env).some(k=>!['SystemRoot','WINDIR','ELECTRON_RUN_AS_NODE'].includes(k))||fs.lstatSync(fixture).isSymbolicLink()||
      crypto.createHash('sha256').update(fs.readFileSync(fixture,'utf8').replace(/\r\n/g,'\n')).digest('hex')!==expected)return deny();
   return originalSpawn(file,args,options);
 };
}
globalThis.fetch=deny;globalThis.WebSocket=deny;
moduleApi.syncBuiltinESMExports();
Object.defineProperty(globalThis,'__DCO_OFFLINE_GUARD__',{value:state,writable:false,configurable:false});
