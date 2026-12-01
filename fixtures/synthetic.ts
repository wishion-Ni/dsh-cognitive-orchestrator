
import {digest} from '../src/contracts.ts';
export function fixture(scenario='success',changes={}) {
  const inputs={note:'synthetic evidence only'},now={value:Date.parse('2026-01-02T00:00:00.000Z')};
  const host={taskId:'task-synthetic',baseline:'revision-1',resourceId:'mock-resource',provider:'mock',adapterVersion:'mock-v1',purpose:'offline-test',audience:'synthetic',classification:'synthetic',depth:1,implementer:'implementer'};
  const verification={source:'synthetic-only',checkedAt:'2026-01-01T00:00:00.000Z',validUntil:'2027-01-01T00:00:00.000Z',entitlement:'verified',auth:'verified',billing:'verified',organizationAuthorized:'not_applicable'};
  const grant={id:'grant-1',taskId:host.taskId,resourceId:host.resourceId,ownerDomain:'synthetic',purpose:host.purpose,provider:host.provider,adapterVersion:host.adapterVersion,audience:host.audience,classification:host.classification,scopes:['read'],inputHashes:{note:digest(inputs.note)},expiresAt:'2027-01-01T00:00:00.000Z',revoked:false,verification};
  const capability={provider:'mock',adapterVersion:'mock-v1',evidence:'synthetic-attestation',checkedAt:'2026-01-01T00:00:00.000Z',validUntil:'2027-01-01T00:00:00.000Z',mockOnly:true,scopes:['read'],disclosure:'verified'};
  const budget={maxDelegations:3,maxAttempts:3,maxDepth:1,maxContextBytes:5000,deadline:'2027-01-01T00:00:00.000Z',reviewReserve:1};
  const request={mode:'consult',objective:'Evaluate synthetic input',bottleneck:'Need separate review',facts:['synthetic fact'],inputRefs:['note'],requestedScope:['read'],acceptanceCriteria:['check result']};
  return {options:{grant,capability,budget,host,inputs,scenario,clock:()=>now.value,...changes},request,now};
}
