import {test} from 'node:test';
import assert from 'node:assert/strict';
import {materialBandPaths,materialCoveragePaths} from '../../app/lib/intelligence/roofing/material-review-paths';
import {materialBandPoints,type MaterialBand,type MaterialPoint} from '../../app/lib/intelligence/roofing/material-review-types';
import {area,bandRing,boundarySegments,fromRing,rectangle,subtract,unionAll} from '../../app/lib/takeoff/offcuts/core/regions';

const lines=(path:string)=>[...path.matchAll(/M([^,]+),([^L]+)L([^,]+),([^M]+)/g)].map(m=>[Number(m[1]),Number(m[2]),Number(m[3]),Number(m[4])]);
const verticalAt=(path:string,x:number)=>lines(path).filter(([x0,,x1])=>Math.abs(x0-x)<1e-6&&Math.abs(x1-x)<1e-6);
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-6,`${a} differs from ${b}`);
const polygon=(x0:number,y0:number,x1:number,y1:number):MaterialPoint[]=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];

test('one full-width sheet has no drawn seam at a 60 mm internal sweep band',()=>{
 const split=689.71563504,bands:MaterialBand[]=[[0,split,0,0,4183.584,4183.584],[split,750,0,0,4183.584,4183.584]];
 const original=JSON.stringify(bands),polygons=bands.map(materialBandPoints),paths=materialCoveragePaths(polygons);
 assert.equal(verticalAt(paths.outline,split).length,0,'Internal arithmetic boundary must not look like a cut or separate sliver.');
 assert.equal(verticalAt(paths.outline,0).length,1);assert.equal(verticalAt(paths.outline,750).length,1);
 assert.equal((paths.fill.match(/Z/g)??[]).length,2,'Exact native fill stays intact rather than stretching or hiding a band.');
 assert.equal(materialBandPaths(bands).outline,paths.outline);
 assert.equal(JSON.stringify(bands),original);
});

test('tiny 14.424 mm calculation band remains filled without becoming a stock strip',()=>{
 const bands:MaterialBand[]=[[0,14.423982412,0,0,4184,4184],[14.423982412,300,0,0,4184,4184],[300,750,0,0,4184,3734]];
 const paths=materialCoveragePaths(bands.map(materialBandPoints));
 assert.equal(verticalAt(paths.outline,14.423982412).length,0);assert.equal(verticalAt(paths.outline,300).length,0);
 assert.ok(paths.fill.includes('14.423982412'),'Display must retain the actual exact geometry.');
 const a=area(unionAll(bands.map(b=>fromRing(materialBandPoints(b).map(([x,y])=>({x,y}))))));
 near(a,750*4184-450*450/2);
});

test('real adjacent purchased positions keep their independent shared sheet edge',()=>{
 const left=materialCoveragePaths([polygon(0,0,750,4000)]),right=materialCoveragePaths([polygon(750,0,1500,4000)]);
 assert.equal(verticalAt(left.outline,750).length,1);assert.equal(verticalAt(right.outline,750).length,1);
 assert.equal(verticalAt(left.outline,0).length,1);assert.equal(verticalAt(right.outline,1500).length,1);
});

test('a clipped triangular end keeps its true perimeter and its full-width stock proof',()=>{
 const triangle:MaterialBand[]=[[0,750,0,0,0,1000]],position=materialCoveragePaths(triangle.map(materialBandPoints));
 assert.equal(lines(position.outline).length,3,'Repeated band vertex is a triangle, not a malformed polygon.');
 assert.equal(materialBandPaths(triangle).outline,position.outline);
 const supply=materialBandPaths([[0,750,0,0,1000,1000]]);
 assert.equal(lines(supply.outline).length,4);assert.equal(verticalAt(supply.outline,0).length,1);
 assert.notEqual(position.outline,supply.outline,'Installed roof corner and stock shape stay distinct.');
});

test('native outline preserves an actual opening and disconnected coverage',()=>{
 const frame=subtract(rectangle(0,0,1000,1000),rectangle(200,200,800,800));
 const detached=rectangle(1500,100,1750,900),region=unionAll([frame,detached]);
 const polygons=region.map(b=>bandRing(b).map(p=>[p.x,p.y] as MaterialPoint));
 const path=materialCoveragePaths(polygons).outline,edges=lines(path);
 near(area(region),840000);
 // The interior opening and detached piece still have their real boundaries.
 assert.ok(edges.some(([x0,y0,x1,y1])=>Math.min(x0,x1)===200&&Math.max(x0,x1)===800&&y0===200&&y1===200));
 assert.ok(edges.some(([x0,y0,x1,y1])=>Math.min(x0,x1)===200&&Math.max(x0,x1)===800&&y0===800&&y1===800));
 assert.equal(verticalAt(path,1500).length,1);assert.equal(verticalAt(path,1750).length,1);
 assert.equal(edges.length,boundarySegments(region).length);
});

test('physical donor view removes band seams before the exact end-for-end transform',()=>{
 const bands:MaterialBand[]=[[0,620,50,50,4000,4000],[620,750,50,50,4000,3870]],map=([x,y]:MaterialPoint):MaterialPoint=>[750-x,5000-y];
 const before=JSON.stringify(bands),result=materialBandPaths(bands,map);
 assert.equal(verticalAt(result.outline,130).length,0,'A transformed internal band must not become a cut instruction.');
 assert.equal(verticalAt(result.outline,750).length,1);assert.equal(verticalAt(result.outline,0).length,1);
 assert.ok(result.fill.includes('130,4950'));
 assert.equal(JSON.stringify(bands),before);
});

test('overlapping stored fill cells share a native union outline, while invalid data cannot become a plausible rectangle',()=>{
 const p=materialCoveragePaths([polygon(0,0,500,1000),polygon(250,0,750,1000)]);
 assert.equal(verticalAt(p.outline,250).length,0);assert.equal(verticalAt(p.outline,500).length,0);
 assert.equal(verticalAt(p.outline,0).length,1);assert.equal(verticalAt(p.outline,750).length,1);
 assert.deepEqual(materialCoveragePaths([]),{fill:'',outline:''});assert.deepEqual(materialBandPaths([]),{fill:'',outline:''});
 assert.throws(()=>materialCoveragePaths([[[0,0],[NaN,0],[1,1]]]),/Non-finite/);
});
