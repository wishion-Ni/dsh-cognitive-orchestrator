import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import vm from 'node:vm';
import {workspace} from './fixtures/daily.ts';

test('Daily client view registers the dco command row natively',()=>{
  const ws=workspace();try{
    let loaded:any;
    const context:any={window:{__ModuleLoader__:{load(value:any){loaded=value;}}}};
    vm.runInNewContext(readFileSync(join(process.cwd(),'bundle/dco-daily/client.js'),'utf8'),context);
    assert.equal(loaded.id,'@dco/dsh-daily');
    const registrations:any[]=[];
    const React={createElement(){return {};},useState(){return [false,()=>{}];},useEffect(){}};
    const plugin=loaded.factory((name:string)=>{if(name==='react')return React;throw Error('unexpected module');});
    plugin.apply({slots:{inject(_slot:string,register:()=>void){register();},register(value:any){registrations.push(value);}}});
    assert.equal(registrations.length,1);
    assert.equal(registrations[0].name,'conversation.chat.commandview');
    assert.equal(registrations[0].key,'dco');
  }finally{ws.cleanup();}
});
