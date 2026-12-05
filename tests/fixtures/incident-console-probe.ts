// Inert-only operator test. It cannot load an official approval or launch Claude.
import {acquirePrivateConsole,confirmPrivateConsole} from '../../src/consult/private-console.ts';
import {runFixtureProcess,makePrivateObservation,deliverPrivateObservation} from '../../src/consult/claude-cli.ts';

const output=acquirePrivateConsole(true),expiresAt=Date.now()+60000;
try{
  if(!await confirmPrivateConsole(expiresAt,output))throw Error('private console denied');
  const capture=await runFixtureProcess('inert console verification');
  if(capture.evidence.reason!=='closed'||capture.evidence.executionExit!=='successful')throw Error('inert capture denied');
  const plan={expiresAt,revalidate:()=>{}};
  deliverPrivateObservation(makePrivateObservation(capture,plan),plan,output);
  process.stdout.write('\nINERT_PRIVATE_CONSOLE_PASS\n');
}finally{output.close();}
