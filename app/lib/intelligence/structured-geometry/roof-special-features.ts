/** Deterministic extraction of drainage (downpipes & rain catchment areas)
 * and special architectural roof features (dormers, dutch gables, skylights,
 * chimneys, vents/penetrations) from the retained PDF dossier and geometry. */
import type {State} from '../owner-pilot/core';
import type {RoofReviewView} from './roof-review-view';
import type {PerimeterSummary} from './roof-perimeter-features';

export type SpecialFeatureCategory=
 |'dormer'
 |'dutch-gable'
 |'skylight'
 |'chimney'
 |'vent-penetration'
 |'opening';

export type DetectedRoofFeature={
 id:string;
 category:SpecialFeatureCategory;
 label:string;
 pages:number[];
 excerpts:string[];
 countHint:number|null;
};

export type DrainageCatchmentSummary={
 downpipeDiameterMm:number|null;
 maxCatchmentPerDownpipeM2:number|null;
 roofPlanAreaM2:number|null;
 roofSurfaceAreaM2:number|null;
 spoutingLengthM:number|null;
 minRequiredDownpipes:number|null;
 spoutingRuns:{edgeId:string;label:string;lengthM:number;faceIds:string[];faceAreaM2:number}[];
 specNotes:{page:number;excerpt:string}[];
};

export type RoofSpecialFeaturesSummary={
 drainage:DrainageCatchmentSummary;
 features:DetectedRoofFeature[];
};

const FEATURE_RULES:{category:SpecialFeatureCategory;label:string;pattern:RegExp}[]=[
 {category:'dormer',label:'Dormer',pattern:/\bdormer(?:s)?\b/i},
 {category:'dutch-gable',label:'Dutch gable / gablet',pattern:/\b(?:dutch\s*gable|gablet)s?\b/i},
 {category:'skylight',label:'Skylight / roof window',pattern:/\b(?:skylight|roof\s*window|velux|solatube|roof\s*light)s?\b/i},
 {category:'chimney',label:'Chimney / flue',pattern:/\b(?:chimney|flue|wood\s*burner|fireplace)s?\b/i},
 {category:'vent-penetration',label:'Vents & fascia/roof outlets',pattern:/\b(?:ceiling\s*vent|extractor\s*fan|fascia\s*outlet|roof\s*vent|inline\s*fan|soil\s*vent|plumbing\s*vent|vent\s*pipe)s?\b/i},
];

export function extractRoofSpecialFeatures(state:State,view:RoofReviewView,perimeter?:PerimeterSummary):RoofSpecialFeaturesSummary{
 const pages=state.dossier?.sourceHash===view.sourceHash?state.dossier.pages.filter(p=>!p.drawingIndex):[];
 let downpipeDiameterMm:number|null=null;
 let maxCatchmentPerDownpipeM2:number|null=null;
 const specNotes:{page:number;excerpt:string}[]=[];
 const seenSpec=new Set<string>();

 for(const page of pages){
  for(const hit of page.hits){
   const text=hit.excerpt.trim();
   if(!text)continue;
   if(/\b(?:downpipe|dp\b|rainhead|catchment|spouting|gutter)\b/i.test(text)){
    const key=`${page.page}:${text.toLowerCase()}`;
    if(!seenSpec.has(key)&&specNotes.length<12){
     seenSpec.add(key);
     specNotes.push({page:page.page,excerpt:text});
    }
    const diaMatch=text.match(/(\d{2,3})\s*mm\s*(?:ø|Ø|dia\.?|diameter)?\s*(?:colorsteel\s*)?(?:downpipe|dp\b)/i)
     ??text.match(/(?:downpipe|dp\b)[^0-9]{0,20}(\d{2,3})\s*mm/i);
    if(diaMatch){
     const val=Number(diaMatch[1]);
     if(Number.isFinite(val)&&val>=40&&val<=250&&downpipeDiameterMm===null)downpipeDiameterMm=val;
    }
    const catchMatch=text.match(/(\d{2,4}(?:\.\d+)?)\s*m[²2]\s*(?:max\.?\s*)?(?:roof\s*)?catchment/i)
     ??text.match(/catchment(?:\s*area)?[^0-9]{0,20}(\d{2,4}(?:\.\d+)?)\s*m[²2]/i);
    if(catchMatch){
     const val=Number(catchMatch[1]);
     if(Number.isFinite(val)&&val>=10&&val<=1000&&maxCatchmentPerDownpipeM2===null)maxCatchmentPerDownpipeM2=val;
    }
   }
  }
 }

 const facePlanAreas=view.faces.map(f=>f.projected).filter((v):v is number=>v!==null&&Number.isFinite(v));
 const faceSurfaceAreas=view.faces.map(f=>f.gross).filter((v):v is number=>v!==null&&Number.isFinite(v));
 const roofPlanAreaM2=facePlanAreas.length===view.faces.length&&facePlanAreas.length>0?facePlanAreas.reduce((s,v)=>s+v,0):null;
 const roofSurfaceAreaM2=faceSurfaceAreas.length===view.faces.length&&faceSurfaceAreas.length>0?faceSurfaceAreas.reduce((s,v)=>s+v,0):null;
 const spoutingLengthM=perimeter?.spoutingLengthM??null;
 const catchmentBasis=roofPlanAreaM2??roofSurfaceAreaM2;
 const minRequiredDownpipes=catchmentBasis!==null&&maxCatchmentPerDownpipeM2?Math.max(1,Math.ceil(catchmentBasis/maxCatchmentPerDownpipeM2)):null;

 // Pair each spouting/eave run with the faces draining into it
 const spoutingSet=new Set(perimeter?.spoutingEdgeIds??[]);
 const spoutingRuns=view.edges
  .filter(e=>spoutingSet.has(e.id)&&(e.physical??e.projected??0)>0)
  .map(e=>{
   const faceAreaM2=e.faces.reduce((sum,fid)=>{
    const f=view.faces.find(x=>x.id===fid);
    return sum+(f?.projected??f?.gross??0);
   },0);
   return {edgeId:e.id,label:e.label,lengthM:e.physical??e.projected??0,faceIds:e.faces,faceAreaM2};
  })
  .sort((a,b)=>b.lengthM-a.lengthM);

 // Scan special architectural features
 const features:DetectedRoofFeature[]=[];
 for(const rule of FEATURE_RULES){
  const matchedPages=new Set<number>();
  const excerpts:string[]=[];
  const seen=new Set<string>();
  for(const page of pages){
   for(const hit of page.hits){
    const text=hit.excerpt.trim();
    if(!text||!rule.pattern.test(text))continue;
    matchedPages.add(page.page);
    const norm=text.toLowerCase();
    if(!seen.has(norm)&&excerpts.length<6){seen.add(norm);excerpts.push(text);}
   }
  }
  if(excerpts.length){
   features.push({
    id:`feature:${rule.category}`,
    category:rule.category,
    label:rule.label,
    pages:[...matchedPages].sort((a,b)=>a-b),
    excerpts,
    countHint:rule.category==='vent-penetration'?excerpts.length:null,
   });
  }
 }

 const holeCount=view.faces.reduce((sum,f)=>sum+f.holes.length,0);
 if(holeCount>0){
  features.push({
   id:'feature:opening',
   category:'opening',
   label:'Modelled roof openings / penetrations',
   pages:view.page?[view.page]:[],
   excerpts:[`${holeCount} modelled roof opening${holeCount===1?'':'s'} detected in roof geometry.`],
   countHint:holeCount,
  });
 }

 return {
  drainage:{
   downpipeDiameterMm,
   maxCatchmentPerDownpipeM2,
   roofPlanAreaM2,
   roofSurfaceAreaM2,
   spoutingLengthM,
   minRequiredDownpipes,
   spoutingRuns,
   specNotes,
  },
  features,
 };
}
