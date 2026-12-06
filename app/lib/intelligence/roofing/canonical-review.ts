/** B3.9.1a: one source at a time, read-only candidate projection of existing native engines.
 * Not a replacement takeoff, verified ledger, or commercial authorization. Server only. */
import { digest } from '../policy/approval';
import { analyse, type GeometryDocument, type ModelEdge } from '../structured-geometry/core';
import { reconstruct } from '../structured-geometry/reconstruct';
import { pdfPlanar, pdfPlaneKey } from '../structured-geometry/roof-recognition';
import { restorePlanReview } from '../structured-geometry/roof-plan-review';
import { selectedPdf } from '../structured-geometry/pdf-evidence';
import { measure, scans, type State } from '../owner-pilot/core';
export type RoofSource = 'pdf' | 'model' | 'scan';
export type RoofQuantity = {
  basis:
    | 'projected-area'
    | 'gross-surface'
    | 'modelled-net-surface'
    | 'physical-length'
    | 'projected-length'
    | 'opening-count';
  unit: 'm2' | 'm' | 'each';
  value: number | null;
  features: string[];
};
export type RoofFace = {
  id: string;
  sourceRefs: string[];
  projected: number;
  gross: number | null;
  net: number | null;
  pitch: number | null;
};
export type RoofEdge = {
  id: string;
  kind: string;
  faces: string[];
  projected: number;
  physical: number | null;
};
export type CanonicalRoof = {
  schemaVersion: 1;
  source: RoofSource | 'ledger';
  sourceHash: string;
  locator: string;
  frame: string;
  inputFingerprint: string;
  faces: RoofFace[];
  edges: RoofEdge[];
  quantities: RoofQuantity[];
  findings: string[];
  edgeGroupHeld?: string[];
  edgeGroupQuantities?: Partial<Record<'ridge' | 'hip' | 'valley', RoofQuantity>>;
  repeatabilityTolerance: number;
  absoluteAccuracyVerified: false;
  quantityApproved: false;
  commercialAuthorized: false;
};
const cleanDigest = (v: unknown) => digest(JSON.parse(JSON.stringify(v)));
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export function availableRoofSources(s: State): RoofSource[] {
  return [
    ...(s.pdfEvidence?.selection &&
    s.source?.hash === s.pdfEvidence.document.sourceHash &&
    (s.pdfNativePage ?? s.plan?.page) === s.pdfEvidence.document.page
      ? ['pdf' as const]
      : []),
    ...(s.structured?.document &&
    s.structured.source.hash === s.structured.document.sourceHash &&
    s.structured.source.format === s.structured.document.format
      ? ['model' as const]
      : []),
    ...(s.calibration &&
    s.plan &&
    s.source &&
    scans(s).some((x) => x.sourceHash === s.source!.hash && x.imageHash === s.plan!.hash)
      ? ['scan' as const]
      : []),
  ];
}
export function canonicalRoof(s: State, source: unknown): CanonicalRoof {
  if (
    (source !== 'pdf' && source !== 'model' && source !== 'scan') ||
    !availableRoofSources(s).includes(source)
  )
    throw Error('Choose a current measurement source');
  let sourceHash: string,
    locator: string,
    frame: string,
    binding: unknown,
    faces: RoofFace[] = [],
    edges: RoofEdge[] = [],
    projection: number | null = null,
    gross: number | null = null,
    net: number | null = null;
  const findings = [
    'Roof-cover semantics, complete job scope and independent accuracy require verification.',
    'Physical observations are not purchase quantities. No prices, products or code compliance inferred.',
  ];
  if (source === 'scan') {
    const scan = scans(s).find(
      (x) => x.sourceHash === s.source!.hash && x.imageHash === s.plan!.hash,
    )!;
    const m = measure(scan.geometry, s.calibration!);
    sourceHash = scan.sourceHash;
    locator = `${s.source!.kind === 'image' ? 'Retained plan image' : `PDF page ${s.plan!.page}`}; scan ${scan.requestId}`;
    frame = 'Image pixels, top-left origin; calibrated metres';
    binding = { scan, plan: s.plan, calibration: s.calibration };
    faces = m.faces.map((f, i) => ({
      id: `scan-face-${i + 1}`,
      sourceRefs: [`${locator}: face ${i + 1}`],
      projected: f.plan,
      gross: f.surface,
      net: null,
      pitch: scan.geometry.faces[i].pitch,
    }));
    edges = scan.geometry.edges.map((e, i) => ({
      id: `scan-edge-${i + 1}`,
      kind: e.kind,
      faces: [],
      projected: Math.hypot(e.points[0].x - e.points[1].x, e.points[0].y - e.points[1].y) * m.scale,
      physical: null,
    }));
    projection = m.plan;
    gross = m.surface;
    findings.push(
      'AI interpretation with shared manual calibration; edge lengths are projected only; openings unknown.',
      ...scan.geometry.notes,
    );
  } else {
    let d: GeometryDocument,
      lift: ReturnType<typeof reconstruct> | null = null,
      selectedProjection: number | null = null;
    if (source === 'pdf') {
      const p = s.pdfEvidence!;
      if (p.planReview) {
        if (!s.dossier) throw Error('Drawing-set review unavailable');
        const review = restorePlanReview(p.document, s.dossier, p.planReview);
        if (
          !review.eligible ||
          cleanDigest(review.groups[0].selection) !== cleanDigest(p.selection) ||
          cleanDigest(review.groups[0].reconstruction) !== cleanDigest(p.reconstruction)
        )
          throw Error('Roof measurement review is held or stale');
      }
      sourceHash = p.document.sourceHash;
      locator = `PDF page ${p.document.page}`;
      frame = 'PDF points converted to local metres by selected printed scale';
      binding = {
        document: p.document,
        selection: p.selection,
        reconstruction: p.reconstruction ?? null,
        ...(p.planReview ? { planReview: p.planReview } : {}),
      };
      const sel = selectedPdf(p.document, p.selection);
      selectedProjection = sel.projected;
      if (sel.projected === null) {
        findings.push('Selected PDF paths overlap; aggregate measurements held.');
      }
      // pdfPlanar deliberately rejects overlaps. Keep a held review rather than hiding requirements.
      if (sel.projected === null) return finish();
      d = pdfPlanar(p.document, p.selection);
      if (p.reconstruction)
        lift = reconstruct(d, pdfPlaneKey(p.document, p.selection!), p.reconstruction);
    } else {
      const m = s.structured!;
      d = m.document!;
      sourceHash = d.sourceHash;
      locator = `${m.source.format.toUpperCase()} ${m.source.name}${m.selectedLayer ? ' / ' + m.selectedLayer : ''}`;
      frame = `Local metres, Z up; origin ${d.origin.join(', ')}`;
      binding = {
        document: d,
        layer: m.selectedLayer ?? '',
        reconstruction: m.reconstruction ?? null,
      };
      if (d.basis === 'planar-linework' && m.reconstruction)
        lift = reconstruct(d, m.selectedLayer ?? '', m.reconstruction);
    }
    const original = d,
      r = lift?.metrics ?? analyse(d),
      planar = d.basis === 'planar-linework';
    // Use native metrics; no independently computed takeoff. Inferred planes are conditional.
    const completeLift =
      !!lift &&
      lift.selected === original.faces.length &&
      lift.conditionalSurface !== null &&
      !lift.metrics.issues.includes('Non-manifold or ambiguous shared boundary');
    const originalMetrics = lift ? analyse(original).faces : r.faces;
    faces = originalMetrics.map((f) => {
      const inferred = lift ? r.faces.find((x) => x.id === f.id) : undefined;
      return {
        id: f.id,
        sourceRefs: original.faces.find((x) => x.id === f.id)!.sourceRefs,
        projected: f.grossPlan,
        gross: planar ? (inferred?.grossSurface ?? null) : f.grossSurface,
        net: planar ? null : f.netSurface,
        pitch: planar ? (inferred?.pitch ?? null) : f.pitch,
      };
    });
    const toEdge = (e: ModelEdge, i: number): RoofEdge => ({
      id: `edge-${i + 1}`,
      kind: planar && !lift ? 'uncertain' : e.kind,
      faces: e.faces,
      projected: e.projected,
      physical: planar && !lift ? null : e.physical,
    });
    edges = r.edges.map(toEdge);
    projection = r.totals?.grossPlan ?? (source === 'pdf' ? selectedProjection : null);
    gross = r.totals?.grossSurface ?? (completeLift ? lift!.conditionalSurface : null);
    net = r.totals?.netSurface ?? null;
    if (completeLift && projection === null) projection = sum(r.faces.map((f) => f.grossPlan));
    findings.push(...r.issues);
    if (planar)
      findings.push('Planar source has no independently acquired slopes or confirmed openings.');
    if (lift && !completeLift)
      findings.push(
        'Incomplete or inconsistent plane reconstruction; aggregate sloping area and physical edge requirements held.',
      );
    if (!r.totals && !completeLift) edges = edges.map((e) => ({ ...e, physical: null }));
  }
  return finish();
  function finish(): CanonicalRoof {
    const quantities: RoofQuantity[] = [
      { basis: 'projected-area', unit: 'm2', value: projection, features: faces.map((f) => f.id) },
      { basis: 'gross-surface', unit: 'm2', value: gross, features: faces.map((f) => f.id) },
      { basis: 'modelled-net-surface', unit: 'm2', value: net, features: faces.map((f) => f.id) },
    ];
    return {
      schemaVersion: 1,
      source: source as RoofSource,
      sourceHash,
      locator,
      frame,
      inputFingerprint: cleanDigest({
        schemaVersion: 1,
        source,
        binding,
        scope: s.scope,
        policy: s.policy,
      }),
      faces,
      edges,
      quantities,
      findings: [...new Set(findings)],
      repeatabilityTolerance: s.policy.limitPercent,
      absoluteAccuracyVerified: false,
      quantityApproved: false,
      commercialAuthorized: false,
    };
  }
}
