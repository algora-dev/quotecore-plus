/** Shared native Pricing Setup calculation adapter. No persistence. */
import type {PricingDraft} from './domain';
import {calculateComponentTest,type ComponentTestInput} from '@/app/components/pricing/componentTest';
export function testPricingDraft(data:PricingDraft,input:ComponentTestInput){
 return calculateComponentTest({
  name:data.name,measurementType:data.measurementType,materialRate:String(data.materialRate),labourRate:String(data.labourRate),
  wasteType:data.wasteKind==='unknown'?'none':data.wasteKind,wasteAmount:String(data.wasteValue??0),pitchType:data.pitchType,
  strategy:data.pricingStrategy,packPrice:String(data.packPrice??''),packSize:String(data.packSize??''),packCoverage:'',heightMm:'',depthMm:'',timeUnit:'hr',
  soldBy:data.soldBy??'area',coverWidthMm:String(data.coverWidthMm??''),quantitySpacingM:String(data.quantitySpacingM??''),
  quantitySpacingAllowance:String(data.spacingAllowancePercent),quantitySpacingRoundUp:data.spacingRoundUp,
  unitsPerAreaEnabled:data.unitsPerAreaEnabled,unitsPerAreaM2:String(data.unitsPerArea??''),
 },input);
}
