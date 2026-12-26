'use client';

import {useId, useMemo, useState} from 'react';
import type {Calibration, Plan, Point, Scan, State} from '@/app/lib/intelligence/owner-pilot/core';
import {currentPageScan} from '@/app/lib/intelligence/owner-pilot/page-image-binding';
import {imageRoofReview, imageScaleEvidenceForState, type ImageScaleEvidence} from '@/app/lib/intelligence/owner-pilot/image-scale-evidence';
import {layoutRoofLabels} from '@/app/lib/intelligence/structured-geometry/roof-review-display';
import {QcButton} from '../ui/v2/QcButton';
import {DrawingEvidenceDetail} from './DrawingEvidenceDetail';
import {useRetainedDrawingImage, type SharedPlanPreviewState} from './native-plan-preview';
import {footprintOverlay, type FootprintOverlay, type FootprintPage} from './PdfFootprintReview';
import {RoofSvgLabels} from './RoofSvgLabels';
import {useRoofSvgViewport} from './useRoofSvgViewport';

type Props = {
  state: State;
  busy: boolean;
  canApply: boolean;
  compact?: boolean;
  detailed?: boolean;
  planAreaM2: number | null;
  footprint?: FootprintOverlay | null;
  open: () => Promise<string>;
  command: (action: string, fields: Record<string, unknown>) => Promise<unknown>;
  onManual: () => void;
};
type View = ImageScaleEvidence['views'][number];
type Span = View['spans'][number];
const number = (value: number) => value.toLocaleString(undefined, {maximumFractionDigits: 3});
const ratio = (view: View) => view.denominator ? `1:${number(view.denominator)}` : '';
const distance = (span: Span) => span.kind === 'scale-bar' ? `${number(span.metres)} m bar` : `${number(span.metres * 1000)} mm dimension`;
const roofColor = '#047857';
const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
function matchesSpan(calibration: Calibration | null, span: Span) {
  if (!calibration || calibration.points.length !== 2 || calibration.metres !== span.metres) return false;
  const [a, b] = calibration.points;
  return (samePoint(a, span.a) && samePoint(b, span.b)) || (samePoint(a, span.b) && samePoint(b, span.a));
}

function viewExplanation(view: View, selectedId: string | null, manual: boolean) {
  if (view.status === 'conflict' || !view.spans.length) return view.reason;
  const role = manual ? 'For comparison only.' : view.id === selectedId ? 'This view contains the outlined roof.' :
    selectedId ? 'Separate view. Its scale does not apply to the roof.' : 'This view has no confirmed link to the roof.';
  const supporting = view.spans.find(span => span.kind === 'dimension' && span.agrees);
  return supporting && view.spans.some(span => span.kind === 'scale-bar')
    ? `${role} The ${distance(supporting)} agrees with this view’s ${ratio(view)} bar.` : role;
}

function roofExplanation(view: View, span: Span) {
  const mark = span.kind === 'scale-bar' ? `${number(span.metres)} m scale bar` : distance(span);
  const inView = [span.a, span.b].every(point => point.x >= view.bounds.x && point.y >= view.bounds.y
    && point.x <= view.bounds.x + view.bounds.width && point.y <= view.bounds.y + view.bounds.height);
  const match = span.agrees === true ? ` Its length matches the printed ${ratio(view)} scale.` : '';
  if (!inView && span.kind === 'scale-bar') {
    const scale = span.denominator ? `1:${number(span.denominator)}` : ratio(view);
    return `The ${mark} marked ${scale} matches the scale printed on the ${view.label}.${match}`;
  }
  return `The roof outline and the ${mark} are in the same view (${view.label}).${match}`;
}

/** Reuse the exact PNG from the scan. Never place pixel coordinates on a fresh PDF render. */
export function ImageScaleEvidenceReview(props: Props) {
  const {state} = props;
  const {source, plan} = state;
  if (!source || !plan) return null;
  const key = [source.hash, plan.hash, plan.page, plan.width, plan.height].join(':');
  return <RetainedImageReview key={key} {...props} plan={plan}/>;
}

function RetainedImageReview({state, plan, open, busy, canApply, planAreaM2, command, onManual, footprint, compact, detailed}: Props & {plan: Plan}) {
  const source = state.source!;
  const scan = currentPageScan(state);
  const evidence = useMemo(() => imageScaleEvidenceForState(state), [state]);
  const review = useMemo(() => imageRoofReview(state), [state]);
  const scale = state.scanCalibration;
  const applied = state.calibration && scale?.sourceHash === source.hash && scale.imageHash === plan.hash && scale.page === plan.page ? scale : null;
  const accepted = applied?.status === 'owner-confirmed' || applied?.status === 'verified';
  const selected = evidence?.views.find(view => view.id === evidence.selectedViewId);
  const selectedSpan = selected?.spans.find(span => matchesSpan(evidence?.calibration ?? null, span));
  const canConfirm = canApply && review.canConfirmDetectedScale && !accepted && source.kind !== 'image' && evidence?.origin === 'view-observations' &&
    (evidence.status === 'provisional' || evidence.status === 'verified') && !!selected && !!selectedSpan && !!scan;
  const identity = {sourceHash: source.hash, imageHash: plan.hash, page: plan.page, scanId: scan?.requestId};
  const [acknowledgedScan,setAcknowledgedScan] = useState<string | null>(null);
  const acknowledged = !!scan && acknowledgedScan === scan.requestId;
  const override = canApply && scan && !accepted && review.scaleIssue && !review.printedScaleInUse ? review.scaleBar : null;
  const saved = applied?.status === 'owner-confirmed' ? state.calibration : null;
  const manual = saved && !selected?.spans.some(span => matchesSpan(saved, span)) ? saved : null;
  const heading = manual ? 'Your saved scale' : review.printedScaleInUse ? 'Printed working scale' : review.scaleIssue || review.scaleRestriction ? 'Scale for review only' :
    canConfirm ? 'Check the roof scale' : accepted ? (applied?.status==='verified'?'Roof scale verified':'Roof scale confirmed') : 'Drawing scale';
  const denominator = (review.scaleRestriction && review.scaleBar?.denominator) || selected?.denominator;
  const {preview, retry} = useRetainedDrawingImage(open, plan);

  return <section className="qc-owner-card" aria-label="Image scale evidence">
    <div className="qc-owner-head">
      <h3>{heading}{!manual && denominator ? ` · 1:${number(denominator)}` : ''} · Page {plan.page}</h3>
      <QcButton disabled={busy} onClick={onManual}>{review.scaleRestriction ? 'Enter an independent dimension' : accepted ? 'Edit scale' : 'Set scale manually'}</QcButton>
    </div>
    {manual ?
      <p>Your saved {number(manual.metres)} m span sets the image scale. Other marks are shown for comparison.</p> :
      review.scaleIssue || review.scaleRestriction ?
      <p className="qc-owner-warning">{review.scaleIssue || review.scaleRestriction}</p> :
      <p className={!accepted && evidence?.status === 'conflict' ? 'qc-owner-warning' : undefined}>
        {selected && selectedSpan && evidence?.origin === 'view-observations' ? roofExplanation(selected, selectedSpan) :
          accepted ? applied.reason : evidence?.reason ?? applied?.reason ?? 'No scale has been established for this roof.'}
      </p>}
    {planAreaM2 !== null && scan && applied && <p data-scale-area="projected">
      <strong>{number(planAreaM2)} m²</strong> · {review.coverageIssue ? 'Partial scan area' : accepted ? 'Roof plan area' : 'Provisional roof plan area'} before pitch
    </p>}
    {preview === 'loading' ? <div style={{position:'relative', minHeight:280}}>
      <div role="status" className="qc-intel-canvas-loading"><div className="qc-intel-spinner" aria-hidden="true"/>Loading drawing page {plan.page}…</div>
    </div> : preview === 'failed' ? <div className="qc-owner-warning" role="status">
      The saved page image could not be verified. Check the preview before relying on its markings.{' '}
      <QcButton disabled={busy} onClick={retry}>Retry preview</QcButton>
    </div> : <>
      {override && review.scaleRestriction && <div className="qc-owner-form">
        <DrawingEvidenceDetail plan={plan} background={preview.url} a={override.a} b={override.b}
          label={`Printed 1:${override.denominator} scale · ${number(override.metres)} m bar`}/>
        <label className="qc-owner-check"><input type="checkbox" checked={acknowledged} disabled={busy}
          onChange={event=>setAcknowledgedScan(event.target.checked && scan ? scan.requestId : null)}/>I understand the drawing restriction and want to use this scale for provisional measurements.</label>
        <div className="qc-owner-actions"><QcButton variant="primary" disabled={busy||!acknowledged}
          onClick={()=>void command('agent-image-scale-override',{...identity,confirmed:true})}>
          Use printed scale · 1:{override.denominator}
        </QcButton></div>
      </div>}
      {canConfirm && <div className="qc-owner-actions" style={{alignItems:'center'}}>
        <DrawingEvidenceDetail plan={plan} background={preview.url} a={selectedSpan.a} b={selectedSpan.b}
          label={`Roof scale evidence · ${distance(selectedSpan)}`}/>
        <QcButton variant="primary" disabled={busy}
          onClick={() => void command('agent-image-scale-confirm', {...identity, viewId:selected.id, confirmed:true})}>
          Confirm roof scale{ratio(selected) ? ' · ' + ratio(selected) : ''}
        </QcButton>
      </div>}
      {!compact && (canConfirm ? <details open={detailed}>
        <summary>Inspect full drawing and other scale marks</summary>
        <ScaleCanvas detailed={detailed} plan={plan} scan={scan} evidence={evidence} manual={manual} background={preview.url} footprint={footprint} partial={!!review.coverageIssue}/>
      </details> : <ScaleCanvas detailed={detailed} plan={plan} scan={scan} evidence={evidence} manual={manual} background={preview.url} footprint={footprint} partial={!!review.coverageIssue}/> )}
      {evidence?.origin === 'view-observations' && selectedSpan && !review.scaleIssue && !review.scaleRestriction && <details open={detailed}>
        <summary>How the roof scale was checked</summary>
        <p>{accepted ? applied.reason : evidence.reason}</p>
      </details>}
    </>}
  </section>;
}

/** A PDF footprint can stand on its own when no image scan was produced.
 * Keep the original PDF frame separate from all retained pixel geometry. */
export function PdfFootprintDrawing({page, preview, detailed}: {page: FootprintPage; preview: SharedPlanPreviewState; detailed?: boolean}) {
  return <>
    {preview.error && <p className="qc-owner-warning" role="status">{preview.error}{' '}
      <QcButton disabled={preview.busy} onClick={preview.retry}>Retry preview</QcButton></p>}
    {preview.busy && !preview.url && <p role="status">Loading the saved PDF…</p>}
    <ScaleCanvas detailed={detailed} plan={{hash:page.sourceHash, page:page.page, width:page.width, height:page.height}}
      evidence={null} manual={null} background={preview.url} footprint={footprintOverlay(page)} pdf/>
  </>;
}

type Mark = {
  id: string;
  viewId?: string;
  title: string;
  label: string;
  a: Point;
  b: Point;
  kind: 'roof' | 'other' | 'dimension' | 'manual' | 'pdf';
  span?: Span;
};
const colors = {roof:'#c2410c', other:'#1d4ed8', dimension:'#7e22ce', manual:'#c2410c', pdf:'#be123c'};
const footprintColors = {full:'#1d4ed8', addition:'#a21caf'};

function marksForPage(evidence: ImageScaleEvidence | null, manual: Calibration | null, footprint?: FootprintOverlay | null): Mark[] {
  const marks: Mark[] = [];
  if (manual) marks.push({
    id:'manual', title:'Your saved dimension', label:`${number(manual.metres)} m`,
    kind:'manual', a:manual.points[0], b:manual.points[1],
  });
  for (const view of evidence?.views ?? []) {
    const roof = !manual && view.id === evidence?.selectedViewId;
    view.spans.forEach((span, index) => {
      const kind = roof && (span.kind === 'scale-bar' || matchesSpan(evidence!.calibration, span)) ? 'roof' :
        span.kind === 'dimension' ? 'dimension' : 'other';
      const scale = ratio(view);
      marks.push({
        id:`${view.id}:${index}`, viewId:view.id, a:span.a, b:span.b, span, kind,
        title:`${view.label}${scale ? ' · ' + scale : ''} · ${distance(span)}`,
        label:span.kind === 'dimension' ? `${number(span.metres * 1000)} mm` : `${number(span.metres)} m${scale ? ' · ' + scale : ''}`,
      });
    });
  }
  if (footprint) {
    const {a, b, metres, denominator} = footprint.bar;
    const label = `${number(metres)} m · 1:${number(denominator)}`;
    marks.push({id:'pdf-bar', kind:'pdf', a, b, label, title:`PDF scale bar · ${label}`});
  }
  return marks;
}

function ScaleCanvas({plan, scan, evidence, background, manual, footprint, partial, pdf, detailed}: {
  plan: Pick<Plan,'hash'|'page'|'width'|'height'>; scan?: Scan; evidence: ImageScaleEvidence | null; background: string; manual: Calibration | null;
  footprint?: FootprintOverlay | null; partial?: boolean; pdf?: boolean; detailed?: boolean;
}) {
  const helpId = useId();
  const viewport = useRoofSvgViewport({x:0, y:0, width:plan.width, height:plan.height}, `${plan.hash}:${plan.page}`);
  const [selected, setSelected] = useState('');
  const [visible, setVisible] = useState(true);
  const faces = scan?.geometry.faces ?? [];
  const marks = useMemo(() => marksForPage(evidence, manual, footprint), [evidence, manual, footprint]);
  const active = marks.find(mark => mark.id === selected);
  const focus = (id: string) => {
    const mark = marks.find(item => item.id === id);
    const points = mark ? [mark.a, mark.b] : footprint && (id === 'full' || id === 'addition') ? footprint[id] : faces.flatMap(face => face.points);
    if (!points.length) return;
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const x = Math.min(...xs), y = Math.min(...ys), width = Math.max(...xs) - x, height = Math.max(...ys) - y;
    const pad = Math.max(18, Math.max(width, height) * (mark ? 0.35 : 0.12));
    setVisible(true);
    setSelected(id);
    viewport.fit({x:x-pad, y:y-pad, width:width+pad*2, height:height+pad*2});
    viewport.ref.current?.scrollIntoView?.({block:'nearest'});
  };
  const unit = viewport.view.width / viewport.size.width;
  const labels = layoutRoofLabels(marks.map(mark => {
    const {a, b} = mark;
    const center = viewport.toScreen((a.x+b.x)/2, (a.y+b.y)/2);
    // Leave the printed numbers and end ticks visible for direct comparison.
    const gap = Math.min(64, Math.max(22, Math.hypot(b.x-a.x, b.y-a.y)/unit * 0.1 + 12));
    const offset = Math.abs(b.x-a.x) >= Math.abs(b.y-a.y) ? {x:0, y:gap} : {x:gap+24, y:0};
    return {
      id:mark.id, text:mark.label, selected:mark.id === selected,
      priority:mark.kind === 'pdf' ? 40 : mark.kind === 'roof' || mark.kind === 'manual' ? 30 : 10,
      anchor:{x:center.x+offset.x, y:center.y+offset.y},
    };
  }), viewport.size.width, viewport.size.height);
  const markTitle = (id: string) => `Zoom to ${marks.find(mark => mark.id === id)?.title}`;
  const markButton = (mark: Mark) => <QcButton key={mark.id} size="sm" variant={selected === mark.id ? 'secondary' : 'ghost'}
    aria-label={`Inspect ${mark.title}`} aria-pressed={selected === mark.id} onClick={() => focus(mark.id)}>
    <span className="qc-intel-dot" style={{background:colors[mark.kind]}} aria-hidden="true"/>
    {mark.span ? distance(mark.span) : mark.kind === 'pdf' ? `PDF bar · ${mark.label}` : `Your ${mark.label} span`}
  </QcButton>;

  return <>
    <div className="qc-owner-actions" aria-label="Drawing controls">
      <QcButton size="sm" aria-label="Zoom in on drawing" onClick={() => viewport.zoom(1.4)}>+</QcButton>
      <QcButton size="sm" aria-label="Zoom out of drawing" onClick={() => viewport.zoom(1/1.4)}>−</QcButton>
      <QcButton size="sm" onClick={() => {setSelected(''); viewport.reset();}}>Fit page</QcButton>
      {footprint && (['full','addition'] as const).map(key => <QcButton key={key} size="sm" aria-pressed={selected === key} onClick={() => focus(key)}>
        <span className="qc-intel-dot" style={{background:footprintColors[key]}} aria-hidden="true"/>
        {key === 'full' ? 'Full footprint' : 'New addition'}
      </QcButton>)}
      {marks.filter(mark => mark.kind === 'pdf').map(markButton)}
      {faces.length > 0 && <QcButton size="sm" aria-pressed={selected === 'outline'} onClick={() => focus('outline')}>
        <span className="qc-intel-dot" style={{background:roofColor}} aria-hidden="true"/>{partial ? 'Partial scan' : 'Roof outline'}
      </QcButton>}
      {manual && markButton(marks[0])}
      {(marks.length > 0 || faces.length > 0) && <QcButton size="sm" onClick={() => setVisible(!visible)}>
        {visible ? 'Hide highlights' : 'Show highlights'}
      </QcButton>}
    </div>
    <svg ref={viewport.ref} {...viewport.handlers} className="qc-owner-plan" role="group" tabIndex={0}
      viewBox={viewport.viewBox} aria-label="Original page with roof and scale evidence" aria-describedby={helpId}
      style={{height:'min(80vw,60vh,540px)', minHeight:320, width:'100%', minWidth:0, touchAction:'none', cursor:'grab'}}>
      {background && <image href={background} x={0} y={0} width={plan.width} height={plan.height} preserveAspectRatio="none"/>}
      {visible && <>
        {footprint && (['full','addition'] as const).map(key => <polygon key={key} data-footprint-outline={key}
          points={footprint[key].map(p => `${p.x},${p.y}`).join(' ')} fill={footprintColors[key]} fillOpacity={0.1} stroke={footprintColors[key]}
          strokeDasharray={key === 'addition' ? '8 4' : undefined} strokeWidth={selected === key ? 3.5 : 2.5}
          strokeLinejoin="round" vectorEffect="non-scaling-stroke"><title>{key === 'full' ? 'Full proposed roof footprint' : 'New addition'}</title></polygon>)}
        {faces.map((face, index) => <polygon key={index} data-scale-roof={index}
          points={face.points.map(p => `${p.x},${p.y}`).join(' ')} fill={roofColor} fillOpacity={0.1} stroke={roofColor}
          strokeLinejoin="round" strokeWidth={selected === 'outline' ? 3 : 2} vectorEffect="non-scaling-stroke">
          <title>{face.name}</title>
        </polygon>)}
        {marks.map(mark => {
          const {id, a, b, kind} = mark;
          const color = colors[kind], chosen = id === selected, radius = unit * (chosen ? 5 : 4);
          const line = {x1:a.x, y1:a.y, x2:b.x, y2:b.y, vectorEffect:'non-scaling-stroke'};
          return <g key={id} data-scale-span={id} data-scale-kind={kind}>
            <line {...line} stroke="white" strokeOpacity={0.7} strokeWidth={5}/>
            <line {...line} stroke={color} strokeWidth={chosen ? 3 : 2.25}
              strokeDasharray={kind === 'other' ? '8 4' : kind === 'dimension' ? '3 3' : undefined}/>
            {[a, b].map((point, i) => <circle key={i} data-scale-endpoint={`${id}:${i}`} cx={point.x} cy={point.y}
              r={radius} fill={color} stroke="white" strokeWidth={1.5} vectorEffect="non-scaling-stroke"/>)}
            <line {...line} stroke="transparent" strokeWidth={16} role="button" tabIndex={0} aria-pressed={chosen}
              aria-label={`Select ${mark.title}`} style={{cursor:'pointer'}} onClick={() => focus(id)}
              onKeyDown={e => {if (e.key === 'Enter' || e.key === ' ') {e.preventDefault(); focus(id);}}}>
              <title>{mark.title}</title>
            </line>
          </g>;
        })}
        <RoofSvgLabels labels={labels.placed} view={viewport.view} width={viewport.size.width} height={viewport.size.height}
          describe={markTitle} select={focus}/>
      </>}
    </svg>
    <p id={helpId} className="qc-owner-muted">Select a mark to inspect it. Drag to pan, scroll or pinch to zoom, or press Home to fit the page.</p>
    {active && <div aria-live="polite">
      <strong>{active.title}</strong>
      {active.span?.agrees != null && <p>{active.span.agrees ? 'The marked length agrees with the scale printed for this view.' : 'The marked length conflicts with the scale printed for this view.'}</p>}
      <details open={detailed}><summary>Exact endpoints on page {plan.page}</summary>
        {pdf ? <p>PDF points from the bottom left. A ({number(active.a.x)}, {number(plan.height-active.a.y)}), B ({number(active.b.x)}, {number(plan.height-active.b.y)}).</p> :
          <p>Pixels from the top left of the {plan.width} × {plan.height} image. A ({active.a.x}, {active.a.y}), B ({active.b.x}, {active.b.y}).</p>}
        {active.span && <p>{active.span.label} · {number(active.span.pixels)} px marked
          {active.span.expectedPixels !== null && ` · ${number(active.span.expectedPixels)} px expected at the printed scale`}</p>}
      </details>
    </div>}
    {!!evidence?.views.length && <div className="qc-owner-grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,260px),1fr))'}}>
      {evidence.views.map(view => <article className="qc-owner-card" key={view.id} data-scale-view={view.id} style={{padding:14, gap:8, alignContent:'start'}}>
        <strong>{view.label}{view.denominator ? ` · ${ratio(view)}` : ''}</strong>
        <p>{viewExplanation(view, evidence.selectedViewId, !!manual)}</p>
        <div className="qc-owner-actions">{marks.filter(mark => mark.viewId === view.id).map(markButton)}</div>
      </article>)}
    </div>}
  </>;
}
