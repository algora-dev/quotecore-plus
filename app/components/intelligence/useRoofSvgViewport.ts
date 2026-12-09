'use client';
import {useEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type KeyboardEvent as ReactKeyboardEvent,type MouseEvent as ReactMouseEvent} from 'react';
import {fitRoofViewport,zoomRoofViewport,roofPointToScreen,type RoofViewport} from '@/app/lib/intelligence/structured-geometry/roof-review-display';

/** Shared inspection viewport for the source plan and native no-WebGL view.
 * Display transforms only: source coordinates and all quantities are untouched. */
export function useRoofSvgViewport(base:RoofViewport,resetKey:string,interaction:'pan'|'rotate'='pan',rotate?:(dx:number,dy:number)=>void){
 const ref=useRef<SVGSVGElement>(null),baseRef=useRef(base),modeRef=useRef({interaction,rotate});baseRef.current=base;modeRef.current={interaction,rotate};
 const [size,setSize]=useState({width:720,height:400}),[view,setView]=useState<RoofViewport>(()=>fitRoofViewport(base,720,400));
 const sizeRef=useRef(size),viewRef=useRef(view),pointers=useRef(new Map<number,{x:number;y:number}>()),start=useRef({x:0,y:0}),dragged=useRef(false);
 sizeRef.current=size;viewRef.current=view;
 const update=(next:RoofViewport)=>{viewRef.current=next;setView(next);};
 const reset=()=>update(fitRoofViewport(baseRef.current,sizeRef.current.width,sizeRef.current.height));
 const pan=(dx:number,dy:number)=>{const v=viewRef.current,s=sizeRef.current;update({...v,x:v.x-dx/s.width*v.width,y:v.y-dy/s.height*v.height});};
 const zoom=(factor:number,x=.5,y=.5)=>{const current=viewRef.current,fit=fitRoofViewport(baseRef.current,sizeRef.current.width,sizeRef.current.height),width=Math.max(fit.width/64,Math.min(fit.width*4,current.width/factor));update(zoomRoofViewport(current,current.width/width,{x,y}));};
 const actions=useRef({reset,pan,zoom});actions.current={reset,pan,zoom};
 useEffect(()=>{pointers.current.clear();dragged.current=false;actions.current.reset();},[resetKey]);
 useEffect(()=>{
  const svg=ref.current;if(!svg)return;
  const measure=()=>{const bounds=svg.getBoundingClientRect(),width=bounds.width||svg.clientWidth||720,height=bounds.height||svg.clientHeight||400,previous=sizeRef.current;
   if(width===previous.width&&height===previous.height)return;
   const current=viewRef.current,oldFit=fitRoofViewport(baseRef.current,previous.width,previous.height),nextFit=fitRoofViewport(baseRef.current,width,height),ratio=current.width/oldFit.width;
   const w=nextFit.width*ratio,h=w*height/width;update({x:current.x+(current.width-w)/2,y:current.y+(current.height-h)/2,width:w,height:h});sizeRef.current={width,height};setSize({width,height});
  };
  const wheel=(e:WheelEvent)=>{e.preventDefault();const b=svg.getBoundingClientRect();actions.current.zoom(Math.exp(-Math.max(-200,Math.min(200,e.deltaY))*.003),(e.clientX-b.left)/(b.width||sizeRef.current.width),(e.clientY-b.top)/(b.height||sizeRef.current.height));};
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(svg);window.addEventListener('resize',measure);svg.addEventListener('wheel',wheel,{passive:false});measure();
  return()=>{observer?.disconnect();window.removeEventListener('resize',measure);svg.removeEventListener('wheel',wheel);pointers.current.clear();};
 },[resetKey]);
 const onPointerDown=(e:ReactPointerEvent<SVGSVGElement>)=>{if(e.button!==0&&e.pointerType!=='touch')return;if(!pointers.current.size){start.current={x:e.clientX,y:e.clientY};dragged.current=false;}pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pointers.current.size>1)dragged.current=true;};
 const onPointerMove=(e:ReactPointerEvent<SVGSVGElement>)=>{
  const previous=pointers.current.get(e.pointerId);if(!previous)return;
  const old=[...pointers.current.values()];pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});const current=[...pointers.current.values()];
  if(Math.hypot(e.clientX-start.current.x,e.clientY-start.current.y)>4||current.length>1)dragged.current=true;
  if(!dragged.current)return;e.preventDefault();try{e.currentTarget.setPointerCapture(e.pointerId);}catch{/* Optional in DOM-only tests. */}
  if(current.length>=2&&old.length>=2){
   const oldDistance=Math.hypot(old[0].x-old[1].x,old[0].y-old[1].y),newDistance=Math.hypot(current[0].x-current[1].x,current[0].y-current[1].y),bounds=e.currentTarget.getBoundingClientRect();
   const cx=(old[0].x+old[1].x)/2,cy=(old[0].y+old[1].y)/2;
   if(oldDistance>1&&newDistance>1)actions.current.zoom(newDistance/oldDistance,(cx-bounds.left)/(bounds.width||sizeRef.current.width),(cy-bounds.top)/(bounds.height||sizeRef.current.height));
   actions.current.pan((current[0].x+current[1].x)/2-cx,(current[0].y+current[1].y)/2-cy);
  }else if(modeRef.current.interaction==='rotate')modeRef.current.rotate?.(e.clientX-previous.x,e.clientY-previous.y);
  else actions.current.pan(e.clientX-previous.x,e.clientY-previous.y);
 };
 const onPointerUp=(e:ReactPointerEvent<SVGSVGElement>)=>{pointers.current.delete(e.pointerId);try{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}catch{/* Optional capture. */}};
 const onClickCapture=(e:ReactMouseEvent<SVGSVGElement>)=>{if(dragged.current&&e.detail!==0){e.preventDefault();e.stopPropagation();}};
 const onKeyDown=(e:ReactKeyboardEvent<SVGSVGElement>)=>{if(e.target!==e.currentTarget)return;const step=e.shiftKey?80:35;
  if(e.key==='ArrowLeft')actions.current.pan(step,0);else if(e.key==='ArrowRight')actions.current.pan(-step,0);else if(e.key==='ArrowUp')actions.current.pan(0,step);else if(e.key==='ArrowDown')actions.current.pan(0,-step);else if(e.key==='+'||e.key==='=')actions.current.zoom(1.2);else if(e.key==='-'||e.key==='_')actions.current.zoom(1/1.2);else if(e.key==='Home'||e.key==='0')actions.current.reset();else return;e.preventDefault();
 };
 return {ref,view,size,reset,pan,zoom,fit:(box:RoofViewport)=>update(fitRoofViewport(box,sizeRef.current.width,sizeRef.current.height)),toScreen:(x:number,y:number)=>roofPointToScreen({x,y},view,size.width,size.height),viewBox:`${view.x} ${view.y} ${view.width} ${view.height}`,handlers:{onPointerDown,onPointerMove,onPointerUp,onPointerCancel:onPointerUp,onClickCapture,onKeyDown}};
}
