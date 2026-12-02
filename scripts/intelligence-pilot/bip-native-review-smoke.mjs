// Only called by the existing guarded synthetic isolated browser smoke after native staging.
import assert from 'node:assert/strict';
export async function assertNativeConfigurationReview(panel,response,call,row,stage,approvalMode=false){
 const {stageApproved,...scope}=stage.action;void stageApproved;
 const action={...scope,action:'bip-review-native-draft'};
 const region=panel.getByRole('region',{name:'Native configuration review'});
 const load=region.getByRole('button',{name:'Open staged native review',exact:true});
 let p=response(action.action);await load.click();const opened=await(await p).json(),review=opened.nativeReview;
 assert.equal(review.profileRevision,row.revision);assert.equal(review.commercialAuthorized,false);assert.equal(review.nativeWriteAuthorized,false);assert.equal(review.sessionId,stage.stage.sessionId);assert.equal(review.draftId,stage.stage.draftId);assert.equal(review.sourceDraft.labourRate,null);assert.equal(review.sourceDraft.wasteKind,'unknown');assert.equal(review.configuration,undefined);
 const library=review.options.libraries[0];assert.ok(library,'Seed a private library in this dedicated isolated account using the ordinary native library UI before running review smoke.');
 const config={destinationId:library.id,labourRate:'6.25',wasteKind:'percent',wastePercent:'10',sampleQuantity:'10',basis:'surface',pitch:'0',reason:'Synthetic explicit cost review',basisConfirmed:true};
 for(const patch of [{basisConfirmed:false},{destinationId:'00000000-0000-4000-8000-000000000099'},{materialRate:1},{labourRate:'1e2'},{wastePercent:'101'}])assert.notEqual((await call({...action,review:{...config,...patch}})).status,200);
 assert.notEqual((await call({...action,fingerprint:'0'.repeat(64)})).status,200);
 const submit=region.getByRole('button',{name:'Test native configuration',exact:true});assert.equal(await submit.isDisabled(),true);
 await region.getByLabel('Private destination library').selectOption(library.id);await region.getByLabel(/Labour cost per/).fill(config.labourRate);await region.getByLabel('Waste rule').selectOption('percent');await region.getByLabel('Waste percentage').fill(config.wastePercent);await region.getByLabel(/Illustrative test quantity/).fill(config.sampleQuantity);await region.getByLabel('Test measurement basis').selectOption('surface');await region.getByLabel('Reason for the labour and waste settings').fill(config.reason);await region.getByLabel(/I checked the locked supplier/).check();
 p=response(action.action);await submit.click();const tested=await(await p).json(),v=tested.nativeReview.configuration;
 assert.equal(tested.bip.revision,row.revision);assert.equal(v.draft.materialRate,review.sourceDraft.materialRate);assert.equal(v.draft.labourRate,6.25);assert.equal(v.draft.wasteValue,10);assert.equal(v.test.measured,10);assert.equal(v.test.afterPitch,10);assert.equal(v.test.required,11);assert.equal(v.test.labourCost,68.75);assert.ok(Math.abs(v.test.materialCost-review.sourceDraft.materialRate*11)<1e-8);assert.equal(v.test.total,v.test.materialCost+v.test.labourCost);assert.match(v.reviewDigest,/^[a-f0-9]{64}$/);assert.equal(tested.nativeReview.nativeWriteAuthorized,false);assert.equal(tested.nativeReview.commercialAuthorized,false);
 await region.getByRole('heading',{name:'Native test result — not saved'}).waitFor();
 const repeat=await call({...action,review:config});assert.equal(repeat.status,200);assert.deepEqual(repeat.data.nativeReview.configuration,v);
 if(approvalMode){
  const approve={...action,action:'bip-approve-native-configuration',review:config,reviewDigest:v.reviewDigest,configurationApproved:true};
  assert.notEqual((await call({...approve,configurationApproved:false})).status,200);assert.notEqual((await call({...approve,reviewDigest:'0'.repeat(64)})).status,200);
  const button=region.getByRole('button',{name:'Approve and save private configuration',exact:true});assert.equal(await button.isDisabled(),true);
  await region.getByLabel(/Save this exact reviewed labour/).check();p=response(approve.action);await button.click();const saved=await(await p).json();assert.equal(saved.nativeConfigurationApproval.review_digest,v.reviewDigest);assert.equal(saved.nativeReview.commercialAuthorized,false);assert.equal(saved.nativeReview.nativeWriteAuthorized,false);await region.getByRole('heading',{name:'Verified saved private configuration'}).waitFor();
  const projected=saved.nativeComponentPreview;assert.ok(projected);assert.match(projected.projectionDigest,/^[a-f0-9]{64}$/);assert.equal(projected.reviewDigest,v.reviewDigest);assert.equal(projected.fields.default_material_rate,v.draft.materialRate);assert.equal(projected.fields.default_labour_rate,6.25);assert.equal(projected.fields.collection_id,library.id);assert.equal(projected.fields.eligible_for_orders,false);assert.equal(projected.commercialAuthorized,false);assert.equal(projected.nativeWriteAuthorized,false);assert.equal('id' in projected.fields,false);
  const retry=await call(approve);assert.equal(retry.status,200);assert.deepEqual(retry.data.nativeConfigurationApproval,saved.nativeConfigurationApproval);assert.deepEqual(retry.data.nativeComponentPreview,projected);
  assert.notEqual((await call({...approve,review:{...config,labourRate:'7'}})).status,200);
 }
 await region.getByLabel(/Labour cost per/).fill('7');assert.equal(await submit.isDisabled(),true);await region.getByRole('heading',{name:'Native test result — not saved'}).waitFor({state:'detached'});
 const stageAgain=await call(stage.action);assert.equal(stageAgain.status,200);assert.deepEqual(stageAgain.data.nativeStage,stage.stage);
 return action;
}
