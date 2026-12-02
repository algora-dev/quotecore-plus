import type {CanonicalRoof} from '../intelligence/roofing/canonical-review';
import type {RequirementRow} from '../intelligence/roofing/requirements';
import type {CostPreview} from '../intelligence/roofing/native-cost-review';
import type {ExportMode,Sheet,RecordRow} from './tabular';
const scalar=(v:unknown):string|number|null=>typeof v==='string'||typeof v==='number'&&Number.isFinite(v)?v:null;
const purchase=(l:CostPreview['lines'][number]):RecordRow=>({requirement:l.requirement,component_id:l.componentId,component_revision:l.componentRevision,physical_basis:l.physical.basis,physical_unit:l.physical.unit,physical_quantity:l.physical.value,native_adjusted_quantity:l.nativeQuantity,priced_quantity:l.pricedQuantity,priced_unit:l.pricedQuantity===null?null:'pack',pricing_strategy:scalar(l.calculation.pricingStrategy),pack_count:scalar(l.calculation.packCount),pack_size:scalar(l.calculation.packSize),pack_coverage_m2:scalar(l.calculation.packCoverageM2),waste_type:l.wasteType,waste_percent:l.wastePercent,waste_fixed:scalar(l.calculation.wasteFixed)});
export function intelligenceSheets(roof:CanonicalRoof,requirements:RequirementRow[],revision:number,mode:ExportMode,price?:CostPreview):Sheet[]{
 if(price&&(price.sourceHash!==roof.sourceHash||price.sourceFingerprint!==roof.inputFingerprint))throw Error('Current reviewed cost unavailable');
 const sheets:Sheet[]=[{name:'Summary',rows:[{source:roof.source,source_hash:roof.sourceHash,revision,source_fingerprint:roof.inputFingerprint,exported_at:new Date().toISOString(),status:'Conditional candidate; no commercial approval',scope:'Missing is not zero; no independent accuracy verification',purchasing_status:price?'Current reviewed candidate':'Held: current reviewed purchasing quantities unavailable'}]}];
 if(mode!=='pricing'){
 if(price)sheets.push({name:'Purchasing quantities',rows:price.lines.map(purchase)});
 const rows:RecordRow[]=roof.quantities.map(q=>({id:'roof',basis:q.basis,unit:q.unit,value:q.value,status:q.value===null?'held':'candidate'}));
 for(const f of roof.faces)for(const [basis,value,unit] of [['projected-area',f.projected,'m2'],['gross-surface',f.gross,'m2'],['modelled-net-surface',f.net,'m2'],['pitch',f.pitch,'deg']] as const)rows.push({id:f.id,basis,unit,value,source_refs:f.sourceRefs.filter(r=>/^(?:PDF|DXF|IFC):[A-Za-z0-9:._ -]{1,80}$/.test(r)&&!r.includes('.pdf')&&!r.includes('.dxf')&&!r.includes('.ifc')).join('; '),status:value===null?'held':'candidate'});
 for(const e of roof.edges)for(const [basis,value] of [['projected-length',e.projected],['physical-length',e.physical]] as const)rows.push({id:e.id,basis,unit:'m',value,edge_kind:e.kind,faces:e.faces.join('; '),status:value===null?'held':'candidate'});
 sheets.push({name:'Measurements',rows},{name:'Requirements',rows:requirements.map(r=>({id:r.id,label:r.label,status:r.state,applicability:r.applicability,basis:r.quantity?.basis??null,unit:r.quantity?.unit??null,value:r.quantity?.value??null,features:r.quantity?.features.join('; ')??null}))});
 }
 if(mode!=='quantities'){
 if(!price||price.sourceHash!==roof.sourceHash||price.sourceFingerprint!==roof.inputFingerprint)throw Error('Current reviewed cost unavailable');
 sheets.push({name:'Pricing',rows:price.lines.map(l=>({...purchase(l),name:l.name,currency:price.currency,status:'conditional direct cost',pack_price:scalar(l.calculation.packPrice),material_rate:l.materialRate,labour_rate:l.labourRate,material_cost:l.materialCost,labour_cost:l.labourCost}))},{name:'Cost totals',rows:[{currency:price.currency,material:price.costs.material,labour:price.costs.labour,direct:price.costs.direct,review_revision:price.jobRevision,status:'Conditional direct cost; not customer quote'}]},{name:'Unresolved',rows:price.unresolved.map(r=>({id:r.id,label:r.label,applicability:r.applicability,status:'unpriced'}))});
 }
 return sheets;
}
