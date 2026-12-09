/** Browser-safe display helpers. None of these functions changes native roof
 * coordinates, topology, measurement, ordering allowances or authorisation. */
export const ROOF_FACE_PALETTE = [
 '#f6bf78','#8fc7e8','#a6d5a0','#cab1e8','#f0a5b6','#7dcac4',
 '#d9ca84','#b1c2ef','#d4aba0','#b8d68b','#e7acd7','#98cbd2',
] as const;

/** Source IDs survive sorting, isolation and scale changes. Numeric IDs have a
 * predictable palette; other native IDs use a stable hash, never array order. */
export function roofFaceColor(sourceFaceId:string):string{
 const match=sourceFaceId.match(/(?:^|[-_:])(\d+)$/),suffix=match&&Number.isSafeInteger(Number(match[1]))?match:null;
 let index=suffix?Math.max(0,Number(suffix[1])-1):0;
 if(!suffix){let hash=2166136261;for(let i=0;i<sourceFaceId.length;i++){hash^=sourceFaceId.charCodeAt(i);hash=Math.imul(hash,16777619);}index=hash>>>0;}
 return ROOF_FACE_PALETTE[index%ROOF_FACE_PALETTE.length];
}

export function roofMeasurementLabel(physical:number|null,projected:number|null):string{
 const value=physical??projected;
 if(value===null||!Number.isFinite(value))return 'Scale required';
 // Display rounding only. Native measurements, ordering and selected details
 // retain their original precision.
 return `${value.toLocaleString(undefined,{maximumFractionDigits:2})} m${physical===null?' plan':''}`;
}

export function roofEdgeCategory(kind:string):string{
 if(kind==='ridge')return 'Ridges';
 if(kind==='hip'||kind==='broken_hip')return 'Hips';
 if(kind==='valley')return 'Valleys';
 if(kind==='eave-candidate'||kind==='gutter')return 'Eaves / spouting';
 if(kind==='rake-candidate'||kind==='barge')return 'Barges / rakes';
 return 'Other edges';
}

export type RoofViewport={x:number;y:number;width:number;height:number};
export type RoofDisplayPoint={x:number;y:number};
export function fitRoofViewport(box:RoofViewport,width:number,height:number):RoofViewport{
 const ratio=Math.max(1,width)/Math.max(1,height),w=Math.max(box.width,box.height*ratio,1e-6),h=w/ratio;
 return {x:box.x+(box.width-w)/2,y:box.y+(box.height-h)/2,width:w,height:h};
}
export function zoomRoofViewport(box:RoofViewport,factor:number,anchor:RoofDisplayPoint={x:.5,y:.5}):RoofViewport{
 if(!Number.isFinite(factor)||factor<=0)return box;
 const width=box.width/factor,height=box.height/factor;
 return {x:box.x+(box.width-width)*anchor.x,y:box.y+(box.height-height)*anchor.y,width,height};
}
export function roofPointToScreen(p:RoofDisplayPoint,box:RoofViewport,width:number,height:number):RoofDisplayPoint{
 return {x:(p.x-box.x)/box.width*width,y:(p.y-box.y)/box.height*height};
}

export type RoofLabelCandidate={id:string;text:string;anchor:RoofDisplayPoint;priority?:number;selected?:boolean;width?:number;height?:number};
export type RoofLabelPlacement=RoofLabelCandidate&{x:number;y:number;width:number;height:number;leader:boolean};
/** Collision placement is evaluated in CSS pixels, so labels remain readable at
 * every zoom. Selected evidence is considered first. Crowded labels are omitted
 * from this view only; geometry and the complete measurement table are retained. */
export function layoutRoofLabels(candidates:RoofLabelCandidate[],width:number,height:number):{placed:RoofLabelPlacement[];hidden:string[]}{
 const placed:RoofLabelPlacement[]=[],hidden:string[]=[],margin=5,gap=4;
 const sorted=[...candidates].sort((a,b)=>Number(!!b.selected)-Number(!!a.selected)||(b.priority??0)-(a.priority??0)||a.id.localeCompare(b.id));
 for(const c of sorted){
  const w=c.width??Math.max(24,c.text.length*6.1+8),h=c.height??19;
  if(!Number.isFinite(c.anchor.x)||!Number.isFinite(c.anchor.y)||c.anchor.x<0||c.anchor.y<0||c.anchor.x>width||c.anchor.y>height||w>width-margin*2){hidden.push(c.id);continue;}
  const offsets=[[0,0],[0,-h-4],[0,h+4],[-w/2-12,0],[w/2+12,0],[-w/2-10,-h-6],[w/2+10,-h-6],[-w/2-10,h+6],[w/2+10,h+6],[0,-2*h-9],[0,2*h+9]];
  let found:RoofLabelPlacement|undefined;
  for(const [dx,dy] of offsets){
   const x=Math.max(margin+w/2,Math.min(width-margin-w/2,c.anchor.x+dx)),y=Math.max(margin+h/2,Math.min(height-margin-h/2,c.anchor.y+dy));
   if(placed.some(p=>Math.abs(p.x-x)<(p.width+w)/2+gap&&Math.abs(p.y-y)<(p.height+h)/2+gap))continue;
   found={...c,x,y,width:w,height:h,leader:Math.hypot(x-c.anchor.x,y-c.anchor.y)>13};break;
  }
  if(found)placed.push(found);else hidden.push(c.id);
 }
 return {placed,hidden};
}

export type RoofViewPreset='perspective'|'top'|'front'|'rear'|'left'|'right';
export const ROOF_VIEW_PRESETS:readonly RoofViewPreset[]=['perspective','top','front','rear','left','right'];
export type RoofCameraCommand={kind:'preset';preset:RoofViewPreset}|{kind:'reset'|'frame-selection'|'rotate-left'|'rotate-right'|'rotate-up'|'rotate-down'|'pan-left'|'pan-right'|'pan-up'|'pan-down'|'zoom-in'|'zoom-out'};
/** Orientations follow drawing X/Y axes, not a surveyed compass. A small top
 * offset avoids a singularity with the native Z-up OrbitControls convention. */
export function roofCameraPose(preset:RoofViewPreset,center:readonly number[],span:number,aspect=1):{position:[number,number,number];target:[number,number,number];distance:number}{
 const directions:Record<RoofViewPreset,[number,number,number]>={perspective:[1,-1,.85],top:[0,-.0001,1],front:[0,-1,0],rear:[0,1,0],left:[-1,0,0],right:[1,0,0]};
 const direction=directions[preset],length=Math.hypot(...direction),halfFov=Math.atan(Math.tan(Math.PI/8)*Math.min(1,Math.max(.1,aspect))),distance=Math.max(span,.1)*.6/Math.sin(halfFov);
 const target:[number,number,number]=[center[0],center[1],center[2]];
 return {position:target.map((v,i)=>v+direction[i]/length*distance) as [number,number,number],target,distance};
}
export function roofProjectionPreset(preset:RoofViewPreset):{azimuth:number;elevation:number}{
 return {perspective:{azimuth:-45,elevation:30},top:{azimuth:0,elevation:90},front:{azimuth:0,elevation:0},rear:{azimuth:180,elevation:0},left:{azimuth:90,elevation:0},right:{azimuth:-90,elevation:0}}[preset];
}
export function roofCameraKeyboard(key:string,shift=false):RoofCameraCommand|null{
 const arrows:Record<string,RoofCameraCommand['kind']>=shift?{ArrowLeft:'pan-left',ArrowRight:'pan-right',ArrowUp:'pan-up',ArrowDown:'pan-down'}:{ArrowLeft:'rotate-left',ArrowRight:'rotate-right',ArrowUp:'rotate-up',ArrowDown:'rotate-down'};
 if(arrows[key])return {kind:arrows[key]} as RoofCameraCommand;
 if(key==='+'||key==='=')return {kind:'zoom-in'};
 if(key==='-'||key==='_')return {kind:'zoom-out'};
 if(key==='Home'||key==='0')return {kind:'reset'};
 return null;
}

/** One frame per invalidation, plus just enough frames for controls damping.
 * draw returns true only while animation has not settled. No idle rAF loop. */
export function createRoofRenderLoop(requestFrame:(callback:()=>void)=>number,cancelFrame:(id:number)=>void,draw:()=>boolean):{invalidate:()=>void;dispose:()=>void}{
 let frame:number|null=null,disposed=false;
 const invalidate=()=>{if(disposed||frame!==null)return;frame=requestFrame(()=>{frame=null;if(disposed)return;if(draw())invalidate();});};
 return {invalidate,dispose:()=>{disposed=true;if(frame!==null)cancelFrame(frame);frame=null;}};
}
