import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareDailyPolicy} from '../scripts/prepare-daily-policy.ts';
import {manualExecutionEnvironment,manualEnvironmentDigest,officialClientObservationDigest} from '../src/consult/config-evidence.ts';
import {resolveWindowsHostFolders} from '../src/consult/windows-private-root.ts';
import {dailyPolicy,sha,workspace} from './fixtures/daily.ts';

test('policy preparation reuses trusted Manual facts and only refreshes applicability',()=>{
  const ws=workspace();try{
    const now=Date.now(),source=dailyPolicy(ws.folders,now);
    const manualConfiguration=structuredClone(source.configuration);
    const actualFolders=resolveWindowsHostFolders(),actualEnv=manualExecutionEnvironment(actualFolders);
    const manualOfficial=manualConfiguration.externalSources.find((s:any)=>s.kind==='server-managed');
    manualOfficial.environmentDigest=manualEnvironmentDigest(actualEnv.cwd,actualEnv.env);
    manualOfficial.implementationDigest='0'.repeat(64);
    manualOfficial.observationDigest=officialClientObservationDigest(manualOfficial);
    const manualConfigurationDigest=sha(JSON.stringify(manualConfiguration));
    const evidence={approval:{policyAdopted:true,resourceAuthorized:true,nativeRoute:true,noTools:true,retentionApproved:true,
      noMaterialConflict:true,residualRiskAuthorized:true,allocationAuthorized:true,manualApproved:true,implementationReviewed:true,
      disclosureAuthorized:true,resourceDigest:source.resourceDigest,executable:source.executable,executableDigest:source.executableDigest,
      model:source.model,executableVersion:source.executableVersion,configurationDigest:manualConfigurationDigest,
      coordinatorProvider:source.coordinatorProvider,coordinatorModel:source.coordinatorModel,
      coverageDigest:source.coverageDigest,responseEvidenceDigest:source.responseCompatibility.resultDigest,
      economicEvidence:source.economicEvidence,baseline:source.baseline},
      configuration:manualConfiguration,attestations:source.attestations,
      controllerOptions:{host:{baseline:source.baseline}}};
    const prepared=prepareDailyPolicy(evidence,{responseObservedAt:source.responseCompatibility.observedAt,
      implementationReview:sha('new-implementation-review'),reviewObservedAt:now,now,cooperativeAuthorized:true});
    assert.ok(prepared.policyDigest.match(/^[a-f0-9]{64}$/));
    assert.equal(prepared.policy.responseCompatibility.observedAt,source.responseCompatibility.observedAt);
    const preparedOfficial=prepared.policy.configuration.externalSources.find((s:any)=>s.kind==='server-managed');
    assert.equal(preparedOfficial.observationDigest,manualOfficial.observationDigest);
    assert.equal(preparedOfficial.observedAt,manualOfficial.observedAt);
    assert.equal(preparedOfficial.inputDigest,prepared.policy.inputDigest);
    assert.equal(preparedOfficial.implementationDigest,prepared.policy.implementationDigest);
    const manualWindows=manualConfiguration.externalSources.find((s:any)=>s.kind==='windows-registry');
    const preparedWindows=prepared.policy.configuration.externalSources.find((s:any)=>s.kind==='windows-registry');
    assert.equal(preparedWindows.observedAt,manualWindows.observedAt,'preparation must retain the original registry observation');
    assert.equal(preparedWindows.applicableAt,now);
    assert.notEqual(preparedOfficial.implementationDigest,'0'.repeat(64));
    assert.notEqual(prepared.policy.implementationReviewDigest,source.implementationReviewDigest);
    assert.equal(prepared.policy.cooperativeAuthorized,true);
    assert.ok(prepared.expiresAt>now);assert.ok(prepared.doctorRemainingMs>0);
  }finally{ws.cleanup();}
});
