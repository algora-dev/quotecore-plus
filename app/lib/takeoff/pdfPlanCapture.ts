/** Optional selected-page capture for the existing PDF picker. No storage,
 * network, model call or change to manual raster rendering by default. */
import {readPdfPageVectors,type PdfCapture,type PdfVectorPage,type PdfViewport} from './pdfPlanVectors';
export type PdfSourceCapture=PdfCapture&{original:File;raster:File};
export async function captureSelectedPdfSource(version:string,page:PdfVectorPage,viewport:PdfViewport,original:File,raster:File):Promise<PdfSourceCapture>{
 // Hash the original immutable File, not the ArrayBuffer PDF.js may transfer.
 const digest=async(file:File)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
 const [documentHash,rasterSha256,vectors]=await Promise.all([digest(original),digest(raster),readPdfPageVectors(version,page,viewport)]);
 return {original,raster,documentHash,rasterSha256,pageIndex:page.pageNumber-1,viewport:{width:viewport.width,height:viewport.height,transform:Array.from(viewport.transform)},vectors};
}
