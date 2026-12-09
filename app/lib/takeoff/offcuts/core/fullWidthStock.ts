/** Long-run roofing stock is never split lengthwise into independently reusable
 * strips. This checks ACTUAL metal in its original rib-registration frame,
 * rather than trusting the nominal width copied onto an offcut record. */
import type { Band, Profile, Region } from './types';

export const FULL_WIDTH_STOCK_MODEL = 'full-width-end-cuts-no-returns-v2' as const;
const epsilon = 1e-5; // Numerical equality in mm, never a roofing allowance.
export const physicalProfileWidth = (p: Profile): number => p.coverMm + p.leftLapMm + p.rightLapMm;
const yAt = (b: Band, x: number, top: boolean): number => {
  const a = top ? b.top0 : b.bottom0, z = top ? b.top1 : b.bottom1;
  return a + (z - a) * (x - b.x0) / (b.x1 - b.x0);
};

/** An intact width has one continuous top and bottom cut across the complete
 * profile, including both factory-side registrations. Diagonal/V-shaped end
 * cuts are valid, including an edge tapering to a point. Narrow strips, holes,
 * disconnected metal and an L-shaped strip with a small end bridge are not.
 * A square end is square across the whole width. An angled/V end must also
 * cross the whole width: a horizontal return attached to a partial angled cut
 * is not rescued by a millimetre of supplier rounding or bank extension.
 * The same rule applies in the cut frame: a constant-depth angled return
 * attached to a diverging partial lobe is not a complete V-shaped end.
 * Visible roof coverage may still be narrower at a terminal roof position. */
export function isFullWidthStock(region: Region, widthMm: number): boolean {
  if (!Array.isArray(region) || !region.length || !Number.isFinite(widthMm) || widthMm <= 0) return false;
  if (region.some(b => !b || ![b.x0,b.x1,b.top0,b.top1,b.bottom0,b.bottom1].every(Number.isFinite) ||
      b.x1 <= b.x0 || b.bottom0 < b.top0 - epsilon || b.bottom1 < b.top1 - epsilon)) return false;
  const xs = [...new Set(region.flatMap(b => [b.x0,b.x1]))].sort((a,b) => a-b);
  if (Math.abs(xs[0]) > epsilon || Math.abs(xs[xs.length-1]-widthMm) > epsilon) return false;
  for (const end of ['top','bottom'] as const) {
    const flat=region.map(b=>Math.abs(b[`${end}1`]-b[`${end}0`])<=epsilon);
    if(flat.some(Boolean)&&flat.some(value=>!value))return false;
  }
  const parallel=region.map(b=>Math.abs((b.bottom1-b.top1)-(b.bottom0-b.top0))<=epsilon);
  if(parallel.some(Boolean)&&parallel.some(value=>!value))return false;
  let previous: {top:number;bottom:number}|undefined;
  for (let i=0;i<xs.length-1;i++) {
    const left=xs[i],right=xs[i+1];if(right-left<=epsilon)continue;
    const middle=(left+right)/2,active=region.filter(b=>b.x0<middle&&b.x1>middle);
    if(active.length!==1)return false;
    const b=active[0],top=yAt(b,left,true),bottom=yAt(b,left,false);
    if(previous&&(Math.abs(top-previous.top)>epsilon||Math.abs(bottom-previous.bottom)>epsilon))return false;
    if(yAt(b,middle,false)-yAt(b,middle,true)<=epsilon)return false;
    previous={top:yAt(b,right,true),bottom:yAt(b,right,false)};
  }
  return previous!==undefined;
}
