'use strict';
const {realpathSync}=require('node:fs'),{tmpdir}=require('node:os'),{join,sep}=require('node:path');
const {createHash}=require('node:crypto');
const {ConsultLedger}=require('../src/consult/ledger.ts');
const root=realpathSync(process.argv[2]),parent=realpathSync(tmpdir());
if(root.slice(0,parent.length+1).toLowerCase()!==(parent+sep).toLowerCase()||!/^dco-r15-[A-Za-z0-9]+$/.test(root.slice(parent.length+1)))throw Error('synthetic root denied');
const ledger=new ConsultLedger(root,'resume',{rootBinding:createHash('sha256').update('synthetic-session-root').digest('hex'),capacity:2,authorize:()=>true});
process.stdout.write('ready\n',()=>{
  const record='synthetic incident record';
  ledger.migrateSynthetic(process.argv[3],[{id:'synthetic:incident',record,digest:createHash('sha256').update(record).digest('hex')}]);
  ledger.close();
});
