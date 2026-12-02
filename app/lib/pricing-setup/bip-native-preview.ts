/** Read-only adapter to the existing roofing pricing rulebook. No component creation or updates. */
import {classifyRoofing,canonicalRateFactor,draftFromExtraction,ROOFING_RULEBOOK_VERSION} from './roofing-rules';
import {supportedSupplierPurchaseUnit,type SupplierPriceCandidate,type NativeCostPreview,type NativePackReviewRequest} from '../intelligence/owner-pilot/bip-pricing';
import {previewNativePackPurchase} from './bip-native-pack-review';
export function previewNativeSupplierCost(c:SupplierPriceCandidate,status:string,companyCurrency:string|null,existingMatches:number,packReview?:NativePackReviewRequest):NativeCostPreview{
 const holds:string[]=[];
 if(status==='source-incomplete')holds.push('Original supplier table coverage is incomplete; review omitted rows, pack metadata, or unsupported cells.');
 else if(status!=='reviewed')holds.push('Source must be confirmed, in date and free of unresolved supplier, product or SKU evidence.');
 if(c.pack)holds.push('Explicit pack metadata requires purchasing-basis reconciliation; no native unit-rate draft. A separate whole-pack review does not authorize activation.');
 if(!companyCurrency||c.currency!==companyCurrency)holds.push('Supplier currency must match the verified workspace currency; no FX conversion.');
 if(c.tax!=='exclusive')holds.push('Tax-inclusive source requires explicit tax reconciliation; no tax rate inferred.');
 if(existingMatches)holds.push('Existing component name or SKU match requires reconciliation; no duplicate component or price replacement proposed.');
 const classification=classifyRoofing(c.product,c.unit);
 const factor=supportedSupplierPurchaseUnit(c.unit)?canonicalRateFactor(c.unit,classification.measurementType):null;
 if(factor===null||classification.confidence==='low')holds.push('Unsupported or ambiguous purchase unit or roofing classification; review component basis.');
 if(holds.length)return {companyCurrency,holds,draft:null,...(packReview?{packReview:previewNativePackPurchase(c,status,companyCurrency,existingMatches,packReview)}:{}),commercialAuthorized:false};
 const native=draftFromExtraction({name:c.product,sku:c.sku,sourceUnit:c.unit,sourcePrice:Number(c.rate),priceBasis:'purchase'},'purchase');
 if(native.materialRate===null||!Number.isFinite(native.materialRate)||native.materialRate<=0||native.labourRate!==null||native.wasteKind!=='unknown')return {companyCurrency,holds:['Native calculation did not produce a valid incomplete material-only draft.'],draft:null,commercialAuthorized:false};
 const canonicalUnit=native.measurementType==='area'?'m²':native.measurementType==='lineal'?'m':'each';
 return {companyCurrency,holds:[],draft:{measurementType:native.measurementType,pitchType:native.pitchType,takeoffSlot:native.takeoffSlot,materialRate:native.materialRate,canonicalUnit,labourRate:null,wasteKind:'unknown',warnings:native.warnings},commercialAuthorized:false};
}

/** Full native material-only draft, used for preparation digest; never writes storage. */
export function nativeSupplierDraftSnapshot(c:SupplierPriceCandidate){
 return {rulebookVersion:ROOFING_RULEBOOK_VERSION,draft:draftFromExtraction({name:c.product,sku:c.sku,sourceUnit:c.unit,sourcePrice:Number(c.rate),priceBasis:'purchase'},'purchase')};
}
