'use strict';
// Synthetic-only crash/restart fixture; no provider, real identity or network.
const {DatabaseSync}=require('node:sqlite');
const {digest}=require('../src/contracts.ts');
const {SyntheticSubscriptionGuard}=require('../src/providers/subscription-offline-guard.ts');
const pin={resource:'r84-fixture-resource',executable:'fixture-node',version:'fixture-v1',integrity:'f'.repeat(64),configuration:'fixture-config-a',authorizationGeneration:1,billingGeneration:1,policyGeneration:1,isolationGeneration:1};
const budget={maxDelegations:2,maxInputBytes:8192,maxOutputBytes:65536,maxDurationMs:2000,minIntervalMs:1000};
const claims={identity:'fixture-executable',authentication:'fixture-subscription',billing:'fixture-precharge-stop',organization:'fixture-purpose',isolation:'fixture-isolation'};
const evidence=Object.entries(claims).map(([kind,claim])=>({kind,claim,source:'synthetic-independent-fixture',resource:pin.resource,binding:digest(pin),checkedAt:10,validUntil:10000,limitations:'synthetic-only'}));
const db=new DatabaseSync(process.argv[2]);db.exec('PRAGMA synchronous=FULL; CREATE TABLE state(id INTEGER PRIMARY KEY, payload TEXT NOT NULL) STRICT');
const journal={load:()=>{const row=db.prepare('SELECT payload FROM state WHERE id=1').get();return row?JSON.parse(row.payload):null;},save:s=>db.prepare('INSERT INTO state VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(JSON.stringify(s))};
const guard=new SyntheticSubscriptionGuard(pin,budget,journal,'create');guard.enable(evidence,20);
const mode=process.argv[3];
if(mode?.startsWith('idle-')){
  guard.exhaustion(21);
  if(mode==='idle-begin'){let denied=false;try{guard.begin({},evidence,pin,22);}catch{denied=true;}if(!denied)throw Error('idle begin allowed');}
  if(mode==='idle-invalidate')guard.invalidate();
  if(mode==='idle-revalidate'&&guard.revalidate(evidence.filter(e=>e.kind!=='billing'),pin,22)!==false)throw Error('invalid revalidation allowed');
}else{
  const id=guard.begin({},evidence,pin,21);guard.consumeLaunch(id,evidence,pin,22);if(mode!=='inflight')guard.exhaustion(23);
}
db.close();
