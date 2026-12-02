// Shared browser assertions for synthetic isolated CSV/XLSX whole-pack review.
import assert from 'node:assert/strict';
export async function assertPackReviewHeld(call,row,job,doc,currency){
 const r=await call({action:'bip-price-match',revision:row.revision,jobId:job.id,documentId:doc.id,candidateIndex:0,packDemand:'25.0001',packConfirmed:true,eligible:true});
 assert.equal(r.status,200);assert.equal(r.data.priceMatch.nativePreview.companyCurrency,currency);assert.equal(r.data.priceMatch.nativePreview.draft,null);assert.equal(r.data.priceMatch.nativePreview.packReview.purchase,null);assert.equal(r.data.priceMatch.commercialAuthorized,false);
}
export async function assertPackReview(panel,response,call,row,job,doc,currency){
 await panel.getByText('Review whole-pack purchasing',{exact:true}).click();
 await panel.getByLabel('Material demand for pack review').fill('25.0001');
 await panel.getByLabel(/The original states the price per whole pack/).check();
 const pending=response('bip-price-match');await panel.getByRole('button',{name:'Preview whole-pack purchase'}).click();
 const review=(await(await pending).json()).priceMatch;
 assert.equal(review.revision,row.revision);assert.equal(review.commercialAuthorized,false);assert.equal(review.matches.length,0);assert.equal(review.nativePreview.companyCurrency,currency);assert.equal(review.nativePreview.draft,null);
 assert.deepEqual(review.nativePreview.packReview.purchase,{strategy:'per_pack_area',canonicalUnit:'m²',materialDemand:25.0001,packSize:12.5,packPrice:75.25,packCount:3,purchasedQuantity:37.5,materialCost:225.75,currency});
 await panel.getByText(/Illustrative whole-pack purchase: 25.0001 m² material demand/).waitFor();
 await panel.getByText(/Material-only purchase cost:/).waitFor();
 await panel.getByLabel('Material demand for pack review').fill('25');
 assert.equal(await panel.getByText(/Illustrative whole-pack purchase:/).count(),0,'Changing demand must invalidate the visible preview');
 await panel.getByLabel(/The original states the price per whole pack/).check();
 const p=response('bip-price-match');await panel.getByRole('button',{name:'Preview whole-pack purchase'}).click();const exact=(await(await p).json()).priceMatch;
 assert.equal(exact.nativePreview.packReview.purchase.packCount,2);assert.equal(exact.nativePreview.packReview.purchase.materialCost,150.5);
 const body={action:'bip-price-match',revision:row.revision,jobId:job.id,documentId:doc.id,candidateIndex:0,packDemand:'25',packConfirmed:true};
 for(const change of [{packDemand:'1e3'},{packConfirmed:false},{revision:row.revision-1}])assert.notEqual((await call({...body,...change})).status,200);
 const saved=await call({action:'bip-get'});assert.equal(saved.data.bip.revision,row.revision,'Review must not write BIP state');assert.equal(saved.data.findings.pricing.candidates[0].status,'source-incomplete');
}
