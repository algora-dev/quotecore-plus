import 'server-only';
import {pricingDraftSchema,validateForConfirmation} from './domain';
import {configuredNativeDraft,type NativeReviewInput,type NativeReviewCalculation} from '../intelligence/owner-pilot/bip-native-review';
import {testPricingDraft} from './draft-test';
import {nativePricingComponentFields} from './component-payload';
/** Real native schema + confirmation validation + the same native test adapter
 * as the ordinary Pricing Setup editor. No write, inferred cost, margin or tax. */
export function calculateBipNativeReview(source:Record<string,unknown>,input:NativeReviewInput):NativeReviewCalculation{
 const draft=pricingDraftSchema.parse(configuredNativeDraft(source,input));
 const errors=validateForConfirmation(draft);if(errors.length)throw Error(errors.join(' '));
 const out=testPricingDraft(draft,{system:'metric',values:[input.sampleQuantity],basis:input.basis,pitch:input.pitch});
 if(!out.ok)throw Error(Object.values(out.errors)[0]||'Native component test failed');
 const {measured,afterPitch,required,wasteAdded,materialCost,labourCost,total,pitchApplied}=out.result;
 return {draft,test:{measured,afterPitch,required,wasteAdded,materialCost,labourCost,total,pitchApplied}};
}

/** The ordinary Pricing Setup row mapper, not a second pricing engine. No IDs or writes. */
export function projectBipNativeComponent(configured:Record<string,unknown>,destinationId:string){
 const draft=pricingDraftSchema.parse(configured);
 const errors=validateForConfirmation(draft);if(errors.length)throw Error(errors.join(' '));
 if(draft.practicePricing||draft.priceBasis!=='purchase'||draft.pricingStrategy!=='per_unit'||!draft.sku)throw Error('Native component projection requires reviewed non-practice supplier cost');
 return nativePricingComponentFields(draft,destinationId);
}
