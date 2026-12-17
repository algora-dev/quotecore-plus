/** B3.9.2a standard functional concepts, not products or mandatory code requirements. */
import type {CanonicalRoof,RoofQuantity} from './canonical-review';
export const REQUIREMENTS_VERSION=4;
export const ROOF_REQUIREMENTS=[
 ['covering','Roof covering','Profile, gauge, finish, colour, layout, laps and sheet lengths','roof|longrun|sheet|tile'],
 ['underlay','Underlay','Type, laps and coverage','underlay|membrane'],
 ['insulation','Insulation','Type, thickness and coverage','insulation'],
 ['ridge','Ridge flashing','Detail, laps and termination','ridge'],
 ['hip','Hip flashing','Detail, laps and termination','hip'],
 ['valley','Valley flashing','Detail, width, laps and drainage','valley'],
 ['barge','Barge / rake flashing','Detail and rake boundary','barge|rake'],
 ['apron','Apron / wall flashing','Wall interfaces and abutments','apron|wall flashing'],
 ['other-flashing','Other flashings / closures','High edges, transitions, closures and junctions','flashing|closure'],
 ['fixings','Fixings / sealants','Product, spacing, fixing zones and substrate','fixing|screw|fastener|sealant'],
 ['penetrations','Penetrations / openings','Count, size, type and treatment','penetration|boot|skylight'],
 ['ventilation','Ventilation','System and capacity','vent'],
 ['gutter','Gutter / spouting','Scope, profile, outlets and edge assignment','gutter|spout'],
 ['outlets','Outlets / downpipes','Count, size, route and connections','outlet|downpipe'],
 ['labour','Labour / installation','Productivity, complexity, crew and method','labour|labor|install'],
 ['services','Subcontract / other services','Scope and service rates','service|subcontract'],
 ['access','Access / safety','Height, scaffold, edge protection and access','scaffold|access|safety'],
 ['lifting','Lifting / freight','Handling, delivery and lifting','lift|freight|crane|delivery'],
 ['removal','Removal / disposal','Existing roof, removal and waste disposal','removal|disposal'],
 ['warranty','Warranty / terms / exclusions','Contract conditions and exclusions','warranty|terms'],
 ['battens','Battens','Spacing, substrate and lengths','batten'],
 ['purlins','Purlins','Spacing, substrate and lengths','purlin|perlin'],
 ['fascia','Fascia','Profile and edge length','fascia'],
 ['special-roof','Special roof features','Separate roof systems and additional assemblies','lower roof|flat roof|roof extension'],
 ['membrane','Membrane roofing','Separate roof covering and system specification','membrane roof|membrane roofing'],
 ['dormer','Dormers','Count and associated measured assemblies','dormer'],
 ['dutch-gable','Dutch gables','Count and associated measured assemblies','dutch gable|gablet'],
 ['chimney','Chimneys','Count, dimensions and flashing treatment','chimney'],
] as const;
export type RequirementId=typeof ROOF_REQUIREMENTS[number][0];
export type ScopeDecision={requirement:RequirementId;applicability:'applicable'|'excluded'|'unknown';reason:string;fingerprint:string;actor:string;at:string;jobRevision:number};
export type RequirementRow={id:RequirementId;label:string;detail:string;applicability:ScopeDecision['applicability'];state:'proposed'|'unresolved'|'excluded';quantity:RoofQuantity|null;observedQuantity?:RoofQuantity|null;decision:ScopeDecision|null;reason:string};
export function requirementEdgeKinds(id:RequirementId):readonly string[]|null{
 switch(id){
  case 'fascia':return ['eave-candidate','gutter','rake-candidate','barge'];
  case 'barge':return ['rake-candidate','barge'];
  case 'gutter':return ['eave-candidate','gutter'];
  case 'ridge':
  case 'hip':
  case 'valley':return [id];
  default:return null;
 }
}
export function requirementReview(roof:CanonicalRoof,history:readonly ScopeDecision[]=[]):RequirementRow[]{
 return ROOF_REQUIREMENTS.map(([id,label,detail])=>{
  const decision=[...history].reverse().find(x=>x.requirement===id&&x.fingerprint===roof.inputFingerprint)??null;
  let quantity:RoofQuantity|null=null,partial:RoofQuantity|null=null;
  // Insulation can follow ceilings, selected roof planes or several product
  // layers. Roof scope or a product mapping does not establish that coverage.
  // Retain it as a local requirement until a source-bound coverage basis exists;
  // do not substitute whole-roof area or a printed schedule total here.
  if(id==='covering'||id==='underlay'||id==='labour'||id==='fixings')quantity=roof.quantities.find(x=>x.basis==='gross-surface'&&x.value!==null)??null;
  if(id==='penetrations')quantity=roof.quantities.find(x=>x.basis==='opening-count'&&x.value!==null)??null;
  const kinds=requirementEdgeKinds(id);
  if(kinds){
   const es=roof.edges.filter(e=>kinds.includes(e.kind));
   const known=es.filter(e=>e.physical!==null);if(known.length)partial={basis:'physical-length',unit:'m',value:known.reduce((n,e)=>n+e.physical!,0),features:known.map(e=>e.id)};
   // Keep measured plan runs visible when no physical length qualifies. This
   // observation is deliberately never assigned to quantity or native pricing.
   else if(es.length&&es.every(e=>Number.isFinite(e.projected)&&e.projected>=0)&&es.some(e=>e.projected>0))partial={basis:'projected-length',unit:'m',value:es.reduce((n,e)=>n+e.projected,0),features:es.map(e=>e.id)};
   if(!kinds.some(k=>roof.edgeGroupHeld?.includes(k))){
    const exact=kinds.length===1&&(kinds[0]==='ridge'||kinds[0]==='hip'||kinds[0]==='valley')?roof.edgeGroupQuantities?.[kinds[0]]:undefined;
    if(exact)quantity=exact.value===null?null:exact;else if(es.length&&es.every(e=>e.physical!==null))quantity={basis:'physical-length',unit:'m',value:es.reduce((s,e)=>s+e.physical!,0),features:es.map(e=>e.id)};
   }
  }
  const applicability=decision?.applicability??'unknown';
  return {id,label,detail,applicability,state:applicability==='excluded'?'excluded':quantity?'proposed':'unresolved',quantity:applicability==='excluded'?null:quantity,observedQuantity:quantity??partial,decision,reason:applicability==='excluded'?'Explicit job scope exclusion; physical observations retained.':quantity?(id==='gutter'||id==='barge'?'Candidate edge length; gutter or flashing assignment not confirmed.':id==='labour'?'Roof area reference only; labour hours and productivity not established.':id==='fixings'?'Roof surface reference only; use the selected product density, fixing zones and scope. This is not a screw count.':id==='penetrations'?'Modelled opening count only; penetration type, treatment and complete job scope require verification.':'Conditional physical basis only; scope, specification, purchase quantity and pricing not approved.'):id==='insulation'?'Insulation requires separately measured coverage, layer count and system basis (ceiling or roof plane) before pricing. Whole-roof surface area does not establish its quantity.':partial?(partial.basis==='projected-length'?'Projected source length only; physical length and pricing remain held.':'Known partial physical length only; full requirement held.'):'No reliable quantity basis yet; review source and scope. Missing is not zero.'};
 });
}
export function appendScopeDecision(roof:CanonicalRoof,history:readonly ScopeDecision[],raw:unknown,actor:string,revision:number,at:string):ScopeDecision[]{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid scope decision');const x=raw as Record<string,unknown>;
 if(x.fingerprint!==roof.inputFingerprint||x.approved!==true)throw Error('Review changed or confirmation missing');
 if(!ROOF_REQUIREMENTS.some(r=>r[0]===x.requirement)||(typeof x.applicability!=='string'||!['applicable','excluded','unknown'].includes(x.applicability))||typeof x.reason!=='string'||!x.reason.trim()||x.reason.length>500||/\u0000/.test(x.reason))throw Error('Choose scope and provide a reason');
 if(history.length>=200)throw Error('Scope review history limit reached; contact support before further changes');
 return [...history,{requirement:x.requirement as RequirementId,applicability:x.applicability as ScopeDecision['applicability'],reason:x.reason.trim(),fingerprint:roof.inputFingerprint,actor,at,jobRevision:revision}];
}

/** One explicit owner confirmation of a chosen set of measured requested items.
 * Does not approve quantities, infer excluded work, or modify company mappings. */
export function appendRequestedScopeBatch(roof:CanonicalRoof,history:readonly ScopeDecision[],raw:unknown,requested:ReadonlySet<string>,actor:string,revision:number,at:string):ScopeDecision[]{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid requested scope review');const x=raw as Record<string,unknown>;
 if(x.approved!==true||x.fingerprint!==roof.inputFingerprint||!Array.isArray(x.requirements)||!x.requirements.length||x.requirements.length>ROOF_REQUIREMENTS.length||new Set(x.requirements).size!==x.requirements.length)throw Error('Confirm the exact current requested scope');
 const rows=requirementReview(roof,history);let next=[...history];
 for(const id of x.requirements){const r=rows.find(r=>r.id===id);if(!r||!requested.has(r.id)||r.applicability!=='unknown'||!r.quantity||r.quantity.value===null||r.quantity.value<=0||!r.quantity.features.length)throw Error('Only current measured, requested, undecided requirements can be confirmed');
  next=appendScopeDecision(roof,next,{requirement:r.id,applicability:'applicable',reason:'Owner confirmed this requested measured item in the job scope review.',fingerprint:roof.inputFingerprint,approved:true},actor,revision,at);
 }
 return next;
}
