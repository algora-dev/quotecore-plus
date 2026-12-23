/** Routing views over existing native engines. These helpers do not parse CAD
 * bytes, infer roof planes or authorize quantities. Originals remain upstream. */
import {analyse,parseDocument,type GeometryDocument,type StructuredState} from '../structured-geometry/core';
import {reconstruct} from '../structured-geometry/reconstruct';
import type {RoofQuantity} from '../roofing/canonical-review';
import {type Plan,type Scan,type Source} from './core';
import {applyImagePitchCorrection,type ImagePitchCorrection} from './image-corrections';
import {applyImageJunctionDecisions,imageBinding,imageFaceId,scopedJunctionDecisions,type ImageJunctionDecision} from './image-junction-decisions';

/** Shared current image binding and the existing native geometry validator.
 * Browser previews and server quantities must use the same source frame. */
export function currentImageCandidate(source:Source,plan:Plan,scan:Scan,correction?:ImagePitchCorrection,decisions?:ImageJunctionDecision[]){
 const checked=applyImagePitchCorrection(source,plan,scan,correction);
 const relevant=scopedJunctionDecisions(imageBinding(source,plan,scan),decisions);
 if(relevant.length)return {...checked,...applyImageJunctionDecisions(checked.geometry,plan,relevant,new Map(correction?.faces.map(f=>[f.faceId,f.pitch])))};
 const faceIds=checked.geometry.faces.map((_,i)=>imageFaceId(i));
 return {...checked,faceIds,pricingFaceIds:faceIds,pricingGeometry:checked.geometry,
  pricingEdgeIds:checked.geometry.edges.map((_,i)=>'scan-edge-'+(i+1)),excludedFaceIds:[] as string[],pendingFaceIds:[] as string[],decisions:relevant};
}

export type CadLayerOption={layer:string;entities:number;roofNameHint:boolean};
export type CadAssessment={
 sourceHash:string;format:'dxf'|'ifc';layer:string;document:GeometryDocument|null;
 layerOptions:CadLayerOption[];preferredLayer:string|null;
 selectionBasis:'sole-supported-layer'|'layer-name-hint'|null;
 metrics:ReturnType<typeof analyse>|null;
 reconstruction:ReturnType<typeof reconstruct>|null;
 availableQuantities:RoofQuantity[];
 next:'extract'|'choose-layer'|'review'|'unavailable';issues:string[];
 absoluteAccuracyVerified:false;quantityApproved:false;commercialAuthorized:false;
};

const roofName=(name:string)=>/(?:^|[\s_\-.])(roof|roofing|toit|dach)(?:$|[\s_\-.])/i.test(name);
const sum=(xs:readonly number[])=>xs.reduce((n,x)=>n+x,0);

export function cadAssessment(m:StructuredState,options:{ifcQualified?:boolean}={}):CadAssessment{
 if(!m.source||!['dxf','ifc'].includes(m.source.format)||!/^[a-f0-9]{64}$/.test(m.source.hash))throw Error('Current retained CAD source required');
 const layer=m.selectedLayer??'';
 if(typeof layer!=='string'||layer.length>250||/[\u0000-\u001f]/.test(layer)||m.source.format==='ifc'&&layer)throw Error('CAD layer does not match its source format');
 const base:CadAssessment={sourceHash:m.source.hash,format:m.source.format,layer,document:null,layerOptions:[],preferredLayer:null,selectionBasis:null,metrics:null,reconstruction:null,availableQuantities:[],next:'extract',issues:[],absoluteAccuracyVerified:false,quantityApproved:false,commercialAuthorized:false};
 // Same existing IFC qualification boundary, supplied by the server rather than
 // an environment read in a shared helper. Retain the attachment without claims.
 if(m.source.format==='ifc'&&options.ifcQualified!==true)return {...base,next:'unavailable',issues:['The existing IFC kernel is not qualified in this environment. The original remains attached.']};
 if(!m.document)return base;
 const document=parseDocument(m.document,m.source);
 const layerOptions=Object.entries(document.layers).filter(([,entities])=>entities>0).map(([name,entities])=>({layer:name,entities,roofNameHint:roofName(name)})).sort((a,b)=>Number(b.roofNameHint)-Number(a.roofNameHint)||a.layer.localeCompare(b.layer));
 const hints=layerOptions.filter(x=>x.roofNameHint);
 const preferred=layerOptions.length===1?layerOptions[0]:hints.length===1?hints[0]:null;
 const selectionBasis=layerOptions.length===1?'sole-supported-layer' as const:hints.length===1?'layer-name-hint' as const:null;
 if(m.source.format==='dxf'&&layer){
  if(!layerOptions.some(x=>x.layer===layer))throw Error('Selected CAD layer is absent from the current source inventory');
  if(document.faces.some(f=>f.sourceRefs.some(ref=>ref.startsWith('DXF:')&&!ref.endsWith(':'+layer))))throw Error('CAD face evidence belongs to another layer');
 }
 if(m.source.format==='dxf'&&!layer&&document.faces.length)throw Error('Retained DXF faces require their exact source layer');
 const metrics=analyse(document);
 const reconstruction=m.reconstruction?reconstruct(document,layer,m.reconstruction):null;
 const completeReconstruction=!!reconstruction&&reconstruction.selected===document.faces.length&&reconstruction.conditionalSurface!==null&&!reconstruction.metrics.issues.includes('Non-manifold or ambiguous shared boundary');
 const validProjected=document.faces.length>0&&metrics.overlap<=1e-7&&!metrics.issues.includes('Non-manifold or ambiguous shared boundary');
 const features=document.faces.map(f=>f.id);
 const availableQuantities:RoofQuantity[]=[
  {basis:'projected-area',unit:'m2',value:metrics.totals?.grossPlan??(document.basis==='planar-linework'&&validProjected?sum(metrics.faces.map(f=>f.grossPlan)):null),features},
  {basis:'gross-surface',unit:'m2',value:metrics.totals?.grossSurface??(completeReconstruction?reconstruction!.conditionalSurface:null),features},
  {basis:'modelled-net-surface',unit:'m2',value:metrics.totals?.netSurface??null,features}
 ];
 const next=m.source.format==='dxf'&&!layer?(preferred?'extract':layerOptions.length?'choose-layer':'review'):'review';
 const issues=[...metrics.issues,...(document.basis==='planar-linework'&&!completeReconstruction?['CAD linework has source units and projected cells; roof pitch and a consistent plane arrangement are not established.']:[]),...(selectionBasis==='layer-name-hint'&&!layer?['Layer name suggests a candidate to inspect; it does not confirm roof scope.']:[])];
 return {...base,document,layerOptions,preferredLayer:preferred?.layer??null,selectionBasis,metrics,reconstruction,availableQuantities,next,issues:[...new Set(issues)]};
}
