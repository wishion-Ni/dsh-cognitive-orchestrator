
'use strict';
// Preloaded before any DSH import. This is a test guard, not OS isolation.
const net=require('node:net'),http=require('node:http'),https=require('node:https');
const tls=require('node:tls'),dns=require('node:dns'),dgram=require('node:dgram'),cp=require('node:child_process');
const moduleApi=require('node:module');
const state={blocked:0};
function deny(){state.blocked++;throw new Error('DCO offline guard blocked network or child process');}
net.connect=deny;net.createConnection=deny;net.Socket.prototype.connect=deny;
http.request=deny;http.get=deny;https.request=deny;https.get=deny;
tls.connect=deny;dgram.createSocket=deny;
for(const name of Object.keys(dns))if(name==='lookup'||name==='lookupService'||name.startsWith('resolve')||name==='reverse')if(typeof dns[name]==='function')dns[name]=deny;
for(const name of Object.keys(dns.promises))if(name==='lookup'||name==='lookupService'||name.startsWith('resolve')||name==='reverse')if(typeof dns.promises[name]==='function')dns.promises[name]=deny;
for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])cp[name]=deny;
globalThis.fetch=deny;globalThis.WebSocket=deny;
moduleApi.syncBuiltinESMExports();
Object.defineProperty(globalThis,'__DCO_OFFLINE_GUARD__',{value:state,writable:false,configurable:false});
