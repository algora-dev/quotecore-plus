/** Reuse native source calculations when a retained reviewed line is repriced.
 * This preserves measurement identity, grouping and sheet/installation bases;
 * ordinary manual lines return null and keep their existing recalculation. */
import {calculateSourceMeasurement,reconcileSourceStorage,applySourceMaterialPurchase,coveringLabourQuantity,measuredAllowance,type MeasuredAllowance,type SourceMaterialPurchase} from './source-measurement-calculation';
import {ensure,unique} from '../intelligence/contracts/validation';
type Row=Record<string,unknown>;
const obj=(x:unknown):Row=>x&&typeof x==='object'&&!Array.isArray(x)?x as Row:{};
const json=(x:unknown):string=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
/** Undefined reprices the saved basis. A receipt applies stock, null removes it. */
export function retainedSourceCalculation(component:Row,entries:Row[],coverWidthMm:number|null,replacement?:SourceMaterialPurchase|null,legacyAllowance?:MeasuredAllowance){
 const prior=obj(component.calc_audit);if(prior.sourceMeasurementVersion!==1){ensure(!entries.some(e=>obj(e.entry_inputs).source_measurement),'The source measurement audit is missing. Review this line in Intelligence.');return null;}
 ensure(entries.length>0&&entries.length<=200&&component.input_mode==='final'&&component.pitch_type==='none','Review these source measurements in Intelligence before changing their basis.');
 const snapshot=prior.sourceMeasurementEntries;
 ensure(Array.isArray(snapshot)&&snapshot.length===entries.length,'Source entries were removed or added. Review the retained job measurements in Intelligence.');
 const sorted=[...entries].sort((a,b)=>Number(a.sort_order)-Number(b.sort_order));
 let purchase=prior.materialPurchase as SourceMaterialPurchase|undefined;
 const changing=replacement!==undefined;
 const original=obj(obj(snapshot[0]).native_material_purchase).measuredAllowance;
 const saved=original===undefined?undefined:measuredAllowance(obj(original).waste_type,obj(original).waste_percent,obj(original).waste_fixed);
 const allowance=changing?(purchase?saved??legacyAllowance:measuredAllowance(component.waste_type,Number(component.waste_percent),Number(component.waste_fixed))):undefined;
 ensure(!changing||allowance,'The original waste allowance could not be verified. Open the linked covering in Quote Builder and review its measurements and allowance.');
 const library={measurement_type:component.measurement_type,default_waste_type:allowance?.waste_type??component.waste_type,default_waste_percent:allowance?.waste_percent??component.waste_percent,default_waste_fixed:allowance?.waste_fixed??component.waste_fixed,quantity_spacing_m:component.quantity_spacing_m,quantity_spacing_allowance_percent:component.quantity_spacing_allowance_percent,quantity_spacing_round_up:component.quantity_spacing_round_up};
 let calculated=sorted.map((e,i)=>{
  const inputs=obj(e.entry_inputs),m=obj(inputs.source_measurement);
  ensure(Number(e.sort_order)===i&&json(inputs)===json(snapshot[i]),'A retained source measurement or grouping changed. Review it in Intelligence.');
  const originals=Array.isArray(m.originals)?m.originals as Row[]:[];
  const quantity=originals.reduce((n,f)=>n+Number(f.physical),0),unit=originals[0]?.unit;
  return calculateSourceMeasurement({quantity,unit,measurement:m},library,i);
 });
 const features=calculated.flatMap(e=>e.sourceMeasurement.originals.map(f=>f.id));unique(features,x=>x,'retained source feature identities');
 let labourQuantity=coveringLabourQuantity(calculated,prior.assistant_measurement_source,coverWidthMm);
 const measured=calculated;
 if(purchase){
  calculated=applySourceMaterialPurchase(calculated,purchase,saved);
  ensure(coverWidthMm===null||Math.abs(coverWidthMm-purchase.effectiveCoverMm)<1e-6,'Review the sheet purchase width before repricing.');
  labourQuantity=coverWidthMm===null?purchase.netRoofAreaM2:purchase.netRoofAreaM2/(coverWidthMm/1000);
 }
 calculated=reconcileSourceStorage(calculated);
 calculated.forEach((e,i)=>ensure(Number(sorted[i].raw_value)===e.rawValue&&Number(sorted[i].value_after_waste)===e.afterWaste&&(sorted[i].pitch_degrees==null||Number(sorted[i].pitch_degrees)===0),'Stored source quantities differ from their retained native calculation. Review the measurement in Intelligence.'));
 if(changing)ensure(calculated.every((e,i)=>json(e.entryInputs)===json(snapshot[i])),'Saved covering measurements or sheet receipts changed. Review the linked line in Quote Builder.');
 if(replacement){
  ensure(coverWidthMm===null||Math.abs(coverWidthMm-replacement.effectiveCoverMm)<1e-6,'The saved covering width differs from the cut list.');
  calculated=reconcileSourceStorage(applySourceMaterialPurchase(measured,replacement,allowance));
  purchase=replacement;
  labourQuantity=coverWidthMm===null?purchase.netRoofAreaM2:purchase.netRoofAreaM2/(coverWidthMm/1000);
 }else if(replacement===null){
  calculated=reconcileSourceStorage(measured);
  purchase=undefined;
  labourQuantity=coveringLabourQuantity(measured,prior.assistant_measurement_source,coverWidthMm);
 }
 return {sourceMeasurementVersion:1 as const,sourceMeasurementEntries:changing?calculated.map(e=>e.entryInputs):snapshot,...(prior.assistant_measurement_source?{assistant_measurement_source:prior.assistant_measurement_source}:{}),...(purchase?{materialPurchase:purchase}:{}),labourQuantity,allowance,calculated};
}
