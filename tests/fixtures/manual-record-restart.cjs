'use strict';
const {ManualAttemptRecord}=require('../../src/consult/manual-record.ts');
const db=new ManualAttemptRecord(process.argv[2],'open');
try{
 const row=db.snapshot()[0];
 try{db.begin({taskDigest:row.task_digest,resourceDigest:row.resource_digest,grantDigest:row.grant_digest,authorizationDigest:row.authorization_digest,allocationDigest:row.allocation_digest,purpose:row.purpose,executableDigest:row.executable_digest,attemptId:'11111111-1111-4111-8111-111111111111'});process.exitCode=1;}
 catch{process.stdout.write('DUPLICATE_DENIED');}
}finally{db.close();}
