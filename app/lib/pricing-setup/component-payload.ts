import type { PricingDraft } from './domain';

/** Shared native Pricing Setup projection. This does not write, authorize, or mint provenance.
 * The caller validates/approves the PricingDraft and assigns its own valid draft identity. */
export function nativePricingComponentFields(d: PricingDraft, targetCollectionId: string) {
    const wasteType=d.wasteKind==='unknown'?'none':d.wasteKind;
    return {
     name:d.name,sku:d.sku||null,notes:d.notes||null,component_type:d.componentType,measurement_type:d.measurementType,
     sold_by:d.measurementType==='area'?d.soldBy:null,
     cover_width_mm:d.measurementType==='area'&&d.soldBy==='lineal'?d.coverWidthMm:null,
     quantity_spacing_m:d.measurementType==='quantity_by_spacing'?d.quantitySpacingM:null,
     quantity_spacing_allowance_percent:d.measurementType==='quantity_by_spacing'?d.spacingAllowancePercent:0,
     quantity_spacing_round_up:d.measurementType==='quantity_by_spacing'?d.spacingRoundUp:1,
     units_per_area_enabled:d.measurementType==='area'?d.unitsPerAreaEnabled:false,
     units_per_area:d.measurementType==='area'&&d.unitsPerAreaEnabled?d.unitsPerArea:null,
     default_material_rate:d.materialRate,default_labour_rate:d.labourRate,
     default_waste_type:wasteType,default_waste_percent:wasteType==='percent'?d.wasteValue??0:0,
     default_waste_fixed:wasteType==='fixed'||wasteType==='fixed_per_segment'?d.wasteValue??0:0,
     default_pitch_type:d.pitchType,pricing_strategy:d.pricingStrategy,
     pack_price:d.pricingStrategy==='per_unit'?null:d.packPrice,pack_size:d.pricingStrategy==='per_unit'?null:d.packSize,
     waste_unit:wasteType==='fixed_per_segment'?'flat_per_segment':wasteType==='fixed'?'flat':'percent',
     collection_id:targetCollectionId,takeoff_slot:d.takeoffSlot,eligible_for_orders:false,
     ...(d.practicePricing?{
      pricing_setup_practice:true,
      pricing_setup_template_slug:d.starterLibrarySlug,
      pricing_setup_template_version:d.starterTemplateVersion,
      pricing_setup_example_currency:d.practiceReferenceCurrency,
      pricing_setup_price_set_id:d.practicePriceSetId,
     }:{}),
    };
}
