'use strict';
if(!globalThis.__DCO_OFFLINE_GUARD__)throw Error('guard required');
let sqlite=false,version=null,error=null;
try{const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(':memory:');version=db.prepare('select sqlite_version() as v').get().v;db.close();sqlite=true;}catch(e){error=e.code??e.name;}
console.log(JSON.stringify({node:process.versions.node,sqlite,version,error}));
