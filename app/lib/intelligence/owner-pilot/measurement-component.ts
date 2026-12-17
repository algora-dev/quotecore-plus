/** A scalar attachment copies one reviewed value into a normal native
 * entry. A spacing, area-unit or effective-cover calculation is a different
 * basis and must continue through its existing specialist editor. */
type MeasurementUnit='m2'|'m'|'each';
type Candidate={
 id:string;measurement_type:string;is_active?:boolean|null;is_system?:boolean|null;
 pricing_setup_practice?:boolean|null;sold_by?:string|null;units_per_area_enabled?:boolean|null;
 quantity_spacing_m?:number|null;cover_width_mm?:number|null;
};
const nativeType={m2:'area',m:'lineal',each:'count'} as const;

export function compatibleMeasurementComponent(unit:MeasurementUnit,component:Candidate){
 return component.is_active!==false&&component.is_system!==true&&component.pricing_setup_practice!==true
  &&component.measurement_type===nativeType[unit]&&component.sold_by!=='lineal'
  &&component.units_per_area_enabled!==true&&Number(component.quantity_spacing_m??0)===0
  &&(unit!=='m'||Number(component.cover_width_mm??0)===0);
}

/** Bind the visible choice to the settings used to price it. This comparison
 * detects a stale picker. The server still reads and prices the library row. */
export function measurementComponentSnapshot(component:Record<string,unknown>){
 return JSON.stringify([
  component.id,component.company_id,component.collection_id,component.name,component.component_type,component.measurement_type,
  component.default_material_rate,component.default_labour_rate,component.default_waste_type,
  component.default_waste_percent,component.default_waste_fixed,component.pricing_strategy,
  component.pack_price,component.pack_size,component.pack_coverage_m2,
  component.quantity_display,component.cover_width_mm,component.updated_at,
 ]);
}
