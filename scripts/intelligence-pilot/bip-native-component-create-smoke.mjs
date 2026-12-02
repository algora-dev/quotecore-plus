// Only called by explicitly enabled, dedicated synthetic isolated browser smoke.
import assert from 'node:assert/strict';
export async function assertNativeComponentCreate(panel,response,call,scope,projection){
 const action={...scope,action:'bip-activate-native-component',projectionDigest:projection.projectionDigest,commercialApproved:true};
 const check={action:'bip-check-native-activation',fingerprint:scope.fingerprint};
 const before=await call(check);assert.equal(before.status,200);assert.deepEqual(before.data.nativeActivation,{status:'not-found'});
 for(const patch of [{commercialApproved:false},{projectionDigest:'0'.repeat(64)},{fields:{default_material_rate:1}}])assert.notEqual((await call({...action,...patch})).status,200);
 const region=panel.getByRole('region',{name:'Native configuration review'}),button=region.getByRole('button',{name:'Create approved Smart Component',exact:true});
 assert.equal(await button.isDisabled(),true);await region.getByLabel(/I authorize creation of this exact native Smart Component/).check();const p=response(action.action);await button.click();const created=await(await p).json();
 const receipt=created.nativeActivation;assert.equal(receipt.status,'verified');assert.equal(receipt.projectionDigest,projection.projectionDigest);assert.equal(receipt.destinationId,projection.destinationId);assert.match(receipt.componentId,/^[a-f0-9-]{36}$/);assert.equal(created.bip.revision,scope.revision);
 await region.getByText(/created and verified in the existing component library/).waitFor();
 for(const r of await Promise.all([call(action),call(action),call(check)])){assert.equal(r.status,200);assert.deepEqual(r.data.nativeActivation,receipt);}
 const history=await call({action:'bip-native-activation-history'});assert.equal(history.status,200);assert.ok(history.data.nativeActivationHistory.entries.some(e=>e.componentId===receipt.componentId&&e.fingerprint===scope.fingerprint));
 return {action,check,receipt};
}
export async function assertNativeComponentAfterWithdrawal(call,commit){
 const recovery=await call(commit.check);assert.equal(recovery.status,200);assert.deepEqual(recovery.data.nativeActivation,commit.receipt);
 const retry=await call(commit.action);assert.equal(retry.status,200);assert.deepEqual(retry.data.nativeActivation,commit.receipt);
 console.log('Synthetic native component and terminal receipt survived private source withdrawal. Independently inspect the one native row, custom count and provenance receipt:',JSON.stringify(commit.receipt));
}
