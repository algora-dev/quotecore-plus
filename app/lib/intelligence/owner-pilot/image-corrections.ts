/** Owner-supplied pitch evidence over an immutable image interpretation.
 * Shared by native quantities and 2D/3D review; no network or pricing engine.
 * A correction never changes stored model output, source pixels or approval.
 */
import {parseGeometry,type Plan,type Scan,type Source,type State} from './core';
import {imageBinding,scopedJunctionDecisions} from './image-junction-decisions';
import {currentPageScan} from './page-image-binding';
import {ensure,record,hash,id,integer,text,list,unique,finite} from '../contracts/validation';

export type ImagePitchCorrection={
 schemaVersion:1;version:number;sourceHash:string;imageHash:string;page:number;scanId:string;
 sourceFrame:string;sourceGeometry:string;faces:{faceId:string;pitch:number}[];
 evidence:string;actor:string;at:string;
 absoluteAccuracyVerified:false;quantityApproved:false;commercialAuthorized:false;
};

export function clearSplitFacePitches(correction:ImagePitchCorrection|undefined,faceId:string){
 if(!correction)return undefined;
 const faces=correction.faces.filter(face=>face.faceId!==faceId+'a'&&face.faceId!==faceId+'b');
 return faces.length===correction.faces.length?correction:{...correction,faces};
}

/** Exact, bounded source snapshots are client-safe. Original SHA-256 source and
 * image identities remain authoritative; no weaker replacement hash is used. */
function context(source:Source,plan:Plan,scan:Scan){
 if(!/^[a-f0-9]{64}$/.test(source.hash)||!/^[a-f0-9]{64}$/.test(plan.hash)||scan.sourceHash!==source.hash||scan.imageHash!==plan.hash||source.kind==='image'&&source.hash!==plan.hash)throw Error('Image candidate does not match the current retained source and page image');
 if(!Number.isSafeInteger(plan.page)||plan.page<1||plan.page>500||!Number.isSafeInteger(plan.width)||!Number.isSafeInteger(plan.height)||plan.width<200||plan.height<200||plan.width*plan.height>16000000)throw Error('Image candidate frame is outside the supported range');
 const bound=scan as Scan&{sourcePage?:number;imageWidth?:number;imageHeight?:number};
 if(bound.sourcePage!==undefined&&bound.sourcePage!==plan.page||bound.imageWidth!==undefined&&bound.imageWidth!==plan.width||bound.imageHeight!==undefined&&bound.imageHeight!==plan.height)throw Error('Image candidate belongs to another rendered source frame');
 const geometry=parseGeometry(scan.geometry,plan.width,plan.height),frame=plan.renderFrame;
 const sourceFrame=JSON.stringify([plan.page,plan.hash,plan.width,plan.height,frame?[frame.sourceHash,frame.page,frame.width,frame.height,frame.rotation]:null]);
 const sourceGeometry=JSON.stringify(geometry);ensure(sourceGeometry.length<=200000,'bounded original image geometry');
 return {geometry,sourceFrame,sourceGeometry};
}

export function parseImagePitchCorrection(raw:unknown):ImagePitchCorrection{
 const r=record(raw,'image pitch correction',['schemaVersion','version','sourceHash','imageHash','page','scanId','sourceFrame','sourceGeometry','faces','evidence','actor','at','absoluteAccuracyVerified','quantityApproved','commercialAuthorized']);
 ensure(r.schemaVersion===1&&r.absoluteAccuracyVerified===false&&r.quantityApproved===false&&r.commercialAuthorized===false,'image pitch correction authority');
 const faces=list(r.faces,'image pitch faces',value=>{const f=record(value,'image pitch face',['faceId','pitch']);const faceId=id(f.faceId,'image pitch face identity');ensure(/^scan-face-([1-9]|1[0-9]|2[0-4])(?:a|b)?$/.test(faceId),'image pitch face identity');return {faceId,pitch:finite(f.pitch,'image face pitch',0,75)};},24);
 unique(faces,f=>f.faceId,'unique image pitch faces');
 const at=text(r.at,'image pitch time',40);ensure(Number.isFinite(Date.parse(at)),'image pitch time');
 return {schemaVersion:1,version:integer(r.version,'image pitch version',1),sourceHash:hash(r.sourceHash,'image pitch source'),imageHash:hash(r.imageHash,'image pitch image'),page:integer(r.page,'image pitch page',1,500),scanId:text(r.scanId,'image pitch scan',200),sourceFrame:text(r.sourceFrame,'image pitch source frame',2000),sourceGeometry:text(r.sourceGeometry,'image pitch source geometry',200000),faces,evidence:text(r.evidence,'image pitch evidence',1000).trim(),actor:id(r.actor,'image pitch actor'),at,absoluteAccuracyVerified:false,quantityApproved:false,commercialAuthorized:false};
}

/** The dispatcher provides the authenticated actor, time and job CAS. Clients
 * supply only the current source identity, explicit confirmation and evidence. */
export function prepareImagePitchCorrection(s:State,raw:unknown,actor:string,at:string):ImagePitchCorrection{
 ensure(s.source&&s.plan,'current retained image pitch source');const scan=currentPageScan(s);ensure(scan,'current image interpretation before pitch correction');
 const r=record(raw,'image pitch request',['sourceHash','imageHash','page','scanId','confirmed','evidence','faces']);
 ensure(r.confirmed===true&&r.sourceHash===s.source.hash&&r.imageHash===s.plan.hash&&r.page===s.plan.page&&r.scanId===scan.requestId,'confirm the current image pitch source');
 const c=context(s.source,s.plan,scan),prior=s.imagePitchCorrection?parseImagePitchCorrection(s.imagePitchCorrection):null;
 const same=prior?.sourceHash===s.source.hash&&prior.imageHash===s.plan.hash&&prior.page===s.plan.page&&prior.scanId===scan.requestId;
 const next=parseImagePitchCorrection({schemaVersion:1,version:same?prior!.version+1:1,sourceHash:s.source.hash,imageHash:s.plan.hash,page:s.plan.page,scanId:scan.requestId,sourceFrame:c.sourceFrame,sourceGeometry:c.sourceGeometry,faces:r.faces,evidence:r.evidence,actor,at,absoluteAccuracyVerified:false,quantityApproved:false,commercialAuthorized:false});
 const children=new Set(scopedJunctionDecisions(imageBinding(s.source,s.plan,scan),s.imageJunctionDecisions).flatMap(d=>d.kind==='split-ridge'?d.childIds:[]));
 ensure(next.faces.every(f=>!/[ab]$/.test(f.faceId)||children.has(f.faceId)),'current split face required');
 applyImagePitchCorrection(s.source,s.plan,scan,next);return next;
}

/** Returns a derived validated scan. Original faces, coordinates, labels,
 * dimensions, provider receipt and all stored output remain untouched. */
export function applyImagePitchCorrection(source:Source,plan:Plan,scan:Scan,raw?:ImagePitchCorrection):Scan{
 const c=context(source,plan,scan);if(raw===undefined)return {...scan,geometry:c.geometry};
 const correction=parseImagePitchCorrection(raw);
 ensure(correction.sourceHash===source.hash&&correction.imageHash===plan.hash&&correction.page===plan.page&&correction.scanId===scan.requestId&&correction.sourceFrame===c.sourceFrame&&correction.sourceGeometry===c.sourceGeometry,'image pitch correction belongs to the current original interpretation');
 const pitches=new Map(correction.faces.map(f=>[f.faceId,f.pitch]));
 ensure(correction.faces.every(f=>Number.parseInt(f.faceId.slice('scan-face-'.length),10)<=c.geometry.faces.length),'image pitch face exists in current interpretation');
 const geometry=parseGeometry({...c.geometry,faces:c.geometry.faces.map((f,i)=>({...f,pitch:pitches.get(`scan-face-${i+1}`)??f.pitch}))},plan.width,plan.height);
 return {...scan,geometry};
}
