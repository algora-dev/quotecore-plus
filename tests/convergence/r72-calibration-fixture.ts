import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {autoCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import type {PdfPaths,XY,CalibrationProposal} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import type {Dossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';

/** Synthetic dimensions, not the owner's drawing or manual target totals. */
export function calibrationFixture(){
 const hash='a'.repeat(64),factor=100*.0254/72;
 const dimensions:CalibrationProposal['dimensions']=[
  {ref:'10:0:0',label:'600',metres:.6,a:[200,200],b:[200,200+.6/factor],tickRefs:['11:0:0','12:0:0']},
  {ref:'20:0:0',label:'1,740',metres:1.74,a:[190,240],b:[190+1.74/factor,240],tickRefs:['21:0:0','22:0:0']},
 ];
 const lines:NonNullable<PdfPaths['topology']>['lines']=dimensions.flatMap(d=>[{ref:d.ref,a:d.a,b:d.b,style:'solid'},...([d.a,d.b] as XY[]).map((v,i)=>({ref:d.tickRefs[i],a:[v[0]-1,v[1]-1] as XY,b:[v[0]+1,v[1]+1] as XY,style:'solid' as const}))]);
 const paths:PdfPaths['paths']=[{id:'path-1',operator:1,paint:'fill',rgb:[.8,.8,.8],ring:[[100,100],[300,100],[300,500],[100,500]],areaPoints2:80000,appearanceUnresolved:false},{id:'path-2',operator:2,paint:'fill',rgb:[.8,.8,.8],ring:[[300,100],[500,100],[500,500],[300,500]],areaPoints2:80000,appearanceUnresolved:false}];
 const p:PdfPaths={schemaVersion:1,sourceHash:hash,page:1,width:1000,height:800,coordinateFrame:{units:'pdf-points',origin:'bottom-left',rotation:0,userUnit:1,crop:'media-box'},paths,candidateCount:2,omitted:{},engine:'Synthetic source',truncated:false,topology:{schemaVersion:1,lines,segmentCount:lines.length,cells:[],issues:[],held:false,unclosed:false},roofProposal:{outline:[[100,100],[500,100],[500,500],[100,500]],outlineRefs:['path-1','path-2'],lines:[{a:dimensions[0].a,b:dimensions[0].b,refs:[dimensions[0].ref],connected:true,preferred:true}],faces:[paths[0].ring,paths[1].ring],reviewRequired:true},calibrationProposal:{denominator:100,dimensions,reviewRequired:true},calibrationObservations:{scales:[100],notToScale:false,incomplete:false,dimensions,scaleMarks:[{id:'scale-text-1',text:'Scale 1:100',denominator:100,bounds:[780,40,850,52],basis:'pdf-text-font-metrics'}]}};
 const dossier:Dossier={schemaVersion:1,sourceHash:hash,pageCount:1,pages:[{page:1,status:'text',roles:['scale'],hits:[{kind:'scale',line:1,excerpt:'Scale 1:100',degrees:[]}]}],truncated:false,engine:'Synthetic text'};
 const state:State={...initialState('Calibration proof','Roof covering'),source:{name:'synthetic.pdf',hash,bytes:1},pdfNativePage:1,dossier,pdfEvidence:{document:p,agentCalibration:autoCalibration(p,dossier)!}};
 return {p,state,dossier};
}
