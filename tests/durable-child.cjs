'use strict';
const {DurableOfflineCoordinator}=require('../src/durable.ts');
const {fixture}=require('../fixtures/synthetic.ts');
const [mode,dir]=process.argv.slice(2),f=fixture(mode==='ambiguous'?'throw_ambiguous':'manual');
try {
 const d=new DurableOfflineCoordinator(dir,f.options,mode==='crash-before'?'exit_after_intent':null,null,'create');
 if(mode==='lock'){process.stdout.write('LOCKED\n');process.stdin.resume();process.stdin.on('data',()=>{d.close();process.exit(0)});}
 else if(mode==='crash-before'){d.submit(f.request);throw Error('fault failed');}
 else if(mode==='crash-after'){d.submit(f.request);if(d.mockCalls()!==1)throw Error('mock not dispatched');require('node:fs').writeSync(1,'MOCK_DISPATCHED\n');process.exit(74);}
 else if(mode==='crash-after-cancel'){d.submit(f.request);d.cancel();process.exit(76);}
 else if(mode==='ambiguous'){d.submit(f.request).then(r=>process.exit(r.status==='unknown_in_flight'?77:78));}
 else throw Error('bad mode');
}catch(e){console.error(e.message);process.exit(75);}
