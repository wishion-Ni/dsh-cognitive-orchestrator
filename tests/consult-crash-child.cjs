'use strict';
const {createHash}=require('node:crypto');
const {ConsultLedger}=require('../src/consult/ledger.ts');
const h=s=>createHash('sha256').update(s).digest('hex');
const binding={taskId:'crash',inputDigest:h('input'),artifactDigest:null,resource:'inert-resource',authorityGeneration:1,
 executableDigest:h('fixture'),model:'inert-model',argvDigest:h('argv'),configurationDigest:h('config'),limitsDigest:h('limits'),
 disclosureDigest:h('disclosure'),recipient:'fixture-recipient',baseline:'fixture-baseline',worktree:'fixture-worktree',reviewOf:null};
const ledger=new ConsultLedger(process.argv[2],'create',{rootBinding:h('fixture-root'),capacity:3,authorize:()=>true});
const id=ledger.begin(binding,1);ledger.authorizeLaunch(id,binding);
// Deliberately exit without closing after durable authorization, before launch.
process.exit(73);
