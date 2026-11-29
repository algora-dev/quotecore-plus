// Private project development fixture; original takeoff references are not optimiser inputs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),c=JSON.parse(fs.readFileSync(process.argv[3]));
const {reviewDimensionMaterials}=require(path.join(root,'dimensionMaterialReview.js'));
const {DEFAULT_PROFILE,DEFAULT_SETTINGS}=require(path.join(root,'offcuts/core/types.js'));
const {binding,input}=c.roof_conditional;
const profile={...DEFAULT_PROFILE,id:'illustrative-750-cover',coverMm:750,allowEndForEnd:true,rulesConfirmed:false};
const results=[];
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
for(const stockMode of ['per-lane','bank-first']){
 const scenario={id:stockMode,geometryBasis:'conditional-gross-no-openings',profile,settings:{...DEFAULT_SETTINGS,stockMode,maxTrials:8,maxMilliseconds:3000,globalBankSearch:false,provisionalReuse:false},assumptions:'750 mm inferred cover only; zero side allowances, 5 mm trim clearance, 1 mm order increment, 18 m max stock and end-for-end are hypothetical native defaults, not confirmed profile rules.'};
 const result=reviewDimensionMaterials(binding,input,scenario);
 assert.equal(result.state,'conditional-material-candidate',result.reasons.join(';'));const q=result.quantities;
 close(q.grossCoveredSurfaceM2,c.reference.roof_gross);close(q.purchasedLinealM,q.purchaseRows.reduce((n,r)=>n+r.lengthM,0));close(q.purchasedLinealM,result.stockSchedule.reduce((n,r)=>n+r.lengthM*r.count,0));close(q.suppliedCoverAreaM2,q.purchasedLinealM*.75);assert.equal(result.orderReady,false);assert.equal(result.geometry.totals.netM2,null);assert.equal(result.quantityApproved,false);
 console.log(JSON.stringify({scenario:stockMode,physicalM2:q.grossCoveredSurfaceM2,supplyLM:q.purchasedLinealM,supplyM2:q.suppliedCoverAreaM2,newRoots:q.newSheetCount,reused:q.reusedPositions,search:result.search}));results.push({scenario,result});
}
fs.writeFileSync(process.argv[4],JSON.stringify(results,null,2));
