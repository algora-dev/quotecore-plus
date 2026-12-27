/** Conditional job-only costing against canonical source and native library. No quote write,
 * no inferred rate, no promotion of private BIP observations or candidate geometry. */
import {canonicalRoof,type RoofSource,type CanonicalRoof} from './canonical-review';
import {requirementReview,appendRequestedScopeBatch} from './requirements';
import {prepareAgentRoofReview,restoredAgentRoof,agentGeometryFingerprint,parseAgentRoofReview,agentReviewSource} from './agent-review';
import {agentCandidateRoof} from './agent-candidate';
import {currentAgent,type AgentComponentSelection} from '../owner-pilot/estimating-agent';
import {captureActiveSource} from '../owner-pilot/job-sources';
import {classifyRoofComponent,coveringEvidence,coveringProfileEvidence,coveringReviewAdvice,requirementKeyword,type RoofComponentMetadata,type ProfileFamily} from './component-vocabulary';
import {proposalRequirementsRoof} from './proposal-requirements';
import {requestedRequirements} from './intake-scope';
import type {State} from '../owner-pilot/core';
import type {CostSelection} from './native-cost-contract';
import {methodRequirements,methodStatus,parseMethodRef,resolveMethod,proposeMethod,approveMethod,type MethodSettings} from './company-methods';
import type {RuleRow} from '../owner-pilot/company-defaults';
export type {CostSelection,CostReview} from './native-cost-contract';
import {ensure,record,text,list,choice,unique,finite,hash} from '../contracts/validation';
import {digest,canonicalJson} from '../policy/approval';
import {parseDraft,buildDraft} from '../../smart-assistant/v2/draft-plan';
import {computeQuoteTotals,type QuoteComponent} from '../../pricing/engine';
import {isUuid} from '../../smart-assistant/v2/contracts';
import {preferredComponent,inheritedStockSettingsIssue,type BusinessMemoryView} from '../owner-pilot/business-memory';
import {measurementReview,type ResolvedMeasurementGroup} from './measurement-entries';
import {ownerConfirmedSubstitution,sheetPlanningIssue,sheetProductBinding} from './sheet-eligibility';
import {currentMaterialPurchase} from './agent-material-plan';
type Row=Record<string,unknown>;
export type CostJob={id:string;revision:number;state:State};
export type CostLibrary={currency:string;collection:Row;rows:Row[];metadata?:RoofComponentMetadata;businessMemory?:BusinessMemoryView};
const supported=methodRequirements;
const good=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
/** Legacy native PDF/DXF reviews keep their existing route. A model or image
 * agent candidate enters the common calculator only through its exact explicit
 * review receipt; the image projection alone never enables native handoff. */
function costSource(state:State,roof:CanonicalRoof,user?:string){
 if(state.agentRoofReview){
  const receipt=parseAgentRoofReview(state.agentRoofReview);
  ensure(agentReviewSource(receipt)===roof.source&&receipt.geometryFingerprint===roof.inputFingerprint&&(user===undefined||receipt.actor===user),'exact current owner-reviewed candidate source');
  return;
 }
 ensure(roof.source==='pdf'||roof.source==='model'&&state.structured?.source.format==='dxf','native PDF or DXF, or explicitly reviewed agent source, required for cost review');
}
function libraryCheck(company:string,lib:CostLibrary){
 ensure(/^[A-Z]{3}$/.test(lib.currency)&&isUuid(lib.collection.id)&&lib.collection.company_id===company&&lib.collection.is_bootstrap===true&&(lib.collection.currency==null||lib.collection.currency===lib.currency),'native workspace currency and default collection');
 ensure(lib.rows.length<=1000&&lib.rows.every(r=>r.company_id===company&&r.collection_id===lib.collection.id&&r.is_active===true&&isUuid(r.id)),'native library scope');unique(lib.rows,r=>String(r.id),'native library identities');
}
/** Match dimensions first; specialised native calculations are invoked by the
 * explicit source-measurement draft route, never by loosening manual input. */
const scalar=(r:Row)=>r.pricing_setup_practice===false&&['area','lineal','linear','multi_lineal','quantity_by_spacing','count','quantity','fixed'].includes(String(r.measurement_type))&&['none','percent','fixed','fixed_per_segment'].includes(String(r.default_waste_type??'none'))&&['per_unit','per_pack_area','per_pack_length','per_pack_coverage'].includes(String(r.pricing_strategy??'per_unit'));
function dimensionMatches(r:Row,unit:string){return unit==='m2'?r.measurement_type==='area':unit==='m'?['lineal','linear','multi_lineal','quantity_by_spacing'].includes(String(r.measurement_type)):unit==='each'?['count','quantity','fixed'].includes(String(r.measurement_type)):false;}
function capabilityReason(r:Row):string|null{
 if(!scalar(r))return 'This product uses a quantity configuration that is not supported by the source-measurement adapter.';
 const strategy=String(r.pricing_strategy??'per_unit'),type=String(r.measurement_type),cover=r.sold_by==='lineal';
 if(type!=='quantity_by_spacing'&&Number(r.quantity_spacing_m??0)>0)return 'This product has a spacing interval but a different measurement type. Review the native component configuration.';
 if(cover&&(type!=='area'||!good(r.cover_width_mm)||Number(r.cover_width_mm)<=0||!['per_unit','per_pack_length'].includes(strategy)))return 'Lineal roofing needs a positive effective cover and a lineal purchase strategy.';
 if(!cover&&strategy==='per_pack_length'&&!['lineal','linear','multi_lineal'].includes(type))return 'Length packs require a measured lineal quantity.';
 if(['per_pack_area','per_pack_coverage'].includes(strategy)&&(type!=='area'||cover))return 'Area packs require an area purchase basis.';
 if(r.units_per_area_enabled===true&&(type!=='area'||cover||!good(r.units_per_area)))return 'Area-unit counting needs an area basis and a configured units-per-area rate.';
 if(type==='quantity_by_spacing'&&(!good(r.quantity_spacing_m)||Number(r.quantity_spacing_m)<=0||![1,5,10].includes(Number(r.quantity_spacing_round_up??1))||strategy!=='per_unit'))return 'Spacing products need valid spacing, count rounding and per-unit pricing.';
 return null;
}
function measuredEntries(roof:CanonicalRoof,groups:ResolvedMeasurementGroup[]){return groups.map(g=>({quantity:g.physical,unit:g.unit,measurement:{version:1,sourceHash:roof.sourceHash,sourceFingerprint:roof.inputFingerprint,requirement:g.requirement,groupId:g.id,label:g.label,allowanceBasis:g.allowanceBasis,originals:g.features,...(g.waste?{waste:g.waste}:{})}}));}

/** A clear can follow apply immediately, before the next estimate exists.
 * Rebuild the same source binding and groups used by prepareProposalCosts. */
export function currentCoveringInput(job:CostJob){
 const candidate=agentCandidateRoof(job.state);
 if(!candidate)return;
 const roof={...candidate,inputFingerprint:agentGeometryFingerprint(job.state)};
 const covering=measurementReview(roof,job.state.measurementGroups).requirements.find(r=>r.id==='covering');
 if(!covering?.groups.length||covering.held)return;
 return {source:{kind:'intelligence',jobId:job.id,source:roof.source,sourceHash:roof.sourceHash,sourceFingerprint:roof.inputFingerprint},
  entries:measuredEntries(roof,covering.groups)};
}

export function costOptions(company:string,job:CostJob,source:unknown,lib:CostLibrary,methods?:ReturnType<typeof methodStatus>,requested?:ReadonlySet<string>){
 libraryCheck(company,lib);const roof=canonicalRoof(job.state,source);costSource(job.state,roof);
 return costOptionsForRoof(company,job,roof,lib,methods,requested);
}
export function costOptionsForRoof(company:string,job:CostJob,roof:CanonicalRoof,lib:CostLibrary,methods?:ReturnType<typeof methodStatus>,requested?:ReadonlySet<string>){
 libraryCheck(company,lib);
 const requirements=requirementReview(roof,job.state.roofScopeHistory).filter(r=>(supported as readonly string[]).includes(r.id)&&(r.applicability==='applicable'||r.applicability==='unknown'&&requested?.has(r.id))&&r.quantity&&r.quantity.value!==null&&r.quantity.value>0&&r.quantity.features.length>0);
 const collectionRevision=digest(lib.collection);
 const measurements=measurementReview(roof,job.state.measurementGroups);
 const choices=requirements.map(r=>{const measured=measurements.requirements.find(x=>x.id===r.id);return {id:r.id,label:r.label,quantity:r.quantity!,measurementGroups:measured?.groups??[],measurementHeld:!measured||measured.held,items:lib.rows.filter(l=>measured&&!measured.held&&!capabilityReason(l)&&dimensionMatches(l,r.quantity!.unit)&&(r.id!=='fixings'||l.units_per_area_enabled===true)).map(l=>({id:String(l.id),name:String(l.name),revision:digest(l),materialRate:l.default_material_rate,labourRate:l.default_labour_rate,strategy:l.pricing_strategy}))};});
 const suggestions=suggestCostSelections(choices,lib,collectionRevision,methods,coveringProfileEvidence(job.state));
 return {revision:job.revision,fingerprint:roof.inputFingerprint,currency:lib.currency,collection:String(lib.collection.name),collectionRevision,measurementReview:measurements,...(methods?{methods:methods.active,methodConflicts:methods.conflicts}:{}),requirements:choices,suggestions};
}
/** Candidate-only assignment: prefer an exact current approved mapping, then
 * a unique generic requirement identity using existing component metadata.
 * A stale/conflicting mapping never silently falls back. No inferred products,
 * zero-rate approval, scope approval, duplicate component, or commercial write. */
const isLongRunCovering=(r:Row)=>{
 const n=String(r.name??'').toLowerCase();
 return r.sold_by==='lineal'||/\b(?:long\s*run|corrugat|rib|trapezoidal|v[\s-]?deck|standing\s*seam|custom\s*orb|sheet|iron|colorsteel|zincalume)\b/.test(n);
};

export function suggestCostSelections(choices:readonly {id:CostSelection['requirement'];label:string;items:readonly {id:string;name:string;revision:string}[]}[],lib:CostLibrary,collectionRevision:string,methods?:ReturnType<typeof methodStatus>,family:ProfileFamily|'ambiguous'|null=null):CostSelection[]{
 const out:CostSelection[]=[];
 if(choices.some(r=>{const id=requirementKeyword(r.label,true);return id!==null&&id!==r.id;}))return out;
 const key=(v:string)=>v.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
 const usedIds=new Set<string>();
 for(const r of choices){
  if(r.id==='labour'||methods?.conflicts.some(k=>k===r.id))continue;
  const eligible=r.items.filter(i=>{
   if(usedIds.has(i.id))return false;
   const l=lib.rows.find(x=>x.id===i.id);
   return l?.is_system===false&&l.is_active===true&&l.pricing_setup_practice===false&&good(l.default_labour_rate)&&good(l.default_material_rate);
  });
  const strictCompatible=(i:typeof eligible[number])=>{const l=lib.rows.find(x=>x.id===i.id)!;const c=classifyRoofComponent(l,lib.metadata);return !c.conflict&&(c.requirement===null||c.requirement===r.id)&&(r.id!=='covering'||family===null||family!=='ambiguous'&&c.family===family);};
  const roleCompatible=(i:typeof eligible[number])=>{const l=lib.rows.find(x=>x.id===i.id)!;const c=classifyRoofComponent(l,lib.metadata);return !c.conflict&&c.requirement===r.id;};
  if(lib.businessMemory){
   // Product preferences are not blanket substitution or zero-labour approvals.
   const saved=preferredComponent(lib.businessMemory,r.id,family,{collectionId:String(lib.collection.id),collectionRevision,currency:lib.currency,items:eligible});
   if(saved.preference){const p=saved.preference;if(!eligible.some(i=>i.id===p.libraryId&&strictCompatible(i)))continue;usedIds.add(p.libraryId);out.push({requirement:r.id,libraryId:p.libraryId,libraryRevision:p.libraryRevision,reason:'Saved Intelligence preference; review or change anytime.',zeroMaterialApproved:false,zeroLabourApproved:false});continue;}
   if(saved.reason)continue;
  }
  const approved=methods?.active.filter(m=>m.settings.requirement===r.id)??[];
  if(approved.length){const m=approved[0],i=eligible.find(i=>i.id===m.settings.libraryId&&i.revision===m.settings.libraryRevision);if(approved.length===1&&i&&strictCompatible(i)&&m.settings.collectionRevision===collectionRevision&&m.settings.currency===lib.currency){usedIds.add(i.id);out.push({requirement:r.id,libraryId:i.id,libraryRevision:i.revision,reason:'Suggested current company mapping. Check applicability for this job.',zeroMaterialApproved:false,zeroLabourApproved:false,method:m.ref});}continue;}
  // 1. Exact requirement + profile family match
  const exactCandidates=eligible.filter(i=>strictCompatible(i)&&roleCompatible(i));
  const exactName=exactCandidates.filter(i=>key(i.name)===key(r.label));
  const exactPool=exactName.length?exactName:exactCandidates;
  if(exactPool.length===1){
   const i=exactPool[0];usedIds.add(i.id);
   out.push({requirement:r.id,libraryId:i.id,libraryRevision:i.revision,reason:'Matched compatible company component.',zeroMaterialApproved:false,zeroLabourApproved:false});
   continue;
  }
  if(exactPool.length>1){
   const score=(i:typeof eligible[number])=>{
    const l=lib.rows.find(x=>x.id===i.id)!;
    const c=classifyRoofComponent(l,lib.metadata);
    return (c.explicit?4:0)+(isLongRunCovering(l)&&r.id==='covering'?2:0)+(Number(l.default_labour_rate??0)>0?1:0);
   };
   const ranked=[...exactPool].sort((a,b)=>score(b)-score(a)||a.name.localeCompare(b.name));
   // Auto-select only when one product strictly outscores the runner-up; true
   // ties stay open for AI selection, company methods, or the owner picker.
   if(score(ranked[0])>score(ranked[1])){
    const i=ranked[0];usedIds.add(i.id);
    out.push({requirement:r.id,libraryId:i.id,libraryRevision:i.revision,reason:'Best match among compatible library products. Click Change to pick another.',zeroMaterialApproved:false,zeroLabourApproved:false});
   }
   continue;
  }
  // An unmatched profile stays open for an explicit owner choice.
 }
 return out.filter(s=>out.filter(x=>x.libraryId===s.libraryId).length===1);
}
export function costPreview(company:string,user:string,job:CostJob,source:unknown,lib:CostLibrary,raw:unknown,methods?:ReturnType<typeof methodStatus>,requested?:ReadonlySet<string>){
 const roof=canonicalRoof(job.state,source);costSource(job.state,roof,user);
 return calculateCostForRoof(company,user,job,roof,lib,raw,methods,requested);
}
/** Internal calculator reused by canonical review and non-confirmable proposal preparation. */
function calculateCostForRoof(company:string,user:string,job:CostJob,roof:CanonicalRoof,lib:CostLibrary,raw:unknown,methods?:ReturnType<typeof methodStatus>,requested?:ReadonlySet<string>){
 const options=costOptionsForRoof(company,job,roof,lib,undefined,requested),requirements=requirementReview(roof,job.state.roofScopeHistory);
 const evidence=coveringEvidence(job.state),coveringAdvice=coveringReviewAdvice(evidence);
 const input=record(raw,'conditional cost review',['sourceFingerprint','selections']);ensure(input.sourceFingerprint===roof.inputFingerprint,'measurement source changed');
 const order=job.state.estimatingAgent?lib.businessMemory?.preferences.quote?.sectionOrder??[]:[];
 const selections=list(input.selections,'cost selections',(v):CostSelection=>{const r=record(v,'component selection',['requirement','libraryId','libraryRevision','reason','zeroMaterialApproved','zeroLabourApproved','method']);ensure(isUuid(r.libraryId)&&typeof r.zeroMaterialApproved==='boolean'&&typeof r.zeroLabourApproved==='boolean','component and explicit zero choices');return {requirement:choice(r.requirement,'requirement',supported),libraryId:String(r.libraryId),libraryRevision:hash(r.libraryRevision,'component revision'),reason:text(r.reason,'job method and source reason',500).trim(),zeroMaterialApproved:r.zeroMaterialApproved,zeroLabourApproved:r.zeroLabourApproved,...(r.method!==undefined?{method:parseMethodRef(r.method)}:{})};},20).sort((a,b)=>(order.includes(a.requirement)?order.indexOf(a.requirement):order.length)-(order.includes(b.requirement)?order.indexOf(b.requirement):order.length)||a.requirement.localeCompare(b.requirement));
 ensure(selections.length>0,'select at least one component');unique(selections,s=>s.requirement,'one component per requirement');unique(selections,s=>s.libraryId,'no duplicate component across requirements');
 const components=selections.map(s=>{const option=options.requirements.find(r=>r.id===s.requirement),item=option?.items.find(i=>i.id===s.libraryId),l=lib.rows.find(r=>r.id===s.libraryId);ensure(option&&item&&l&&item.revision===s.libraryRevision,'current applicable requirement and native component revision');
  if(s.method){ensure(methods,'company methods unavailable');resolveMethod(s,methods,digest(lib.collection),lib.currency);}
  const q=option.quantity;finite(q.value,'physical quantity',0.000001,1e8);ensure(q.basis==='gross-surface'||q.basis==='physical-length'||q.basis==='opening-count','physical or source-count basis only');
  const noLabourOwner=job.state.estimatingAgent?.componentSelections?.some(c=>c.origin==='owner'&&c.requirement===s.requirement&&c.libraryId===s.libraryId&&c.libraryRevision===s.libraryRevision&&c.confirmedNoLabour);
  ensure(good(l.default_labour_rate)&&(l.default_labour_rate>0||s.zeroLabourApproved&&(!job.state.estimatingAgent||noLabourOwner)),'Confirm material-only pricing for this job or choose a product with a labour rate.');
  ensure(good(l.default_material_rate),'current material rate');
  if(l.pricing_strategy==='per_unit')ensure(l.default_material_rate>0||s.zeroMaterialApproved,'current material rate or explicitly confirmed zero');else ensure(good(l.pack_price)&&(l.pack_price>0||s.zeroMaterialApproved),'current pack price or explicitly confirmed zero');
  if(l.default_waste_type==='percent')finite(l.default_waste_percent,'native percentage waste',0,100);
  // Avoid combining a separate labour line with a component that also charges installation.
  if(s.requirement==='labour')ensure(l.pricing_strategy==='per_unit'&&l.default_material_rate===0&&s.zeroMaterialApproved&&l.default_labour_rate>0&&l.default_waste_type==='none','labour-only measured quantity component; no material or waste');
  ensure(!option.measurementHeld&&option.measurementGroups.length>0,'Current source measurements and grouping required.');
  if(s.requirement==='labour')ensure(option.measurementGroups.every(g=>!g.waste||g.waste.type==='none'||g.waste.value===0),'Standalone labour uses measured installed area. Remove this waste override; review productivity through the labour rate.');
  const entries=measuredEntries(roof,option.measurementGroups);
  if(s.requirement==='covering'){
   const family=evidence.family,product=sheetProductBinding(l,s.libraryRevision,lib.metadata);
   if(job.state.estimatingAgent){
    const identity=classifyRoofComponent(l,lib.metadata);
    ensure(l.is_system===false&&!identity.conflict&&(!identity.requirement||identity.requirement==='covering'),'Choose an active roof covering product with an unambiguous role.');
    if(family&&family!==product.family){
     ensure(ownerConfirmedSubstitution(job.state,family,product),coveringAdvice!);
     s.reason='Owner confirmed a substitution for the '+family+' covering on this job only.';
    }
   }
   const inheritedIssue=inheritedStockSettingsIssue(job.state.agentMaterialSettings,job.state.agentMaterialPreferenceOrigin,lib.businessMemory,
    {componentId:s.libraryId,componentRevision:s.libraryRevision,sheetProfile:{coverMm:good(l.cover_width_mm)&&l.cover_width_mm>0?l.cover_width_mm:null}});
   ensure(!inheritedIssue,inheritedIssue??'Current inherited stock rules required.');
   if(job.state.agentMaterialSettings){
    const issue=sheetPlanningIssue(product,family,roof,job.state);
    ensure(!issue,issue??'The covering is ineligible for sheet planning.');
    ensure(product.coverMm===job.state.agentMaterialSettings.profile.coverMm,'The saved sheet purchase plan has a different effective cover. Rebuild it or use the measured area.');
    ensure(!job.state.agentMaterialPlan?.provisional,'Confirm the drawing scale before using the provisional sheet lengths for pricing.');
   }
  }
  const purchase=s.requirement==='covering'&&job.state.agentMaterialSettings?currentMaterialPurchase(job.state,s.libraryId,s.libraryRevision):null;
  if(s.requirement==='covering'&&job.state.agentMaterialSettings)ensure(purchase,'The chosen sheet purchase plan is stale or incomplete. Rebuild the native sheet plan before costing covering.');
  return {library_id:s.libraryId,entries,basis:'actual',pitch_type:'none',pitch_degrees:0,area_index:null,source:{kind:'intelligence',jobId:job.id,source:roof.source,sourceHash:roof.sourceHash,sourceFingerprint:roof.inputFingerprint},...(purchase?{material_purchase:purchase}:{})};
 });
 if(selections.some(s=>s.requirement==='labour'))ensure(selections.filter(s=>s.requirement!=='labour').every(s=>lib.rows.find(l=>l.id===s.libraryId)?.default_labour_rate===0),'separate labour line would duplicate embedded labour');
 const built=buildCostDraft(company,job.state.title,lib,components);
 const lines=built.children.components.map((c,i)=>{const s=selections[i],q=options.requirements.find(r=>r.id===s.requirement)!.quantity;ensure(c.final_quantity>0&&good(c.material_cost)&&good(c.labour_cost)&&(c.priced_quantity===null||good(c.priced_quantity)),'native cost output');return {requirement:s.requirement,componentId:s.libraryId,componentRevision:s.libraryRevision,name:String(c.name),physical:q,nativeQuantity:c.final_quantity,pricedQuantity:c.priced_quantity,materialRate:c.material_rate,labourRate:c.labour_rate,wasteType:c.waste_type,wastePercent:c.waste_percent,materialCost:c.material_cost,labourCost:c.labour_cost,calculation:stableAudit(c.calc_audit),scopeDecision:requirements.find(r=>r.id===s.requirement)!.decision,nativeInput:components[i],measurementEntries:options.requirements.find(r=>r.id===s.requirement)!.measurementGroups,quantityUnit:c.quantity_unit,requiredUnits:c.required_units??null,...(s.requirement==='covering'?{sheetProfile:{coverMm:good(lib.rows.find(r=>r.id===s.libraryId)?.cover_width_mm)&&Number(lib.rows.find(r=>r.id===s.libraryId)?.cover_width_mm)>0?Number(lib.rows.find(r=>r.id===s.libraryId)?.cover_width_mm):null}}:{}),...(components[i].material_purchase?{materialPurchase:components[i].material_purchase}:{})};});
 const totals=computeQuoteTotals(lines as unknown as QuoteComponent[],{materialMarginPct:0,labourMarginPct:0,taxRate:0});ensure(good(totals.subtotal),'native cost subtotal');
 const receipt=job.state.agentRoofReview;
 const agentSourceReview=receipt?.version===2&&receipt.geometryFingerprint===roof.inputFingerprint?{version:2 as const,source:receipt.source,geometryFingerprint:receipt.geometryFingerprint,actor:receipt.actor}:undefined;
 const data={schemaVersion:1 as const,company,user,jobId:job.id,jobRevision:job.revision,source:roof.source as RoofSource,sourceHash:roof.sourceHash,sourceFingerprint:roof.inputFingerprint,sourceLocator:roof.locator,collectionId:String(lib.collection.id),collectionRevision:digest(lib.collection),currency:built.currency,selections,lines,...(agentSourceReview?{agentSourceReview}:{}),...(job.state.estimatingAgent&&lib.businessMemory?{businessMemoryRevision:lib.businessMemory.revision,quotePreference:lib.businessMemory.preferences.quote}:{}),unresolved:requirements.filter(r=>r.applicability!=='excluded'&&!selections.some(s=>s.requirement===r.id)).map(r=>({id:r.id,label:r.label,applicability:r.applicability,reason:r.id==='covering'&&coveringAdvice&&r.quantity?.value?coveringAdvice:r.reason})),costs:{material:totals.totalMaterials,labour:totals.totalLabour,direct:totals.subtotal},quantityApproved:false as const,commercialAuthorized:false as const,customerQuoteTotal:null,complete:false as const};
 return {...data,fingerprint:digest(data)};
}
/** Prepare a non-confirmable estimate from requested scope and the current canonical source.
 * No invented quantities, zero approvals, user scope decisions or library changes. */
export function prepareCandidateCosts(company:string,user:string,job:CostJob,source:unknown,lib:CostLibrary,methods?:ReturnType<typeof methodStatus>){
 const roof=canonicalRoof(job.state,source);costSource(job.state,roof,user);
 return prepareForRoof(company,user,job,roof,lib,methods);
}
export function prepareProposalCosts(company:string,user:string,job:CostJob,lib:CostLibrary,methods?:ReturnType<typeof methodStatus>){
 const agent=currentAgent(job.state),roof=agent?agentCandidateRoof(job.state):proposalRequirementsRoof(job.state);ensure(roof,'Current native candidate proposal unavailable');
 // Never accept a client-defined proposal or attach an approval fingerprint.
 const p=job.state.pdfEvidence;
 const inputFingerprint=agent?agentGeometryFingerprint(job.state):digest(JSON.parse(JSON.stringify({kind:'roof-proposal-only-v1',sourceHash:p!.document.sourceHash,page:p!.document.page,proposal:p!.document.roofProposal,calibration:p!.document.calibrationProposal,correction:p!.proposalCorrection??null,agentCalibration:p!.agentCalibration??null,agentGroup:job.state.estimatingAgent?.group??null,scope:job.state.scope,policy:job.state.policy})));
 const result=prepareForRoof(company,user,job,{...roof,inputFingerprint},lib,methods);
 if(result.estimate){const {sourceFingerprint:_,...estimate}=result.estimate;return {...result,estimate};}return {...result,estimate:null};
}
function prepareForRoof(company:string,user:string,job:CostJob,roof:CanonicalRoof,lib:CostLibrary,methods?:ReturnType<typeof methodStatus>){
 const requested=requestedRequirements(job.state.scope),options=costOptionsForRoof(company,job,roof,lib,methods,requested);
 const evidence=coveringEvidence(job.state),family=evidence.family,coveringAdvice=coveringReviewAdvice(evidence);
 const mixedSlope=roof.faces.some(f=>f.pitch===0)&&roof.faces.some(f=>f.pitch!==null&&f.pitch>0);
 const selections:CostSelection[]=[],held:{requirement:string;reason:string}[]=(lib.businessMemory?.conflicts??[]).map(c=>({requirement:'business-guidance',reason:`${c.subject}: ${c.reason}`}));
 const agent=job.state.estimatingAgent,chosen=agent?.componentSelections??[];
 const memoryRevision=lib.businessMemory?.revision??null;
 // The snapshot belongs to the choices, not to the latest preparation. Using
 // prepared.businessMemoryRevision here would make a held old choice appear
 // current merely by saving the new preparation and running it again.
 const previousMemoryRevision=agent?.componentSelectionMemoryRevision??null;
 const componentChoiceNotices:{requirement:string;code:'automated-choice-refreshed'|'owner-choice-differs';reason:string}[]=[];
 const reconfirmComponentRequirements:string[]=[],attempted:AgentComponentSelection[]=[];
 const candidates=options.requirements.map(r=>{
  const pref=lib.businessMemory?preferredComponent(lib.businessMemory,r.id,family,{collectionId:String(lib.collection.id),collectionRevision:options.collectionRevision,currency:lib.currency,items:r.items}):null;
  const ownerChoice=chosen.some(c=>c.requirement===r.id&&c.origin==='owner');
  const items=pref?.reason&&!ownerChoice?[]:r.items.filter(i=>{
   const l=lib.rows.find(x=>x.id===i.id)!,c=classifyRoofComponent(l,lib.metadata);
   return l.is_system===false&&r.id!=='labour'&&!c.conflict&&(c.requirement===null||c.requirement===r.id)&&
    (r.id!=='covering'||family===null||family!=='ambiguous'&&c.family===family)&&
    good(l.default_labour_rate)&&good(l.default_material_rate)&&
    (l.pricing_strategy==='per_unit'?l.default_material_rate>0:good(l.pack_price)&&l.pack_price>0);
  }).map(i=>({id:i.id,name:i.name,revision:i.revision,reason:'Current compatible native component; rates and quantity rules are calculated by QuoteCore.'}));
  if(pref?.reason&&!ownerChoice)held.push({requirement:r.id,reason:pref.reason});
  return {requirement:r.id,label:r.label,items};
 });
 const proposed=[...options.suggestions];
 for(const c of chosen){
  const remembered=c.memoryRevision??previousMemoryRevision;
  if(c.origin==='agent'&&(!remembered||remembered!==memoryRevision)){
   // An automated product choice is a decision under a specific approved
   // guidance snapshot. Retain it in history, but calculate this preparation
   // using current preferences and current eligible native options instead.
   componentChoiceNotices.push({requirement:c.requirement,code:'automated-choice-refreshed',reason:'Approved business guidance changed or the earlier automated choice has no current guidance binding. Current preferences and native products were assessed again.'});
   continue;
  }
  if(c.origin!=='owner'&&c.origin!=='agent'&&(remembered!==memoryRevision||memoryRevision!==null&&!remembered)){
   // Old saved state did not distinguish owner intent from an AI choice. Do
   // not silently replace either: keep the choice and request confirmation.
   const index=proposed.findIndex(s=>s.requirement===c.requirement);if(index>=0)proposed.splice(index,1);
   held.push({requirement:c.requirement,reason:'This retained product choice has no confirmed owner or current business-guidance binding. Business guidance changed or its original revision is unknown. Confirm this job product or choose a replacement.'});
   reconfirmComponentRequirements.push(c.requirement);continue;
  }
  const option=candidates.find(r=>r.requirement===c.requirement);
  const rawOption=options.requirements.find(r=>r.id===c.requirement);
  const item=c.origin==='owner'?(option?.items.find(i=>i.id===c.libraryId&&i.revision===c.libraryRevision)??rawOption?.items.find(i=>i.id===c.libraryId&&i.revision===c.libraryRevision)):option?.items.find(i=>i.id===c.libraryId&&i.revision===c.libraryRevision);
  const index=proposed.findIndex(s=>s.requirement===c.requirement);if(index>=0)proposed.splice(index,1);
  if(!option||!item||typeof c.reason!=='string'||!c.reason.trim()||c.reason.length>500){held.push({requirement:c.requirement,reason:c.requirement==='covering'&&coveringAdvice?coveringAdvice:'Chosen component is stale, incompatible or unavailable. Review the current library choice.'});continue;}
  attempted.push(c);
  if(c.origin==='owner'&&lib.businessMemory){
   const pref=preferredComponent(lib.businessMemory,option.requirement,family,{collectionId:String(lib.collection.id),collectionRevision:options.collectionRevision,currency:lib.currency,items:option.items});
   if(pref.reason||pref.preference&&(pref.preference.libraryId!==c.libraryId||pref.preference.libraryRevision!==c.libraryRevision))componentChoiceNotices.push({requirement:c.requirement,code:'owner-choice-differs',reason:pref.reason?`The explicit owner choice for this job is retained. Current business product guidance needs review: ${pref.reason}`:'The explicit owner choice for this job differs from the current approved business product preference. Review the job-specific choice; the saved business preference was not changed.'});
  }
  const chosenRow=lib.rows.find(x=>x.id===item.id);
  proposed.push({requirement:option.requirement,libraryId:item.id,libraryRevision:item.revision,reason:c.reason,zeroMaterialApproved:false,zeroLabourApproved:c.origin==='owner'&&c.confirmedNoLabour===true&&chosenRow?.default_labour_rate===0});
 }
 for(const s of proposed){
  if(proposed.some(other=>other.requirement!==s.requirement&&other.libraryId===s.libraryId)){held.push({requirement:s.requirement,reason:'One component was selected for several requirements. Resolve possible duplicated scope.'});continue;}
  if(mixedSlope&&options.requirements.find(r=>r.id===s.requirement)?.quantity.unit==='m2'){held.push({requirement:s.requirement,reason:'Mixed flat and sloping faces: separate roof systems before pricing aggregate area.'});continue;}
  try{calculateCostForRoof(company,user,job,roof,lib,{sourceFingerprint:options.fingerprint,selections:[s]},methods,requested);selections.push(s);}
  catch(error){held.push({requirement:s.requirement,reason:error instanceof Error?`Current native settings require review (no automatic zero or price approval): ${error.message}`:'Current native settings, rates or quantity need review.'});}
 }
 let preview:ReturnType<typeof costPreview>|null=null;
 if(selections.length){try{preview=calculateCostForRoof(company,user,job,roof,lib,{sourceFingerprint:options.fingerprint,selections},methods,requested);}catch{held.push({requirement:'combined',reason:'Combined native cost calculation needs review.'});}}
 for(const r of options.requirements)if(!selections.some(s=>s.requirement===r.id)&&!held.some(h=>h.requirement===r.id)){
  // When matched components already supply embedded installation labour, do not
  // emit an unnecessary hold for a separate standalone labour component.
  if(r.id==='labour'&&preview&&preview.costs.labour>0)continue;
  const relevant=lib.rows.filter(l=>classifyRoofComponent(l,lib.metadata).requirement===r.id);
  const problem=relevant.map(capabilityReason).find(Boolean);
  held.push({requirement:r.id,reason:r.measurementHeld?(options.measurementReview.staleReason??'Individual source measurements do not reconcile; review this requirement before grouping or costing.'):r.id==='covering'&&coveringAdvice?coveringAdvice:problem??'Choose a current compatible component for this requirement.'});
 }
 for(const r of requirementReview(roof,job.state.roofScopeHistory))if(requested.has(r.id)&&r.applicability!=='excluded'&&!options.requirements.some(x=>x.id===r.id))held.push({requirement:r.id,reason:r.quantity?'Native automatic costing does not support this requirement yet.':r.reason});
 const coveringChoice=proposed.find(s=>s.requirement==='covering');
 const coveringRow=coveringChoice&&options.requirements.find(r=>r.id==='covering')?.items.some(i=>i.id===coveringChoice.libraryId&&i.revision===coveringChoice.libraryRevision)?lib.rows.find(r=>r.id===coveringChoice.libraryId&&digest(r)===coveringChoice.libraryRevision):undefined;
 // The current product is useful for fixing a held/stale sheet plan. Expose
 // only its verified display/profile fields, never a stale cost or receipt.
 const sheetProduct=coveringRow?sheetProductBinding(coveringRow,digest(coveringRow),lib.metadata):undefined;
 const sheetComponent=coveringRow&&!sheetPlanningIssue(sheetProduct,family,roof,job.state)?{componentId:String(coveringRow.id),componentRevision:digest(coveringRow),name:String(coveringRow.name),sheetProfile:{coverMm:good(coveringRow.cover_width_mm)&&coveringRow.cover_width_mm>0?coveringRow.cover_width_mm:null}}:null;
 const estimate=preview?{currency:preview.currency,lines:preview.lines,costs:preview.costs,sourceFingerprint:preview.sourceFingerprint,jobRevision:preview.jobRevision,commercialAuthorized:false as const}:null;
 return {estimate,...(sheetProduct?{sheetProduct}:{}),...(sheetComponent?{sheetComponent}:{}),selections:preview?preview.selections:[],componentOptions:candidates.map(c=>({...c,items:c.items.filter(i=>!attempted.some(s=>s.requirement===c.requirement&&s.libraryId===i.id&&s.libraryRevision===i.revision))})).filter(c=>c.items.length&&!selections.some(s=>s.requirement===c.requirement)),held,...(componentChoiceNotices.length?{componentChoiceNotices}:{}),...(reconfirmComponentRequirements.length?{reconfirmComponentRequirements:[...new Set(reconfirmComponentRequirements)]}:{}),requirements:requirementReview(roof,job.state.roofScopeHistory).filter(r=>requested.has(r.id)),quotePreference:lib.businessMemory?.preferences.quote??null,businessMemoryRevision:lib.businessMemory?.revision??null,commercialAuthorized:false as const};
}
function stableAudit(raw:unknown){const {generatedAt,...calculation}=raw as Row;return calculation;}
const libraryRevision=(lib:CostLibrary)=>digest({currency:lib.currency,collection:digest(lib.collection),rows:lib.rows.map(r=>digest(r)),metadata:lib.metadata??null,businessMemoryRevision:lib.businessMemory?.revision??null});
export type CostPreview=ReturnType<typeof costPreview>;
export type CostPorts={authorize:()=>Promise<void>;read:()=>Promise<CostJob>;readLibrary:()=>Promise<CostLibrary>;cas:(job:CostJob,state:State)=>Promise<CostJob>;methods?:{authorize:()=>Promise<void>;read:()=>Promise<RuleRow[]>;insert:(rule:RuleRow['record'])=>Promise<void>;revoke:(id:string)=>Promise<void>}};
export async function executeCostReview(company:string,user:string,raw:unknown,p:CostPorts,now=Date.now()){
 const cmd=record(raw,'cost command',['action','revision','source','input','fingerprint','approved','requirement','applicability','method']);await p.authorize();const job=await p.read();ensure(job.revision===cmd.revision&&!job.state.attempts.some(a=>a.state==='running'),'current idle job');
 const sameJob=async()=>{const x=await p.read();ensure(x.id===job.id&&x.revision===job.revision&&canonicalJson(x.state)===canonicalJson(job.state),'job changed during review');};
 if(cmd.action==='roof-cost-revoke'){ensure(Object.keys(cmd).length===3&&cmd.approved===true&&job.state.roofCostReview&&!job.state.roofCostReview.revokedAt,'current reviewed candidate and explicit revocation');await p.authorize();const state={...job.state,roofCostReview:{...job.state.roofCostReview,revokedAt:new Date(now).toISOString()}};return {job:await commit(state)};}
 if(p.methods)await p.methods.authorize();const methodRows=p.methods?await p.methods.read():undefined;const methods=methodRows?methodStatus(methodRows,company,user,now):undefined;
 if(cmd.action==='roof-cost-method-revoke'){
  ensure(p.methods&&methods&&Object.keys(cmd).length===5&&cmd.approved===true,'method revocation fields and permission');const ref=parseMethodRef(cmd.method);const existing=methods.active.find(m=>m.ref.id===ref.id&&m.ref.revision===ref.revision);ensure(existing,'current approved method');await sameJob();await p.methods.authorize();ensure(methodStatus(await p.methods.read(),company,user,now).revision===methods.revision,'company methods changed during revocation');await p.methods.authorize();await p.methods.revoke(ref.id);await p.methods.authorize();const reread=await p.methods.read();ensure(reread.some(r=>r.record.id===ref.id&&r.revokedAt),'method revocation not verified');return {methodStatus:methodStatus(reread,company,user,now)};
 }
 const lib=await p.readLibrary();const verify=async()=>{await sameJob();const current=await p.readLibrary();ensure(libraryRevision(current)===libraryRevision(lib),'library changed during review');if(p.methods&&methods){await p.methods.authorize();ensure(methodStatus(await p.methods.read(),company,user,now).revision===methods.revision,'company methods changed during review');}await p.authorize();};
 if(cmd.action==='roof-cost-agent-preview'||cmd.action==='roof-cost-agent-confirm'){
  const agent=currentAgent(job.state);
  ensure(agent&&agent.revision===job.revision&&!agent.running&&agent.stage==='review'&&typeof agent.reviewPreparedAt==='string','current completed agent preparation');
  ensure(cmd.action==='roof-cost-agent-preview'?Object.keys(cmd).length===2:Object.keys(cmd).length===4&&cmd.approved===true,'explicit final review fields');
  const prepared=prepareProposalCosts(company,user,job,lib,methods);
  ensure(prepared.estimate&&prepared.selections.length,'No eligible priced items yet. Resolve the component choices before final review.');
  const agentRoofReview=prepareAgentRoofReview(job.state,user,agent.reviewPreparedAt);
  let state:State={...job.state,agentRoofReview};
  const roof=restoredAgentRoof(state,user)!;
  const pending=requirementReview(roof,state.roofScopeHistory).filter(r=>r.applicability==='unknown'&&prepared.selections.some(s=>s.requirement===r.id)).map(r=>r.id);
  if(pending.length)state={...state,roofScopeHistory:appendRequestedScopeBatch(roof,state.roofScopeHistory??[],{approved:true,fingerprint:roof.inputFingerprint,requirements:pending},requestedRequirements(state.scope),user,job.revision,agent.reviewPreparedAt)};
  // This state is an in-memory proposal until the owner confirms its exact
  // fingerprint. The model cannot call this confirmation operation.
  const preview=costPreview(company,user,{...job,state},roof.source,lib,{sourceFingerprint:roof.inputFingerprint,selections:prepared.selections},methods);
  await verify();
  if(cmd.action==='roof-cost-agent-preview')return {agentReviewPreview:preview};
  ensure(cmd.fingerprint===preview.fingerprint,'Final review changed. Review the current quantities and prices again.');
  const history=state.roofCostReviewHistory??[];ensure(history.length<30,'review history limit');
  const at=new Date(now).toISOString();
  state={...state,agentRoofReview:{...agentRoofReview,at},roofCostReviewHistory:state.roofCostReview?[...history,state.roofCostReview]:history,roofCostReview:{fingerprint:preview.fingerprint,source:preview.source,sourceFingerprint:preview.sourceFingerprint,sourceHash:preview.sourceHash,jobRevision:job.revision,collectionRevision:preview.collectionRevision,selections:preview.selections,actor:user,at},reviewedAt:at,estimatingAgent:{...agent,revision:job.revision+1,message:'Your reviewed measurements, scope and component choices are saved. Continue to the native draft review.'}};
  return {job:await commit(state)};
 }
 if(cmd.action==='roof-cost-read-reviewed'){
  ensure(Object.keys(cmd).length===3,'reviewed candidate read fields');const receipt=job.state.roofCostReview;
  ensure(receipt&&!receipt.revokedAt&&receipt.actor===user&&receipt.jobRevision+1===job.revision&&receipt.source===cmd.source,'current saved candidate required');
  // Reproduce exactly the previously reviewed calculation, including its original
  // revision. The only allowed later revision is the review receipt itself.
  const preview=costPreview(company,user,{...job,revision:receipt.jobRevision},cmd.source,lib,{sourceFingerprint:receipt.sourceFingerprint,selections:receipt.selections},methods);
  ensure(preview.fingerprint===receipt.fingerprint&&preview.sourceHash===receipt.sourceHash&&preview.collectionRevision===receipt.collectionRevision,'candidate review changed; calculate and review again');await verify();return {preview};
 }
 if(cmd.action==='roof-cost-prepare-proposal'){ensure(Object.keys(cmd).length===2,'proposal preparation fields');const proposalPrepared=prepareProposalCosts(company,user,job,lib,methods);await verify();return {proposalPrepared};}
 if(cmd.action==='roof-cost-options'||cmd.action==='roof-cost-prepare'){ensure(Object.keys(cmd).length===3,'cost options fields');const options=costOptions(company,job,cmd.source,lib,methods);const prepared=cmd.action==='roof-cost-prepare'?prepareCandidateCosts(company,user,job,cmd.source,lib,methods):undefined;await verify();return {options,...(prepared?{prepared}:{})};}
 ensure(['roof-cost-preview','roof-cost-confirm','roof-cost-method-preview','roof-cost-method-approve'].includes(String(cmd.action)),'cost action');const preview=costPreview(company,user,job,cmd.source,lib,cmd.input,methods);await verify();
 if(cmd.action==='roof-cost-method-preview'||cmd.action==='roof-cost-method-approve'){
  ensure(p.methods&&methodRows&&methods,'company methods unavailable');await p.methods.authorize();const requirement=choice(cmd.requirement,'method requirement',supported),selection=preview.selections.find(s=>s.requirement===requirement);ensure(selection&&!selection.method,'explicit current job component selection, not a reused method');
  const settings:MethodSettings={schemaVersion:1,requirement,libraryId:selection.libraryId,libraryRevision:selection.libraryRevision,collectionRevision:preview.collectionRevision,currency:preview.currency,applicability:text(cmd.applicability,'company method applicability and evidence',500).trim(),source:{jobId:job.id,jobRevision:job.revision,sourceHash:preview.sourceHash,sourceFingerprint:preview.sourceFingerprint,costFingerprint:preview.fingerprint}};
  const proposal=proposeMethod(methodRows,company,user,settings,now);
  if(cmd.action==='roof-cost-method-preview'){ensure(Object.keys(cmd).length===6,'method preview fields');return {methodProposal:proposal};}
  ensure(Object.keys(cmd).length===8,'method approval fields');const rule=approveMethod(methodRows,company,user,settings,cmd.fingerprint,cmd.approved,now);await verify();await p.methods.authorize();await p.methods.insert(rule);await p.methods.authorize();const reread=await p.methods.read(),status=methodStatus(reread,company,user,now);ensure(!status.conflicts.includes(requirement)&&status.active.some(m=>m.ref.id===rule.id&&m.ref.revision===digest(rule)),'method activation not verified');await p.authorize();return {methodStatus:status};
 }
 if(cmd.action==='roof-cost-preview'){ensure(Object.keys(cmd).length===4,'preview fields');return {preview};}
 ensure(Object.keys(cmd).length===6&&cmd.approved===true&&cmd.fingerprint===preview.fingerprint,'exact candidate review confirmation');const history=job.state.roofCostReviewHistory??[];ensure(Array.isArray(history)&&history.length<30,'candidate review history limit; contact installer');const state={...job.state,roofCostReviewHistory:job.state.roofCostReview?[...history,job.state.roofCostReview]:history,roofCostReview:{fingerprint:preview.fingerprint,source:preview.source,sourceFingerprint:preview.sourceFingerprint,sourceHash:preview.sourceHash,jobRevision:job.revision,collectionRevision:preview.collectionRevision,selections:preview.selections,actor:user,at:new Date(now).toISOString()}};return {job:await commit(state)};
 async function commit(state:State){
  // The owner job writer retains the active source projection with every CAS.
  // Capture that exact representation before saving and verifying it, including
  // the review receipt and agent revision in the source's own workspace.
  const expected=captureActiveSource(state);
  await p.authorize();const saved=await p.cas(job,expected);
  ensure(saved.id===job.id&&saved.revision===job.revision+1&&canonicalJson(saved.state)===canonicalJson(expected),'candidate review write not verified');
  await p.authorize();const reread=await p.read();
  ensure(reread.id===saved.id&&reread.revision===saved.revision&&canonicalJson(reread.state)===canonicalJson(expected),'candidate review readback not verified');
  await p.authorize();return reread;
 }
}

/** Same native planner as review. No independent formulas or stored rates. */
function buildCostDraft(company:string,title:string,lib:CostLibrary,components:Record<string,unknown>[]){
 const context={company_id:company,currency:lib.currency,bootstrap_collection_id:lib.collection.id,collections:[lib.collection]};
 return buildDraft(parseDraft({customer_name:'Internal candidate review',job_name:title,measurement_system:'metric',trade:'roofing',collection_id:lib.collection.id,pitch_degrees:0,areas:[],components},context,false),context,lib.rows,undefined,undefined,{sourceMeasurements:true});
}
export function nativeHandoffPlan(p:CostPreview,lib:CostLibrary){
 libraryCheck(p.company,lib);ensure(lib.collection.id===p.collectionId&&digest(lib.collection)===p.collectionRevision&&lib.currency===p.currency,'current approved collection');
 ensure(p.source!=='scan'||p.agentSourceReview?.version===2&&p.agentSourceReview.source==='scan'&&p.agentSourceReview.geometryFingerprint===p.sourceFingerprint&&p.agentSourceReview.actor===p.user,'explicitly reviewed image source required for native handoff');
 const inputs=p.lines.map(l=>{const row=lib.rows.find(x=>x.id===l.componentId);ensure(row&&scalar(row)&&digest(row)===l.componentRevision,'current reviewed native component');ensure(l.nativeInput&&l.nativeInput.library_id===l.componentId,'Reviewed source entries unavailable; prepare this estimate again.');return l.nativeInput;});
 const built=buildCostDraft(p.company,'Reviewed estimate',lib,inputs);
 return built.children.components.map((native,i)=>{const l=p.lines[i];const library=lib.rows.find(x=>x.id===l.componentId)!;ensure(native.final_quantity===l.nativeQuantity&&native.priced_quantity===l.pricedQuantity&&native.material_cost===l.materialCost&&native.labour_cost===l.labourCost&&native.material_rate===l.materialRate&&native.labour_rate===l.labourRate&&canonicalJson(stableAudit(native.calc_audit))===canonicalJson(l.calculation),'native calculation differs from reviewed cost');return {native,library};});
}
