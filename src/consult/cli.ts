import {InertConsultRuntime} from './inert-runtime.ts';
import {initializeStandaloneLedger,runStandaloneOfficial,runStandaloneBootstrap} from './claude-cli.ts';

// Standalone host entry points; neither route is a DSH provider registration.
async function main(){
  if(process.argv.slice(2).join(' ')==='consult-init'){process.stdout.write(JSON.stringify(await initializeStandaloneLedger())+'\n');return;}
  if(process.argv.slice(2).join(' ')==='consult'){process.stdout.write(JSON.stringify(await runStandaloneOfficial())+'\n');return;}
  if(process.argv.slice(2).join(' ')==='consult-bootstrap'){process.stdout.write(JSON.stringify(await runStandaloneBootstrap())+'\n');return;}
  if(process.argv.slice(2).join(' ')!=='consult-inert'){process.stdout.write(JSON.stringify({status:'blocked',reason:'real_admission_unavailable'})+'\n');return;}
  const root=process.env.DCO_CONSULT_INERT_ROOT;if(!root)throw Error('inert host root required');
  let bytes=0;const chunks:Buffer[]=[];
  for await(const chunk of process.stdin){const b=Buffer.from(chunk);bytes+=b.length;if(bytes>8192)throw Error('request bound');chunks.push(b);}
  const request=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const runtime=new InertConsultRuntime(root,'create');
  try{const result=await runtime.consult(request);process.stdout.write(JSON.stringify(result)+'\n');}finally{runtime.close();}
}
main().catch(()=>{process.stderr.write('inert consultation denied\n');process.exitCode=1;});
