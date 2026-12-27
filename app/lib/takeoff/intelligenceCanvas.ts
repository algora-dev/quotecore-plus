import {resolveSemanticKey,type SemanticKey} from './aiComponentRegistry';
import {outletBalance,outletCount,type OutletPage,type OutletPositions} from './outletBalance';

export const INTELLIGENCE_CANVAS = 'intelligence-canvas-v1';
export const REVIEW_EDGE_GROUP = '__review__uncertain';

export type IntelligenceMark = {
  origin: typeof INTELLIGENCE_CANVAS;
  source_geometry_id: string;
  intelligence_label: string;
  intelligence_kind?: string;
  intelligence_added?: boolean;
  intelligence_face?: string;
  intelligence_faces?: string[];
  intelligence_seed_pitches?: (number|null)[];
  intelligence_projection?: number;
  intelligence_physical?: number;
  intelligence_seed_points?: {x:number;y:number}[];
  intelligence_pitch?: number;
  intelligence_pitch_pending?: boolean;
};

const edgeDefaults: Record<string, SemanticKey> = {
  ridge:'ridges', valley:'valleys', hip:'hips', 'broken-hip':'broken_hips',
  barge:'barges', rake:'barges', gutter:'spouting', spouting:'spouting',
};

export function edgeKindToSemanticKey(kind: string) {
  return Object.hasOwn(edgeDefaults,kind) ? edgeDefaults[kind] : undefined;
}

export const semanticKeyToEdgeKind:Record<SemanticKey,string> = {
  ridges:'ridge', hips:'hip', valleys:'valley', broken_hips:'broken-hip', barges:'barge', spouting:'gutter', uncertain:'uncertain',
};

export const intelligenceCountLabels = {
  'external-corner':'External corners',
  'internal-corner':'Internal corners',
  'gable-apex':'Gable apexes',
  'downpipe-outlet':'Downpipe outlets',
} as const;
export type IntelligenceCountKind = keyof typeof intelligenceCountLabels;

export function intelligenceMarkKind(mark:IntelligenceMark,type:string) {
  if(mark.intelligence_kind) return mark.intelligence_kind;
  if(type==='point'){
    const label=mark.intelligence_label.toLowerCase();
    return Object.keys(intelligenceCountLabels).find(kind=>label.startsWith(kind.replaceAll('-',' ')));
  }
  if(type==='line') return mark.intelligence_label.split(' · ')[1]?.replaceAll(' ','-');
  return type==='area'?'roof-face':undefined;
}

/** Established physical slope is retained on the original direction. When
 * an edit rotates the run or changes a shared pitch, show a plan reference
 * until the physical basis can be re-established. */
export function intelligenceLineQuantity(mark:IntelligenceMark,plan:number,points:{x:number;y:number}[]|undefined,facePitches:readonly number[]){
  const kind=intelligenceMarkKind(mark,'line');
  if(kind==='ridge'||kind==='gutter'||kind==='spouting')return {value:plan,planOnly:false};
  const a=mark.intelligence_seed_points;
  const b=points;
  const sameDirection=a?.length===2&&b?.length===2&&
    Math.abs((a[1].x-a[0].x)*(b[1].y-b[0].y)-(a[1].y-a[0].y)*(b[1].x-b[0].x))<=
      1e-5*Math.hypot(a[1].x-a[0].x,a[1].y-a[0].y)*Math.hypot(b[1].x-b[0].x,b[1].y-b[0].y);
  const originalPitch=mark.intelligence_pitch;
  const pitch=facePitches[0];
  if(kind==='barge'&&pitch!=null&&facePitches.length===1&&!mark.intelligence_pitch_pending&&sameDirection&&originalPitch!=null&&
    mark.intelligence_physical!=null&&mark.intelligence_projection){
    const rise=Math.sqrt(Math.max(0,(mark.intelligence_physical/mark.intelligence_projection)**2-1));
    const oldGradient=Math.tan(originalPitch*Math.PI/180);
    if(oldGradient>0)return {value:Math.hypot(plan,plan*rise/oldGradient*Math.tan(pitch*Math.PI/180)),planOnly:false};
  }
  if(sameDirection&&!mark.intelligence_pitch_pending&&mark.intelligence_physical!=null&&mark.intelligence_projection&&
    facePitches.length>0&&facePitches.length===mark.intelligence_faces?.length){
    const seed=mark.intelligence_seed_pitches;
    if(facePitches.every((p,i)=>p===(seed?.[i]??originalPitch)))
      return {value:plan*mark.intelligence_physical/mark.intelligence_projection,planOnly:false};
    const changes=facePitches.map((pitch,i)=>{
      const original=seed?.[i]??originalPitch;
      return original&&original>0?Math.tan(pitch*Math.PI/180)/Math.tan(original*Math.PI/180):NaN;
    });
    if(changes.every(change=>Number.isFinite(change)&&Math.abs(change-changes[0])<1e-6)){
      const rise=Math.sqrt(Math.max(0,(mark.intelligence_physical/mark.intelligence_projection)**2-1));
      return {value:Math.hypot(plan,plan*rise*changes[0]),planOnly:false};
    }
  }
  return {value:plan,planOnly:true};
}

export function intelligenceMark(input: unknown): IntelligenceMark | undefined {
  if (!input || typeof input !== 'object') return;
  const mark = input as Partial<IntelligenceMark>;
  if (mark.origin !== INTELLIGENCE_CANVAS || typeof mark.source_geometry_id !== 'string' ||
      typeof mark.intelligence_label !== 'string') return;
  return {...mark,
    intelligence_kind:typeof mark.intelligence_kind==='string'?mark.intelligence_kind:undefined,
    intelligence_face:typeof mark.intelligence_face==='string'?mark.intelligence_face:undefined,
    intelligence_faces:Array.isArray(mark.intelligence_faces)?mark.intelligence_faces.filter(id=>typeof id==='string'):undefined,
    intelligence_seed_points:Array.isArray(mark.intelligence_seed_points)
      ?mark.intelligence_seed_points.filter(point=>point&&Number.isFinite(point.x)&&Number.isFinite(point.y)):undefined,
    intelligence_seed_pitches:Array.isArray(mark.intelligence_seed_pitches)
      ?mark.intelligence_seed_pitches.map(pitch=>Number.isFinite(pitch)?pitch:null):undefined,
  } as IntelligenceMark;
}

export function hydratedComponentId(row: {componentId:string|null;type:string;entryInputs?:unknown}) {
  return row.componentId ?? (['line','point'].includes(row.type) && intelligenceMark(row.entryInputs) ? REVIEW_EDGE_GROUP : null);
}

export type IntelligenceTakeoffRow={
  page_id:string;component_library_id?:string|null;measurement_type:string;measurement_unit:string;measurement_value:number;
  canvas_points:{x:number;y:number}[];is_visible:boolean;entry_inputs:unknown;
};

const takeoffLineLabels:Record<string,string>={ridge:'Ridges',valley:'Valley',hip:'Hip','broken-hip':'Broken hip',barge:'Barge',rake:'Barge',gutter:'Spouting',spouting:'Spouting'};
const takeoffRequirements:Record<string,string[]>={ridge:['ridge'],valley:['valley'],hip:['hip'],'broken-hip':['hip'],
  barge:['barge'],rake:['barge'],gutter:['gutter'],spouting:['gutter'],
  'external-corner':['perimeter:external-corners'],'internal-corner':['perimeter:internal-corners'],
  // A point represents one location. The source-bound run count stays editable
  // even when this or a legacy receipt represents the outlet marker kind.
  'gable-apex':['perimeter:gable-apexes'],'downpipe-outlet':['outlets'],'roof-face':['plan:roof-area']};

export function nativeTakeoffEntryKey(pageId:string,componentId:string,sourceId:string){
  return JSON.stringify([pageId,componentId,sourceId]);
}

type OutletPoint={
  entryInputs?:unknown;points?:{x:number;y:number}[];visible:boolean;value:number;assigned?:boolean;priced?:boolean;
};

export function outletPositions(points:readonly OutletPoint[]):OutletPositions{
  const result={placed:0,candidates:0,assigned:0,priced:0};
  for(const point of points){
    const mark=intelligenceMark(point.entryInputs);
    if(!mark||intelligenceMarkKind(mark,'point')!=='downpipe-outlet')continue;
    // Hiding geometry doesn't detach its product. Track assignments separately
    // from visible positions, including only exact native entries as priced.
    if(point.assigned)result.assigned++;
    if(point.priced)result.priced++;
    const xy=point.points?.[0];
    if(!point.visible||!Number.isFinite(point.value)||point.value<=0||
      !xy||!Number.isFinite(xy.x)||!Number.isFinite(xy.y))continue;
    const seed=mark.intelligence_seed_points?.[0];
    if(mark.intelligence_added===true||seed&&Math.hypot(seed.x-xy.x,seed.y-xy.y)>1e-6)result.placed++;
    else result.candidates++;
  }
  return result;
}

type TakeoffReceipt={pageId?:string;sourceHash?:string;page?:number;outlets?:unknown;representedKinds?:unknown;sourceEdited?:unknown};

export function summarizeIntelligenceTakeoff(
  rows:readonly IntelligenceTakeoffRow[],
  receipts:readonly TakeoffReceipt[],
  bindings?:{systemNames:ReadonlyMap<string,string>;nativeEntries:ReadonlySet<string>},
){

  const represented=new Set(receipts.flatMap(receipt=>Array.isArray(receipt?.representedKinds)?receipt.representedKinds.filter((kind):kind is string=>typeof kind==='string'):[]));
  const faces=new Map(rows.flatMap(row=>{
    const mark=intelligenceMark(row.entry_inputs);
    return mark?.intelligence_face&&mark.intelligence_pitch!=null&&!mark.intelligence_pitch_pending
      ? [[row.page_id+mark.intelligence_face,mark.intelligence_pitch] as const]:[];
  }));
  const totals=new Map<string,{label:string;value:number;unit:'m'|'m²'|'each';planOnly:boolean}>();
  const outletPoints=new Map<string,OutletPoint[]>();
  for(const receipt of receipts){
    if(outletCount(receipt?.outlets)||Array.isArray(receipt?.representedKinds)&&receipt.representedKinds.some(kind=>kind==='downpipe-outlet'||kind==='downpipe:outlets'))
      outletPoints.set(receipt.pageId??rows[0]?.page_id??'',[]);
  }
  for(const row of rows){
    const mark=intelligenceMark(row.entry_inputs);
    const type=row.measurement_type;
    const component=row.component_library_id;
    const name=component&&bindings?.systemNames.get(component);
    const semantic=type==='line'&&name?resolveSemanticKey(name):null;
    const kind=semantic?semanticKeyToEdgeKind[semantic]:mark&&intelligenceMarkKind(mark,type);
    if(!kind)continue;
    represented.add(kind);
    const priced=!!(mark&&component&&(type==='line'||type==='point')&&
      bindings?.nativeEntries.has(nativeTakeoffEntryKey(row.page_id,component,mark.source_geometry_id)));
    if(type==='point'&&kind==='downpipe-outlet'){
      const points=outletPoints.get(row.page_id)??[];
      points.push({entryInputs:mark,points:row.canvas_points,visible:row.is_visible,value:Number(row.measurement_value),
        assigned:!!component&&!name,priced});
      outletPoints.set(row.page_id,points);
      continue; // The count and its positions are shown once, with the source measurement.
    }
    if(priced)continue;
    const value=Number(row.measurement_value);
    if(!row.is_visible||!Number.isFinite(value)||value<=0)continue;
    const metric=row.measurement_unit==='feet'?.3048:1;
    const label=type==='line'?takeoffLineLabels[kind]??'Uncertain lines':
      type==='area'?'Roof faces':Object.hasOwn(intelligenceCountLabels,kind)?intelligenceCountLabels[kind as IntelligenceCountKind]:undefined;
    if(!label)continue;
    const pitches=(mark?.intelligence_faces??[]).flatMap(id=>faces.has(row.page_id+id)?[faces.get(row.page_id+id)!]:[]);
    const physical=type==='line'?mark
      ? intelligenceLineQuantity(mark,value*metric,row.canvas_points,pitches)
      : {value:value*metric,planOnly:!['ridge','gutter'].includes(kind)}
      :null;
    const pitch=mark?.intelligence_pitch_pending?undefined:mark?.intelligence_pitch;
    const item=totals.get(label)??{label,value:0,unit:type==='point'?'each' as const:type==='line'?'m' as const:'m²' as const,planOnly:false};
    item.value+=physical?.value??(type==='area'?value*metric**2/(pitch==null?1:Math.cos(pitch*Math.PI/180)):value);
    item.planOnly ||= physical?.planOnly??(type==='area'&&pitch==null);
    totals.set(label,item);
  }
  const outletPages:OutletPage[]=[...outletPoints].map(([id,points])=>{
    const receipt=receipts.find(item=>item?.pageId===id)??(receipts.length===1?receipts[0]:undefined);
    return {sourceHash:receipt?.sourceHash,page:receipt?.page,balance:outletBalance(outletCount(receipt?.outlets),outletPositions(points))};
  });
  return {quantities:[...totals.values()],outletPages,requirements:new Set([...represented].flatMap(kind=>Object.hasOwn(takeoffRequirements,kind)?takeoffRequirements[kind]:[])),
    sourceEdited:receipts.some(receipt=>receipt?.sourceEdited===true)};
}
