/** Read-only review of a literal supplier pack. Native purchasing engine owns rounding.
 * The user enters material demand after any separate geometry/waste decisions.
 * No native draft, physical quantity, coverage assumption, or commercial write. */
import {computeMaterialPurchase} from '../pricing/engine';
import {decimalProduct} from '../pricing/decimal-quantity';
import {classifyRoofing,canonicalRateFactor} from './roofing-rules';
import {supportedSupplierPurchaseUnit,type SupplierPriceCandidate,type NativePackReviewRequest,type NativePackReview} from '../intelligence/owner-pilot/bip-pricing';
const packUnits=new Set(['pack','roll','bundle','box','carton','pallet']);
const positive=(s:string)=>typeof s==='string'&&/^\d{1,9}(?:\.\d{1,4})?$/.test(s)&&Number(s)>0;
export function previewNativePackPurchase(c:SupplierPriceCandidate,status:string,currency:string|null,existingMatches:number,review:NativePackReviewRequest):NativePackReview{
 const holds:string[]=[];
 if(review.eligible!==true||status!=='source-incomplete')holds.push('Pack purchase review requires confirmed, in-date, fully covered CSV/XLSX evidence without unresolved identity or revision conflicts.');
 if(!currency||currency!==c.currency)holds.push('Supplier currency must match the verified workspace currency.');
 if(c.tax!=='exclusive')holds.push('Tax-inclusive pack prices require explicit tax reconciliation.');
 if(existingMatches!==0)holds.push('Existing native name or SKU collision; reconcile identity before pack review.');
 if(!c.pack||!packUnits.has(c.unit.trim().toLowerCase())||!positive(c.pack.quantity)||!positive(c.rate)||!positive(review.demand))return {holds:[...holds,'Explicit positive per-pack price, measured pack capacity and material demand are required.'],purchase:null};
 const classification=classifyRoofing(c.product,c.pack.unit);
 const type=classification.measurementType;
 // Exact metric capacities only in this slice; no approximate imperial conversion at a whole-pack boundary.
 if(!supportedSupplierPurchaseUnit(c.pack.unit)||classification.confidence!=='high'||(type!=='area'&&type!=='lineal')||canonicalRateFactor(c.pack.unit,type)!==1)return {holds:[...holds,'Only explicit metric area or length pack capacity with unambiguous native roofing classification is supported; count, imperial and inferred coverage remain held.'],purchase:null};
 if(holds.length)return {holds,purchase:null};
 const strategy=type==='area'?'per_pack_area':'per_pack_length',canonicalUnit=type==='area'?'m²':'m';
 const materialDemand=Number(review.demand),packPrice=Number(c.rate),packSize=Number(c.pack.quantity);
 const result=computeMaterialPurchase({strategy,totalQuantity:materialDemand,materialRate:0,packPrice,packSize,packCoverageM2:null});
 if(result.packDataMissing||!Number.isSafeInteger(result.packCount)||result.packCount<=0)return {holds:['Native purchasing calculation could not verify the pack count.'],purchase:null};
 const purchasedQuantity=decimalProduct(result.packCount,packSize);
 // Source decimals have at most four fractional places. Keep illustrative results bounded
 // to nine integral digits, where Number round-trip preserves those decimal places.
 if(!Number.isFinite(purchasedQuantity)||purchasedQuantity<materialDemand||purchasedQuantity>=1e9||!Number.isFinite(result.cost)||result.cost<=0||result.cost>=1e9)return {holds:['Pack purchase exceeds the bounded preview quantity or cost range.'],purchase:null};
 return {holds:[],purchase:{strategy,canonicalUnit,materialDemand,packSize,packPrice,packCount:result.packCount,purchasedQuantity,materialCost:result.cost,currency:c.currency}};
}
