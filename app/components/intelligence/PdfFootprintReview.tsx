'use client';

import type {ReactNode} from 'react';
import type {Plan, Point} from '@/app/lib/intelligence/owner-pilot/core';
import type {PdfPaths, XY} from '@/app/lib/intelligence/structured-geometry/pdf-evidence';
import {pdfFootprintQuantities} from '@/app/lib/intelligence/structured-geometry/pdf-footprint';

export type FootprintPage = PdfPaths & {footprintProposal: NonNullable<PdfPaths['footprintProposal']>};
const fmt = (n: number) => n.toLocaleString(undefined, {maximumFractionDigits: 2});

/** The worker has already normalised the original page rotation. Only flip
 * the PDF y axis, then scale to a matching retained raster when available. */
export function footprintOverlay(page: FootprintPage, plan?: Plan) {
  const proposal = page.footprintProposal;
  const frame = plan?.renderFrame;
  if (plan && (!frame || frame.sourceHash !== page.sourceHash || plan.page !== page.page ||
    frame.page !== page.page || frame.rotation !== proposal.sourceRotation ||
    Math.abs(frame.width - page.width) > 1e-5 || Math.abs(frame.height - page.height) > 1e-5 ||
    Math.abs(plan.width / plan.height - page.width / page.height) > 0.003)) return null;
  const width = plan?.width ?? page.width, height = plan?.height ?? page.height;
  const project = ([x, y]: XY): Point => ({x: x / page.width * width, y: (page.height - y) / page.height * height});
  const {scaleBar, full, addition} = proposal;
  return {
    full: full.ring.map(project), addition: addition.ring.map(project),
    bar: {a: project(scaleBar.a), b: project(scaleBar.b), metres: scaleBar.metres, denominator: scaleBar.denominator},
  };
}
export type FootprintOverlay = NonNullable<ReturnType<typeof footprintOverlay>>;

/** A sub-span of the printed bar is still the same source of evidence. */
export function usesPrintedBar(points: Point[], bar?: {a: Point; b: Point} | null) {
  if (!bar || points.length !== 2) return false;
  const {a, b} = bar;
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  const tolerance = Math.max(3, length * 0.04);
  return points.every(point => {
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (length * length)));
    return Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t) <= tolerance;
  });
}

/** This comparison is never a candidate roof, transferable quantity or sum
 * with an earlier image trace. Its only conversion is the printed PDF bar. */
export function PdfFootprintReview({page, actions, children}: {
  page: FootprintPage;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const proposal = page.footprintProposal;
  const {fullAreaM2, additionAreaM2, retainedAreaM2} = pdfFootprintQuantities(proposal);
  const {scaleBar, scaleRestriction, pitchEvidence = []} = proposal;
  const pitches = [...new Set(pitchEvidence.map(item => item.degrees))];
  return <section className="qc-owner-card" aria-label="Conditional PDF roof footprint">
    <div className="qc-owner-head">
      <h3>Proposed roof footprint · Page {page.page}</h3>
      <span className="qc-intel-pill" data-tone="warning">Conditional · plan area only</span>
    </div>
    <div className="qc-intel-kpi-strip">
      <div className="qc-intel-kpi" data-footprint-area="full"><strong>{fmt(fullAreaM2)} m²</strong><span>Full proposed footprint</span></div>
      <div className="qc-intel-kpi" data-footprint-area="retained"><strong>{fmt(retainedAreaM2)} m²</strong><span>Retained roof</span></div>
      <div className="qc-intel-kpi" data-footprint-area="addition"><strong>{fmt(additionAreaM2)} m²</strong><span>New addition</span></div>
    </div>
    <p>The full footprint includes the retained roof and the addition. These plan areas use the {fmt(scaleBar.metres)} m bar at 1:{fmt(scaleBar.denominator)}. Keep them separate from any scanned faces.</p>
    {scaleRestriction && <p className="qc-owner-warning"><strong>Scale restricted.</strong> {scaleRestriction} Check an independent real dimension before using measurements.</p>}
    <p><strong>Sloping area held.</strong> {pitches.length > 1
      ? `The drawings show ${pitches.map(pitch => fmt(pitch) + '°').join(' and ')}. Confirm the pitch of each roof face.`
      : 'Confirm each roof face and its pitch.'} These areas stay out of estimates and orders.</p>
    {!!pitchEvidence.length && <details><summary>Pitch evidence</summary>
      {pitchEvidence.map((item, i) => <p key={i}>Page {item.page} · {fmt(item.degrees)}° · {item.label}</p>)}
    </details>}
    {actions && <div className="qc-owner-actions">{actions}</div>}
    {children}
  </section>;
}
