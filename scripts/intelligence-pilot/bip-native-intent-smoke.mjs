// Run only inside the existing synthetic, isolated BIP browser smoke. No native writes.
import assert from 'node:assert/strict';
export async function assertNativeDraftIntent(panel,response,call,row,job,doc,review,currency){
 const proposal=review.handoffProposal;assert.ok(proposal,'Private native draft proposal missing');
 assert.equal(proposal.profileRevision,row.revision);assert.equal(proposal.nativeWriteAuthorized,false);assert.equal(proposal.commercialAuthorized,false);assert.equal(proposal.currency,currency);assert.equal(proposal.sourceHash,doc.hash);assert.equal(proposal.documentId,doc.id);assert.equal(proposal.draft.materialRate,32.2917);assert.equal(proposal.draft.labourRate,null);assert.equal(proposal.draft.wasteKind,'unknown');
 const action={action:'bip-prepare-native-draft',revision:row.revision,jobId:job.id,documentId:doc.id,candidateIndex:0,fingerprint:proposal.fingerprint,approved:true};
 const button=panel.getByRole('button',{name:'Save private draft preparation',exact:true});assert.equal(await button.isDisabled(),true);
 for(const patch of [{approved:false},{fingerprint:'0'.repeat(64)},{revision:row.revision-1}])assert.notEqual((await call({...action,...patch})).status,200);
 await panel.getByLabel(/I authorize preparing this exact candidate/).check();const p=response(action.action);await button.click();const saved=await(await p).json();assert.equal(saved.nativeWriteAuthorized,false);assert.equal(saved.bip.revision,row.revision+1);assert.equal(saved.nativeDraftIntent.fingerprint,proposal.fingerprint);assert.equal(saved.nativeDraftIntent.draftDigest,proposal.draftDigest);assert.equal(saved.bip.state.nativeDraftIntents.length,1);assert.equal('draft' in saved.nativeDraftIntent,false);
 const retried=await call(action);assert.equal(retried.status,200);assert.equal(retried.data.bip.revision,saved.bip.revision);assert.deepEqual(retried.data.nativeDraftIntent,saved.nativeDraftIntent);
 await panel.getByText(/private draft preparation saved at profile revision/).waitFor();return saved.bip;
}

// Separate opt-in mode: stages only a private native candidate, then revokes it.
// Database receipt/row counts and direct native action denial require independent Gavin DB/browser checks.
export async function assertNativeDraftStage(panel,response,call,row,job,doc){
 const intent=row.state.nativeDraftIntents[0];assert.ok(intent);
 const action={action:'bip-stage-native-draft',revision:row.revision,jobId:job.id,documentId:doc.id,candidateIndex:0,fingerprint:intent.fingerprint,stageApproved:true};
 const button=panel.getByRole('button',{name:'Stage or verify private native candidate',exact:true});assert.equal(await button.isDisabled(),true);
 for(const patch of [{stageApproved:false},{fingerprint:'0'.repeat(64)},{revision:row.revision-1}])assert.notEqual((await call({...action,...patch})).status,200);
 await panel.getByLabel(/I authorize staging the exact prepared candidate only/).check();const p=response(action.action);await button.click();const saved=await(await p).json();assert.equal(saved.nativeStage.commercialAuthorized,false);assert.equal(saved.bip.revision,row.revision);assert.match(saved.nativeStage.sessionId,/^[a-f0-9-]{36}$/);assert.match(saved.nativeStage.draftId,/^[a-f0-9-]{36}$/);assert.notEqual(saved.nativeStage.sessionId,saved.nativeStage.draftId);
 await panel.getByText(/Private native candidate staged and independently verified/).waitFor();
 // Identical concurrent retries must return exact identities, not insert extra rows.
 const retries=await Promise.all([call(action),call(action)]);for(const r of retries){assert.equal(r.status,200);assert.deepEqual(r.data.nativeStage,saved.nativeStage);}
 return {action,stage:saved.nativeStage};
}
