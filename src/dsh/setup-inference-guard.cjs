'use strict';
// Installed before DSH application boot; this inspection-only process must not
// dispatch through the runtime or its fixed native DeepSeek adapter.
function installInspectionFence(LlmRuntime,DeepSeekAdapter){
 const bindings=[[LlmRuntime?.prototype,'prepareCall'],[LlmRuntime?.prototype,'stream'],[LlmRuntime?.prototype,'streamWithRegistration'],[LlmRuntime?.prototype,'adapterStream'],[DeepSeekAdapter?.prototype,'prepareCall'],[DeepSeekAdapter?.prototype,'stream'],[DeepSeekAdapter?.prototype,'generate'],[DeepSeekAdapter?.prototype,'request']];
 const deny=()=>{throw Error('DSH setup inference denied');};
 for(const [target,name] of bindings){const d=target&&Object.getOwnPropertyDescriptor(target,name);
  if(!d||typeof d.value!=='function'||d.configurable!==true)throw Error('DSH setup inference fence unavailable');}
 for(const [target,name] of bindings)Object.defineProperty(target,name,{value:deny,writable:false,configurable:false});
 const verify=()=>bindings.every(([target,name])=>{const d=Object.getOwnPropertyDescriptor(target,name);return d?.value===deny&&d.writable===false&&d.configurable===false;});
 if(!verify())throw Error('DSH setup inference fence unavailable');
 const verifyRuntime=value=>!!value&&value instanceof LlmRuntime&&verify()&&['prepareCall','stream','streamWithRegistration','adapterStream'].every(name=>!Object.hasOwn(value,name));
 return Object.freeze({verify,verifyRuntime});
}
module.exports={installInspectionFence};
