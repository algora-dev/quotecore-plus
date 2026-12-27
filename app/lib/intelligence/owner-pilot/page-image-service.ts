/** Immutable retained page images. Correcting a page choice never overwrites an
 * earlier PNG, scan attempt or source calibration. The root dispatcher owns
 * authorization and CAS; this service uses its existing storage/native ports. */
import {MAX_PNG,type PageImage,type Plan,type Scan,type State} from './core';
import {PAGE_IMAGE_LIMIT,pageImageAsset,pageImageHash,pageImageNumber,currentPlanAsset,retainedPageImages as retained} from './page-image-binding';
export {PAGE_IMAGE_LIMIT,pageImageAsset,currentPlanAsset,currentPageAttempts,currentPageAttempt,currentPageScan} from './page-image-binding';
import {currentAgent,type EstimatingAgent} from './estimating-agent';
import {currentSourceKind,sourceHasRunningOperation} from './job-sources';
import {parseRenderFrame} from './agent-intake';
import {pitchSupportPages} from './pitch-support-pages';

export type PageImageRow={id:string;revision:number;state:State;updated_at:string};
export type PageImagePorts={
 save:(state:State)=>Promise<PageImageRow>;
 mint:(image:PageImage)=>Promise<{path:string;bucket:string;token:string}>;
 read:(image:PageImage)=>Promise<Uint8Array>;
 hash:(bytes:Uint8Array)=>string;
 imageFrame:(bytes:Uint8Array)=>Promise<{format?:string;width?:number;height?:number;pages?:number}>;
 verifySource:()=>Promise<unknown>;
 invalidate:(state:State)=>State;
};
const hashOf=pageImageHash,pageOf=pageImageNumber;
const key=(value:{page:number;hash:string})=>`${value.page}:${value.hash}`;

function archiveCurrent(s:State):State{
 const images=retained(s),plan=s.plan,source=s.source;
 if(!plan||!source)return {...s,pageImages:[...images]};
 const asset=currentPlanAsset(s),prior=images.find(item=>key(item)===key(plan));
 if(!prior&&images.length>=PAGE_IMAGE_LIMIT)throw Error('Retain this job and use a new revision for additional page images');
 const binding=s.scanCalibration,pitch=s.imagePitchCorrection;
 const item:PageImage={sourceHash:source.hash,page:plan.page,hash:plan.hash,bytes:plan.bytes,asset,status:'ready',plan:{...plan},...(plan.renderFrame?{renderFrame:plan.renderFrame}:{}),calibration:s.calibration,...(binding?.sourceHash===source.hash&&binding.imageHash===plan.hash&&binding.page===plan.page?{scanCalibration:binding}:{}),...(pitch?.sourceHash===source.hash&&pitch.imageHash===plan.hash&&pitch.page===plan.page?{imagePitchCorrection:pitch}:{})};
 const attempts=s.attempts.map(attempt=>{
  const hintedHash=attempt.imageHash??attempt.scan?.imageHash,hintedSource=attempt.sourceHash??attempt.scan?.sourceHash,hintedPage=attempt.sourcePage??(attempt.scan as (Scan&{sourcePage?:number})|undefined)?.sourcePage;
  if(hintedHash!==undefined&&hintedHash!==plan.hash||hintedSource!==undefined&&hintedSource!==source.hash||hintedPage!==undefined&&hintedPage!==plan.page)return attempt;
  return {...attempt,sourceHash:source.hash,imageHash:plan.hash,sourcePage:plan.page};
 });
 return {...s,attempts,pageImages:prior?images.map(image=>key(image)===key(item)?item:image):[...images,item]};
}

function requestedPage(s:State,raw:unknown){
 const page=pageOf(raw),agent=currentAgent(s),count=s.dossier&&s.dossier.sourceHash===s.source?.hash?s.dossier.pageCount:agent?.triage?.pageCount;
 if(count!==undefined&&page>count)throw Error('Page is outside the retained PDF');
 return page;
}
function nextAgent(s:State,row:PageImageRow,page:number,stage:EstimatingAgent['stage']):State{
 const prior=currentAgent(s);if(!prior)throw Error('Prepare the retained PDF before choosing a page image');
 return {...s,estimatingAgent:{...prior,revision:row.revision+1,page,extraction:'image',stage,prepared:undefined,componentOptions:undefined,conversation:undefined,reviewPreparedAt:undefined,message:stage==='scan'?'Current page image retained. Reusing its saved interpretation or preparing its supported image request.':'Selected PDF page retained. Preparing its image without replacing earlier evidence.'}};
}
function restore(s:State,row:PageImageRow,page:number,image:PageImage|undefined,ports:PageImagePorts){
 const next=ports.invalidate({...s,plan:image?.plan??null,calibration:image?.calibration??null,scanCalibration:image?.scanCalibration,imagePitchCorrection:image?.imagePitchCorrection,reviewedAt:null});
 return nextAgent(next,row,page,image?.status==='ready'?'scan':'image');
}

export async function executePageImage(row:PageImageRow,action:string,input:Record<string,unknown>,ports:PageImagePorts){
 const s=row.state,agent=currentAgent(s);
 if(!s.source||s.source.kind==='image'||currentSourceKind(s)!=='pdf'||!agent||agent.revision!==row.revision)throw Error('Choose the current retained PDF agent');
 if(sourceHasRunningOperation(s))throw Error('An operation is running. Recover its result before changing page images.');
 const page=requestedPage(s,input.page);
 if(action==='agent-image-page'){
  const next=archiveCurrent(s),images=retained(next),same=s.plan?.page===page?s.plan.hash:undefined;
  const image=same?images.find(item=>item.page===page&&item.hash===same&&item.status==='ready'):[...images].reverse().find(item=>item.page===page&&item.status==='ready');
  if(!image&&!images.some(item=>item.page===page)&&images.length>=PAGE_IMAGE_LIMIT)throw Error('This source has reached its retained page-image limit');
  await ports.verifySource();
  return {job:await ports.save(restore(next,row,page,image,ports)),...(image?{image}:{} )};
 }
 if(action!=='agent-plan-mint'&&action!=='agent-plan-register')throw Error('Unknown retained page-image operation');
 const hash=hashOf(input.hash);
 const support=input.pitchSupport===true;
 if(support){
  if(!s.plan||agent.page!==s.plan.page||agent.extraction!=='image'||!['image','scan','review'].includes(agent.stage)
   ||!pitchSupportPages(s).includes(page))throw Error('Choose a supporting elevation or section for this roof plan');
 }else if(s.plan&&(s.plan.page!==page||s.plan.hash!==hash)||agent.page!==null&&agent.page!==page)throw Error('Select this PDF page before retaining its image');
 let next=support?s:archiveCurrent(s),images=retained(next),image=images.find(item=>item.page===page&&item.hash===hash);
 // Support is an attachment only. Never select its coordinates, change
 // calibration, archive a scan, clear review or advance the original stage.
 const attach=(state:State):State=>({...state,estimatingAgent:{...agent,revision:row.revision+1}});
 if(action==='agent-plan-mint'){
  const size=input.size;if(!Number.isSafeInteger(size)||(size as number)<1||(size as number)>MAX_PNG)throw Error('Rendered page exceeds the supported PNG size');
  const renderFrame=parseRenderFrame(input.renderFrame,s.source.hash,page);if(!renderFrame)throw Error('The rendered page must retain its original PDF frame');
  if(image&&(image.bytes!==size||image.renderFrame&&JSON.stringify(image.renderFrame)!==JSON.stringify(renderFrame)))throw Error('Retained page metadata differs from the existing image');
  if(image?.status==='ready'){
   if(support||s.plan?.hash===image.hash&&s.plan.page===page)return {job:row,image,registered:true};
   await ports.verifySource();return {job:await ports.save(restore(next,row,page,image,ports)),image,registered:true};
  }
  await ports.verifySource();
  if(!image){
   if(images.length>=PAGE_IMAGE_LIMIT)throw Error('This source has reached its retained page-image limit');
   image={sourceHash:s.source.hash,page,hash,bytes:size as number,asset:pageImageAsset(page,hash),status:'uploading',renderFrame};
   const pending={...next,pageImages:[...images,image]};
   next=support?attach(pending):nextAgent(pending,row,page,'image');
   const saved=await ports.save(next);
   return {job:saved,image,registered:false,upload:await ports.mint(image)};
  }
  return {job:row,image,registered:false,upload:await ports.mint(image)};
 }
 if(!image)throw Error('Retain this page image before confirming its upload');
 if(image.status==='ready'){
  if(support||s.plan?.hash===image.hash&&s.plan.page===page)return {job:row,image,registered:true};
  await ports.verifySource();return {job:await ports.save(restore(next,row,page,image,ports)),image,registered:true};
 }
 if(image.asset!==pageImageAsset(page,hash)||!image.renderFrame)throw Error('Pending page image has no matching original frame');
 await ports.verifySource();
 const data=await ports.read(image);if(data.byteLength!==image.bytes||data.byteLength>MAX_PNG||ports.hash(data)!==image.hash)throw Error('Retained page upload is not confirmed. Retry the original pending image.');
 const meta=await ports.imageFrame(data);
 if(meta.format!=='png'||!Number.isSafeInteger(meta.width)||!Number.isSafeInteger(meta.height)||!meta.width||!meta.height||meta.width<200||meta.height<200||meta.width*meta.height>16000000||(meta.pages??1)!==1||Math.abs(meta.width/meta.height/(image.renderFrame.width/image.renderFrame.height)-1)>.005)throw Error('Rendered PNG does not match the supported current PDF page frame');
 const plan:Plan={page,hash,bytes:image.bytes,width:meta.width,height:meta.height,asset:image.asset,renderFrame:image.renderFrame};
 image={...image,status:'ready',plan,calibration:null};
 next={...next,pageImages:images.map(item=>key(item)===key(image!)?image!:item)};
 return {job:await ports.save(support?attach(next):restore(next,row,page,image,ports)),image,registered:true};
}
