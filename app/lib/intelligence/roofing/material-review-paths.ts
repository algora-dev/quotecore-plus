/** Drawing projection of the existing native geometry. A Region's trapezoid
 * bands are calculation cells, not separate sheets or cutting instructions.
 * Keep their exact fill, but stroke only the native outer/inner boundaries of
 * each one physical position. Saved receipts are read without migration. */
import {EPS,distance} from '../../takeoff/offcuts/core/math';
import {bandRing,boundarySegments,fromRing,unionAll} from '../../takeoff/offcuts/core/regions';
import type {Point,Region,Ring} from '../../takeoff/offcuts/core/types';
import type {MaterialBand,MaterialPoint} from './material-review-types';

export type MaterialPaths={fill:string;outline:string};
const identity=(p:MaterialPoint):MaterialPoint=>p;
const point=(p:Point):MaterialPoint=>[p.x,p.y];
const polygonPath=(p:MaterialPoint[])=>p.length?`M${p.map(v=>`${v[0]},${v[1]}`).join('L')}Z`:'';
const outlinePath=(region:Region,map:(p:MaterialPoint)=>MaterialPoint)=>boundarySegments(region).map(edge=>{
 const a=map(point(edge.a)),b=map(point(edge.b));
 return `M${a[0]},${a[1]}L${b[0]},${b[1]}`;
}).join('');

// A triangular band has the same endpoint twice. Remove only adjacent native
// numerical duplicates for fromRing; never simplify a small real roof edge.
function polygonRegion(polygon:MaterialPoint[]):Region{
 if(!polygon.length)return [];
 if(!polygon.every(p=>p.every(Number.isFinite)))throw new Error('Non-finite material coverage coordinates.');
 const ring:Ring=[];
 for(const [x,y] of polygon){const p={x,y};if(!ring.length||distance(p,ring[ring.length-1])>=EPS)ring.push(p);}
 if(ring.length>1&&distance(ring[0],ring[ring.length-1])<EPS)ring.pop();
 return fromRing(ring);
}

/** Pass one position's filled coverage polygons, never adjacent positions.
 * This also fixes historical saved views whose polygons are native bands. */
export function materialCoveragePaths(polygons:MaterialPoint[][]):MaterialPaths{
 const region=unionAll(polygons.map(polygonRegion));
 return {fill:polygons.map(polygonPath).join(''),outline:outlinePath(region,identity)};
}

/** Physical stock/cut proof in its original or purchased-parent coordinates.
 * Apply the existing fit transform after boundary extraction so a turned
 * offcut keeps its original dimensions and profile registration. */
export function materialBandPaths(bands:MaterialBand[],map:(p:MaterialPoint)=>MaterialPoint=identity):MaterialPaths{
 const region:Region=bands.map(b=>({x0:b[0],x1:b[1],top0:b[2],top1:b[3],bottom0:b[4],bottom1:b[5]}));
 return {fill:region.map(b=>polygonPath(bandRing(b).map(p=>map(point(p))))).join(''),outline:outlinePath(region,map)};
}
