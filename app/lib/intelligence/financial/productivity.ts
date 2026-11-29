import {ensure,finite,hash,id,integer,list,record,text,unique} from '../contracts/validation';
import {sameScope} from '../contracts/evidence';
import {quoteScope,type Baseline} from './model';
import {digest} from '../policy/approval';
/** Read-only evidence-backed measurements. No conversion between plan/surface
 * quantities, unlike units, or differing scope; no causality inferred. */
export function compareProduction(raw:unknown,baseline:Baseline){
 const rows=list(raw,'production measurements',(v,f)=>{const r=record(v,f,['id','scope','baselineHash','unit','quantityBasis','plannedQuantity','actualQuantity','plannedMinutes','actualMinutes','materialUnit','plannedMaterial','issuedMaterial','returnedMaterial','evidenceHash','verified']);ensure(sameScope(quoteScope(r.scope),baseline.scope)&&r.baselineHash===digest(baseline)&&r.verified===true,'production evidence or baseline');
  const plannedQuantity=finite(r.plannedQuantity,f,0,1e9),actualQuantity=finite(r.actualQuantity,f,0,1e9),plannedMinutes=integer(r.plannedMinutes,f,0,1e9),actualMinutes=integer(r.actualMinutes,f,0,1e9),plannedMaterial=finite(r.plannedMaterial,f,0,1e9),issuedMaterial=finite(r.issuedMaterial,f,0,1e9),returnedMaterial=finite(r.returnedMaterial,f,0,issuedMaterial);
  return {id:id(r.id,f),unit:text(r.unit,f,40),quantityBasis:text(r.quantityBasis,f,80),plannedQuantity,actualQuantity,plannedMinutes,actualMinutes,materialUnit:text(r.materialUnit,f,40),plannedMaterial,consumedMaterial:issuedMaterial-returnedMaterial,evidenceHash:hash(r.evidenceHash,f)};},500);unique(rows,r=>r.id,'production measurement IDs');
 return rows.map(r=>({...r,plannedUnitsPerHour:r.plannedMinutes>0?r.plannedQuantity/(r.plannedMinutes/60):null,actualUnitsPerHour:r.actualMinutes>0?r.actualQuantity/(r.actualMinutes/60):null,materialVariance:r.consumedMaterial-r.plannedMaterial,comparableScope:r.plannedQuantity===r.actualQuantity,advisoryOnly:true as const}));
}
