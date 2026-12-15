import type {Plan, Point} from '@/app/lib/intelligence/owner-pilot/core';

export function DrawingEvidenceDetail({plan, background, a, b, label, box = false}: {
  plan: Pick<Plan, 'width' | 'height'>;
  background: string;
  a: Point;
  b: Point;
  label: string;
  box?: boolean;
}) {
  const width = Math.abs(a.x - b.x);
  const height = Math.abs(a.y - b.y);
  const padding = Math.max(plan.width * 0.008, Math.max(width, height) * 0.23);
  const left = Math.max(0, Math.min(a.x, b.x) - padding);
  const top = Math.max(0, Math.min(a.y, b.y) - padding);
  const right = Math.min(plan.width, Math.max(a.x, b.x) + padding);
  const bottom = Math.min(plan.height, Math.max(a.y, b.y) + padding);
  const mark = {stroke: '#c2410c', strokeWidth: 2, vectorEffect: 'non-scaling-stroke', fill: 'none'};
  return <svg role="img" aria-label={label} viewBox={`${left} ${top} ${right - left} ${bottom - top}`}
    style={{display:'block', width:'min(100%, 320px)', height:112, background:'#fff', borderRadius:8}}>
    <image href={background} width={plan.width} height={plan.height} preserveAspectRatio="none"/>
    {box ? <rect x={Math.min(a.x,b.x)} y={Math.min(a.y,b.y)} width={width} height={height} {...mark}/> :
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} {...mark}/>}
  </svg>;
}
