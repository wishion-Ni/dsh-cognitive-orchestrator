
import {test} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import dns from 'node:dns';
import {OfflineController} from '../src/run.ts';
import {fixture} from '../fixtures/synthetic.ts';
test('synthetic flow invokes neither socket, DNS nor fetch',async()=>{
  const oldConnect=net.Socket.prototype.connect, oldLookup=dns.lookup,oldFetch=globalThis.fetch;
  let attempted=0;
  const deny=()=>{attempted++;throw Error('network forbidden in offline fixture');};
  net.Socket.prototype.connect=deny;dns.lookup=deny;globalThis.fetch=deny;
  try {
    const {options,request}=fixture();
    const controller=new OfflineController(options);
    const result=await controller.submit(request);
    assert.equal(result.status,'completed');
    controller.integrate(result.logicalId);
    assert.equal(attempted,0);
  } finally {net.Socket.prototype.connect=oldConnect;dns.lookup=oldLookup;globalThis.fetch=oldFetch;}
});
