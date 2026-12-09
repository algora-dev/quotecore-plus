import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import type {GeometryDocument,Vec} from '../../app/lib/intelligence/structured-geometry/core';
import type {AgentMaterialSettings} from '../../app/lib/intelligence/roofing/agent-material-settings';
import {rectangle} from '../../app/lib/takeoff/offcuts/core/regions';
import {DEFAULT_SETTINGS,type Draft,type Demand,type RoofFace,type Solution} from '../../app/lib/takeoff/offcuts/core/types';

export const sourceHash='e'.repeat(64),componentId='11111111-1111-4111-8111-111111111111',componentRevision='d'.repeat(64);
export const materialSettings=():AgentMaterialSettings=>({version:1,sourceHash,componentId,componentRevision,profile:{id:'Synthetic 750 mm stock only',coverMm:750,leftLapMm:0,rightLapMm:0,cutGapMm:0,endAllowanceMm:0,maxLengthMm:18000,lengthIncrementMm:1,allowEndForEnd:true,rulesConfirmed:true},stockMode:'bank-first',confirmed:true});

/** Exact physical accounting fixture: one 6m parent supplies three 1m pieces.
 * The first reuse is end-for-end, and its child retains the reversed edge. */
export function chainDraft():Draft{
 const profile=materialSettings().profile,settings={...DEFAULT_SETTINGS,stockMode:'per-lane' as const};
 const faces:RoofFace[]=['root-face','donor-face','receiver-face'].map((id,i)=>({id,name:id,polygon:[{x:i*1500,y:0},{x:i*1500+750,y:0},{x:i*1500+750,y:1000},{x:i*1500,y:1000}],boundary:[],flow:{x:0,y:1},pitchDeg:0,lap:i===0?1:-1,lapLocked:false,laneOffsetMm:0,confirmed:true,provenance:'derived'}));
 const demands:Demand[]=faces.map((face,i)=>({id:['parent','recut-donor','final-receiver'][i],faceId:face.id,laneIndex:0,lap:i===0?1:-1,widthMm:750,origin:{x:0,y:0},frame:{origin:face.polygon[0],u:{x:1,y:0},v:{x:0,y:1},mmPerSceneUnit:1,pitchCos:1},required:rectangle(0,0,750,1000),cover:rectangle(0,0,750,1000),blank:rectangle(0,0,750,i===0?6000:1000)}));
 const solution:Solution={schemaVersion:1,sourceRevision:sourceHash,facesRevision:'fixture',engineVersion:'2.30',profile,settings,demands,placements:[{demandId:'parent',kind:'new',rotation:0,translateY:0},{demandId:'recut-donor',kind:'reuse',offcutId:'first-cut',rotation:180,translateY:3000},{demandId:'final-receiver',kind:'reuse',offcutId:'second-cut',rotation:0,translateY:-1000}],offcuts:[{id:'first-cut',sourceDemandId:'parent',sourceFaceId:'root-face',rootDemandId:'parent',region:rectangle(0,1000,750,6000),widthMm:750,lap:1,cutKind:'hip'},{id:'second-cut',sourceDemandId:'recut-donor',sourceFaceId:'donor-face',rootDemandId:'parent',parentOffcutId:'first-cut',region:rectangle(0,1000,750,2000),widthMm:750,lap:-1,generation:1,cutKind:'hip'},{id:'spare-end',sourceDemandId:'parent',sourceFaceId:'root-face',rootDemandId:'parent',region:rectangle(0,3000,750,6000),widthMm:750,lap:1}],lapByFace:{'root-face':1,'donor-face':-1,'receiver-face':-1},metrics:{newMaterialMm2:4500000,baselineNewMaterialMm2:4500000,netRoofMm2:2250000,installedPhysicalMm2:2250000,wasteMm2:2250000,savedMm2:0,newSheetCount:1,reusedPieceCount:2},search:{method:'bounded-multistart',completedTrials:1,elapsedMs:0,budgetReached:false,provenOptimal:false},issues:[],status:'prototype-review',orderReady:false};
 return {schemaVersion:1,roof:{schemaVersion:1,quoteId:'synthetic',pageId:'one',areaScopeId:null,imageRevision:sourceHash,sceneWidth:3750,sceneHeight:1000,mmPerSceneUnit:1,calibrationConfirmed:true,outlines:faces.map(f=>({id:f.id,name:f.name,polygon:f.polygon})),edges:[],sourceRevision:sourceHash},faces,profile,settings,solution};
}

export function materialState():State{
 const outer:Vec[]=[[0,0,0],[4,0,0],[4,4,0],[0,4,0]],peak:Vec=[2,2,1];
 const document:GeometryDocument={schemaVersion:1,format:'dxf',sourceHash,engine:'Synthetic native hip',units:'m',origin:[0,0,0],faces:outer.map((a,i)=>({id:`f${i+1}`,outer:[a,outer[(i+1)%4],peak],holes:[],sourceRefs:[`DXF:source-${i+1}:Roof`]})),inventory:{},layers:{Roof:4},issues:[]};
 return {...initialState('Synthetic material review','Roof covering'),structured:{source:{name:'synthetic.dxf',bytes:1,hash:sourceHash,format:'dxf'},document,selectedLayer:'Roof'},estimatingAgent:{version:1,sourceHash,mode:'native',extraction:'cad',stage:'review',page:null,tried:[],group:null,receipts:[],message:'Synthetic',revision:1}};
}
