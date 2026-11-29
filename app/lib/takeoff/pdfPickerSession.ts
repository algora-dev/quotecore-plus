/** Small lifecycle primitive for native PDF selection. Resolve exactly once,
 * cancel obsolete requests and dispose resources acquired after cancellation. */
export class PdfPickerSession<T> {
 readonly result:Promise<T|null>;
 private resolve!:(value:T|null)=>void;
 private active=true;
 private disposers:(()=>void)[]=[];
 constructor(){this.result=new Promise(resolve=>{this.resolve=resolve;});}
 get current(){return this.active;}
 addDisposer(dispose:()=>void){if(!this.active){try{dispose();}catch{/* cleanup only */}}else this.disposers.push(dispose);}
 finish(value:T|null){if(!this.active)return;this.active=false;for(const dispose of this.disposers.reverse()){try{dispose();}catch{/* cleanup only */}}this.disposers=[];this.resolve(value);}
}
/** Bound both axes and pixel count before allocating a canvas. */
export function boundedPdfScale(width:number,height:number,maxWidth:number,maxScale:number,maxPixels=16_000_000){
 if(![width,height,maxWidth,maxScale,maxPixels].every(n=>Number.isFinite(n)&&n>0))throw Error('Invalid PDF page dimensions');
 const scale=Math.min(maxWidth/width,2*maxWidth/height,maxScale,Math.sqrt(maxPixels/(width*height)));
 if(!Number.isFinite(scale)||scale<=0||Math.ceil(width*scale)*Math.ceil(height*scale)>maxPixels+3*maxWidth+1)throw Error('PDF page exceeds rendering bounds');
 return scale;
}
