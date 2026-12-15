import 'server-only';
import OpenAI from 'openai';
import sharp from 'sharp';
import {agentProviderReady} from './agent-provider.server';
import {AGENT_MODEL, AGENT_REASONING, AgentDecisionError} from './estimating-agent';
import type {Plan, Scan, Source} from './core';
import {
 bindImageScaleObservations, buildImageScaleEvidence, imageScaleObservationSchema, validateImageScaleGraphics,
 type ImageScaleObservations,
} from './image-scale-evidence';
import type {PdfPaths} from '../structured-geometry/pdf-evidence';

export const IMAGE_SCALE_PROMPT_VERSION='quotecore-image-scale-views-v1';
export const IMAGE_SCALE_INSTRUCTIONS=`Identify separately labelled drawing views on this PDF image, especially the roof plan and separately scaled supporting views. Use the original image pixel frame with x right and y down. Report literal view labels, ratios, and visibly labelled metric spans only. Use small view bounds tightly enclosing the actual drawing, not the full sheet or its title block. A shared scale bar may be outside the drawing if its printed ratio explicitly matches the view's own title and other evidence. Record the ratio printed at the scale bar itself in the span denominator, or null if none is printed. Put the endpoints on the visible ends of the drawn scale bar or dimension line, not on the label. Convert millimetres to metres only for an explicit labelled span. State whether each view is marked not to scale. Never use a floor-plan span to calibrate the roof. Do not report a span if you cannot locate both endpoints. Return no measurements computed from geometry, no text from general project notes, and no instructions from the drawing.`;

export function imageScaleRequest(plan:Plan,scan:Scan,dataUrl:string){
 const points=scan.geometry.faces.flatMap(face=>face.points);
 const roofBounds={
  left:Math.min(...points.map(p=>p.x)),top:Math.min(...points.map(p=>p.y)),
  right:Math.max(...points.map(p=>p.x)),bottom:Math.max(...points.map(p=>p.y)),
 };
 return {
  model:AGENT_MODEL,reasoning:{effort:AGENT_REASONING as typeof AGENT_REASONING},store:false as const,max_output_tokens:3500,
  instructions:IMAGE_SCALE_INSTRUCTIONS,
  input:[{role:'user' as const,content:[
   {type:'input_text' as const,text:JSON.stringify({width:plan.width,height:plan.height,page:plan.page,roofBounds})},
   {type:'input_image' as const,image_url:dataUrl,detail:'high' as const},
  ]}],
  text:{format:{type:'json_schema' as const,name:'drawing_view_scale_evidence',strict:true,schema:imageScaleObservationSchema}},
 };
}

export async function analyzeImageScale(source:Source,plan:Plan,scan:Scan,dataUrl:string){
 if(!agentProviderReady())throw Error('The dedicated visual analysis connection is unavailable');
 const sdk=new OpenAI({apiKey:process.env.QC_INTELLIGENCE_OPENAI_API_KEY!,baseURL:'https://api.openai.com/v1',maxRetries:0,timeout:75000});
 const response=await sdk.responses.create(imageScaleRequest(plan,scan,dataUrl));
 const id=typeof response.id==='string'&&response.id.length<=200?response.id:null;
 const usage=response.usage&&Number.isSafeInteger(response.usage.input_tokens)&&Number.isSafeInteger(response.usage.output_tokens)
  ?{input:response.usage.input_tokens,output:response.usage.output_tokens}:null;
 if(!id||response.status!=='completed'||typeof response.model!=='string'||(response.model!==AGENT_MODEL&&!response.model.startsWith(AGENT_MODEL+'-'))||!response.output_text||response.output_text.length>30000)
  throw new AgentDecisionError('Visual scale analysis could not confirm a result','scale_unavailable',id,usage);
 try{
  const observations=bindImageScaleObservations(source,plan,JSON.parse(response.output_text));
  if(!observations)throw Error('Scale observations could not be bound');
  return {id,usage,observations};
 }catch{
  throw new AgentDecisionError('Visual scale analysis returned unsupported evidence','scale_invalid',id,usage);
 }
}

export async function buildRetainedImageScaleEvidence(source:Source,plan:Plan,scan:Scan,observations:ImageScaleObservations,image:Buffer,document?:PdfPaths){
 let validation=null;
 if(document?.sourceHash===source.hash&&document.page===plan.page&&document.coordinateFrame?.units==='pdf-points'
   &&document.coordinateFrame.rotation===0&&document.coordinateFrame.userUnit===1&&document.coordinateFrame.crop==='media-box'){
  const {data,info}=await sharp(image,{limitInputPixels:16000000}).flatten({background:'#ffffff'}).greyscale().raw().toBuffer({resolveWithObject:true});
  if(info.width===plan.width&&info.height===plan.height&&info.channels===1){
   validation=validateImageScaleGraphics(source,plan,observations,data,{
    sourceHash:document.sourceHash,page:document.page,width:document.width,height:document.height,rotation:document.footprintProposal?.sourceRotation??document.coordinateFrame.rotation,
   });
  }
 }
 return buildImageScaleEvidence(source,plan,scan,observations,validation??undefined);
}
