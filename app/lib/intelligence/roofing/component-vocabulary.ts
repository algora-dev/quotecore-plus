/** One read-only interpretation of existing component labels, call names,
 * native takeoff slots and Assistant concept assignments. No new user store.
 * Classification is discovery, not a specification or substitution approval. */
import {ROOF_REQUIREMENTS,type RequirementId} from './requirements';
import {currentPageScan} from '../owner-pilot/page-image-binding';
import type {State} from '../owner-pilot/core';
import {normalizeConceptAlias,BUILTIN_CONCEPTS,type AssistantConcept} from '../../smart-assistant/workflow-controller/vocabulary';
export type RoofComponentMetadata={concepts:readonly AssistantConcept[];assignments:readonly {id:string;collectionId:string;conceptKey:string|null}[];available:boolean};
export type RoofLibraryRow={id?:unknown;name?:unknown;collection_id?:unknown;measurement_type?:unknown;takeoff_slot?:unknown;assistant_call_name?:unknown};
const aliases:Partial<Record<RequirementId,readonly string[]>>={covering:['roof covering','roof cover','roof area','longrun','long run','trapezoidal','corrugate','corrugated','custom orb','standing seam','five rib','5 rib','trim rib','trimrib','v deck','vdeck','plumb deck','plumbdeck','roof tile','roof tiles','shingle','shingles','roof sheet','roof sheets'],underlay:['underlay','underlayment','roofing paper'],insulation:['insulation'],ridge:['ridge','ridging'],hip:['hip','broken hip'],valley:['valley'],barge:['barge','rake','verge'],apron:['apron','wall flashing','abutment flashing'], 'other-flashing':['custom flashing','other flashing','parapet','transition flashing','closure'],fixings:['fixing','screw','fastener','sealant','clip'],penetrations:['penetration','opening','skylight','pipe boot'],ventilation:['ventilation','roof vent'],gutter:['gutter','spouting'],outlets:['outlet','downpipe'],labour:['labour','labor','installation'],services:['subcontract','service'],access:['scaffold','access','edge protection'],lifting:['lifting','freight','crane','delivery'],removal:['removal','disposal'],warranty:['warranty'],battens:['batten'],purlins:['purlin','perlin'],fascia:['fascia'],'special-roof':['flat roof','lower roof','roof extension'],membrane:['membrane roof','membrane roofing','roof membrane'],dormer:['dormer'],'dutch-gable':['dutch gable','gablet'],chimney:['chimney']};
const norm=(v:unknown)=>typeof v==='string'?normalizeConceptAlias(v.normalize('NFKC')):'';
const has=(s:string,a:string)=>!!a&&` ${s} `.includes(` ${a} `);
const keyMap:Record<string,RequirementId>={roof_area:'covering',spouting:'gutter'};
const vocabulary=ROOF_REQUIREMENTS.map(([id,label])=>({id,terms:[...new Set([id,label,...(aliases[id]??[]),...BUILTIN_CONCEPTS.filter(c=>(keyMap[c.key]??c.key)===id).flatMap(c=>[c.displayName,...c.aliases.filter(a=>a!=='roof')])].map(norm))]}));
function requirementHits(value:unknown,exact=false):RequirementId[]{
 const s=norm(value);if(!s)return [];const direct=typeof value==='string'&&Object.prototype.hasOwnProperty.call(keyMap,value)?keyMap[value]:undefined;if(direct)return [direct];
 const hits=vocabulary.flatMap(v=>v.terms.filter(a=>exact?s===a:has(s,a)).map(a=>({id:v.id,term:a})));
 // Longer specific phrases suppress only nested generic matches, not other
 // independent roles: e.g. roof covering screws remain ambiguous.
 const precise=hits.filter(h=>!hits.some(o=>o.id!==h.id&&o.term!==h.term&&has(o.term,h.term)));
 const ids=[...new Set(precise.map(h=>h.id))];
 // Profile words are contextual when a component is explicitly a different
 // roofing role (e.g. trapezoidal ridge flashing). A literal roof-cover
 // phrase mixed with another role remains ambiguous.
 if(ids.includes('covering')&&ids.length>1&&!precise.some(h=>h.id==='covering'&&['roof covering','roof cover','roof area','roof sheet','covering'].map(norm).includes(h.term)))return ids.filter(id=>id!=='covering');
 return ids;
}
export function requirementKeyword(value:unknown,exact=false):RequirementId|null{const ids=requirementHits(value,exact);return ids.length===1?ids[0]:null;}
export type ProfileFamily='trapezoidal'|'corrugated'|'standing-seam'|'membrane'|'tile'|'shingle';
function profileFamilies(value:unknown):ProfileFamily[]{
 const s=norm(value);const families:[ProfileFamily,string[]][]=[['trapezoidal',['trapezoidal','five rib','5 rib','trim rib','trimrib','v deck','vdeck','plumb deck','plumbdeck']],['corrugated',['corrugate','corrugated','custom orb']],['standing-seam',['standing seam']],['membrane',['membrane']],['tile',['tile','tiles','tiled']],['shingle',['shingle','shingles','shingled']]];
 return families.filter(([,terms])=>terms.some(t=>has(s,norm(t)))).map(([family])=>family);
}
export function profileFamily(value:unknown):ProfileFamily|null{const found=profileFamilies(value);return found.length===1?found[0]:null;}
export function classifyRoofComponent(row:RoofLibraryRow,metadata?:RoofComponentMetadata){
 const assignment=metadata?.assignments.find(m=>m.id===row.id&&m.collectionId===row.collection_id);
 const concept=metadata?.concepts.find(c=>c.key===assignment?.conceptKey);
 // Custom concept labels/aliases may identify a generic category; behavior
 // alone is not identity (a custom flashing can use ridge calculation).
 const fromConcept=concept?[...new Set([concept.key,concept.displayName,...concept.aliases].map(v=>requirementKeyword(v,true)).filter(Boolean))]:[];
 const explicit=fromConcept.length===1?fromConcept[0]:null;
 const slot=requirementKeyword(row.takeoff_slot,true),calls=requirementHits(row.assistant_call_name),names=requirementHits(row.name),call=calls.length===1?calls[0]:null;
 const ids=[...new Set([explicit,slot,...calls,...names].filter(Boolean))];
 const families=[...new Set([...profileFamilies(row.name),...profileFamilies(row.assistant_call_name)])];const family=families.length===1?families[0]:null;
 // Conflicting identities must not be assigned by a convenient label.
 return {requirement:ids.length===1?ids[0] as RequirementId:null,family,conflict:ids.length>1||fromConcept.length>1||families.length>1,explicit:!!explicit,evidence:explicit?'company concept':slot?'native slot':call?'call name':'component name'};
}
export function measurementCompatible(requirement:RequirementId,type:unknown){
 if(['covering','membrane','underlay','insulation'].includes(requirement))return type==='area';
 if(['ridge','hip','valley','barge','apron','gutter','fascia'].includes(requirement))return ['lineal','linear','multi_lineal','quantity_by_spacing'].includes(String(type));
 return typeof type==='string'&&type.length>0;
}
export function discoveryMatches(rows:readonly RoofLibraryRow[],collections:ReadonlyMap<unknown,string>,metadata?:RoofComponentMetadata){
 const classified=rows.map(row=>({row,classification:classifyRoofComponent(row,metadata)}));
 return ROOF_REQUIREMENTS.map(([id,label])=>({id,label,items:classified.filter(({row,classification:c})=>!c.conflict&&c.requirement===id&&measurementCompatible(id,row.measurement_type)).sort((a,b)=>Number(b.classification.explicit)-Number(a.classification.explicit)).slice(0,6).map(({row,classification:c})=>({name:String(row.name),library:collections.get(row.collection_id)??'Unknown collection',type:String(row.measurement_type),family:c.family,evidence:c.evidence}))}));
}

/** Geometry notes are observations. Only explicit roof-covering language can
 * constrain a product suggestion. Floor tiles, gutter profiles, underlays and
 * prompts to verify an unknown material are not roof specifications. */
function scanCoveringFamilies(clause:string):ProfileFamily[]{
 if(/\?|\b(?:no|not|without|unknown|unconfirmed|uncertain|unspecified|possible|possibly|may|might|could|assume[ds]?|unclear|unreadable|verify|whether|if)\b/i.test(clause))return [];
 if(/\b(?:existing|retained)\b/i.test(clause)&&!/\b(?:new|proposed|match|replace|replacement|provide)\b/i.test(clause))return [];
 const s=norm(clause);
 return profileFamilies(s).filter(family=>{
  if(family==='tile')return /\b(?:roof(?:ing)? tile|tile[sd]? roof(?:ing)?|roof (?:covering |to be )?(?:(?:concrete|clay|slate|metal) )?tile[sd]?)\b/.test(s);
  if(family==='membrane')return /\b(?:membrane roof(?:ing)?|roof(?:ing)? (?:covering )?membrane)\b/.test(s);
  if(family==='shingle')return /\b(?:roof(?:ing)? shingle|shingled? roof(?:ing)?|asphalt shingle)\b/.test(s);
  return /\b(?:roof(?:ing)?|roof sheet|long run|longrun)\b/.test(s)&&!/\b(?:gutter|spouting|fascia|cladding|fence|wall|flashing)\b/.test(s);
 });
}

export type CoveringEvidence={
 family:ProfileFamily|'ambiguous'|null;page:number|undefined;
 fromScan:boolean;matchExisting:boolean;
};
export function coveringDrawingPage(state:State){
 return state.source?.kind==='image'||state.estimatingAgent?.extraction==='image'
  ?state.plan?.page:state.pdfNativePage??state.plan?.page;
}
/** Restrict both sources to the selected drawing. currentPageScan checks the
 * completed attempt, original source, rendered image and retained page tags.
 * Never mine the provider transcript, job title, other pages or saved prices. */
export function coveringEvidence(state:State):CoveringEvidence{
 const source=state.source,agent=state.estimatingAgent,page=coveringDrawingPage(state);
 const drawing=source?.hash&&state.dossier?.sourceHash===source.hash?state.dossier.pages.find(p=>p.page===page):undefined;
 const result:CoveringEvidence={family:null,page,fromScan:false,matchExisting:false};
 if(!source?.hash||!page||drawing?.drawingIndex)return result;
 const families=new Set<ProfileFamily>();
 const add=(found:ProfileFamily[],text:string)=>{
  for(const family of found)families.add(family);
  if(found.length&&/\bmatch(?:ing)? (?:the )?existing\b/i.test(text))result.matchExisting=true;
 };
 for(const hit of drawing?.hits??[]){
  if(hit.kind!=='covering'||/underlay/i.test(hit.excerpt)&&!/trapezoidal|corrugat|standing.seam|longrun|roof covering|membrane roof|roof tile|shingle/i.test(hit.excerpt))continue;
  add(profileFamilies(hit.excerpt),hit.excerpt);
 }
 if(state.plan?.page===page&&state.attempts?.length&&(!agent||agent.sourceHash===source.hash&&(agent.page===null||agent.page===page))&&
    (source.kind==='image'||!agent?.extraction||agent.extraction==='image')){
  const scan=currentPageScan(state);
  for(const note of scan?.geometry.notes??[])for(const clause of note.split(/[.;\n]/)){
   const found=scanCoveringFamilies(clause);
   if(found.length){result.fromScan=true;add(found,clause);}
  }
 }
 result.family=families.size===1?[...families][0]:families.size?'ambiguous':null;
 return result;
}
export function coveringProfileEvidence(state:State){return coveringEvidence(state).family;}

export function coveringReviewAdvice(evidence:CoveringEvidence):string|null{
 const {family,fromScan,matchExisting,page}=evidence;
 if(!family)return null;
 if(family==='ambiguous')return 'The covering evidence on page '+page+' conflicts or describes multiple systems. Check the drawing and separate the roof areas before pricing a whole-roof covering.';
 const label=family==='tile'?'roof tiles':family.replace('-',' ')+' roofing';
 return (fromScan?'The scan of page ':'The drawing on page ')+page+' indicates '+label+
  (matchExisting?' to match the existing roof. Check which areas require new covering.':'.')+
  ' Choose a matching product or confirm a substitution for this job.';
}
