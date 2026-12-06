/** Roof-plan-first proposals. Exact native XY; no snapping, inferred hidden polygons or commercial writes. */
import { analyse, type GeometryDocument, type Vec, type ModelEdge } from './core';
import { pdfPlanar, pdfPlaneKey, suggestRegions, type Dossier } from './roof-recognition';
import { pdfCandidates, parseSelection, type PdfPaths, type PdfSelection } from './pdf-evidence';
import { reconstruct, type PlaneEvidence, type Reconstruction } from './reconstruct';
import { area, fromRing, intersect, bandRing } from '../../takeoff/offcuts/core/regions';
import { signedArea } from '../../takeoff/offcuts/core/math';
const EPS = 1e-6,
  MAX_SEARCH = 20000;
export type LevelInput = {
  ids: string[];
  pitch: number;
  height: number;
  label: string;
  reference: string;
  eaveHints?: { face: string; edge: number }[];
  pitchOverrides?: { face: string; pitch: number }[];
};
export type PageCheck = { page: number; status: 'agrees' | 'missing' | 'conflict'; note: string };
export type PlanReviewInput = {
  denominator: number;
  reference: string;
  control: { face: string; edge: number; metres: number };
  levels: LevelInput[];
  datum: string;
  checks: PageCheck[];
  unclosedReview?: string;
  styleReview?: string;
  scopeConfirmed: boolean;
};
export type PlanReviewReceipt = {
  schemaVersion: 1;
  sourceHash: string;
  page: number;
  input: PlanReviewInput;
  at: string;
};
const object = (x: unknown) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw Error('Invalid plan review');
  return x as Record<string, unknown>;
};
const text = (x: unknown, max: number) => {
  if (typeof x !== 'string' || !x.trim() || x.length > max || /[\u0000-\u001f]/.test(x))
    throw Error('Provide a bounded original drawing reference');
  return x.trim();
};
const num = (x: unknown, min: number, max: number) => {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max)
    throw Error('Invalid plan review number');
  return x;
};
const integer = (x: unknown, min: number, max: number) => {
  const v = num(x, min, max);
  if (!Number.isInteger(v)) throw Error('Invalid plan review index');
  return v;
};
export function referencePages(d: Dossier, plan: number) {
  return d.pages.filter(
    (p) =>
      p.page !== plan &&
      (p.roles.some((r) => r === 'elevation' || r === 'reference' || r === 'roof-plan') ||
        p.status !== 'text'),
  );
}
/** A single printed pitch/scale on the master plan is a suggestion, not proof of scope. */
export function planSuggestions(p: PdfPaths) {
  const groups = p.topology?.cells.length
    ? (['all', 'solid', 'dashed'] as const).map((sourceGroup) => ({
        sourceGroup,
        paths: p.topology!.cells.filter((c) => c.sourceGroup === sourceGroup),
      }))
    : [{ sourceGroup: 'closed paths', paths: p.paths }];
  return groups.flatMap((g) =>
    suggestRegions({ ...p, paths: g.paths })
      .filter(
        (s) =>
          s.overlapPoints2 <= Math.max(1e-6, s.unionPoints2 * 1e-8) &&
          s.unionPoints2 < p.width * p.height * 0.8,
      )
      .map((s) => ({ ...s, sourceGroup: g.sourceGroup })),
  );
}
export function planDefaults(d: Dossier, page: number) {
  const p = d.pages.find((p) => p.page === page);
  const pitch = [
    ...new Set(p?.hits.filter((h) => h.kind === 'pitch').flatMap((h) => h.degrees) ?? []),
  ];
  const scales = [
    ...new Set(
      p?.hits
        .filter((h) => h.kind === 'scale')
        .flatMap((h) =>
          [...h.excerpt.matchAll(/\b1\s*:\s*(\d{1,5})\b/g)].map((m) => Number(m[1])),
        ) ?? [],
    ),
  ];
  return {
    pitch: p?.status === 'text' && pitch.length === 1 ? pitch[0] : null,
    denominator: p?.status === 'text' && scales.length === 1 ? scales[0] : null,
  };
}
/** Extract only explicit common group/whole-roof evidence; conflicting values are never chosen. */
export function groupDefaults(d: Dossier, label: string) {
  const pitch: number[] = [],
    height: number[] = [],
    pages = new Set<number>();
  for (const p of d.pages) {
    if (p.status !== 'text') continue;
    for (const h of p.hits) {
      const m = h.excerpt.match(/^\s*(?:group\s+([A-Za-z0-9_-]{1,30})\b|(all\s+roofs?)\b)/i);
      if (!m || (m[1] && m[1].toLowerCase() !== label.toLowerCase())) continue;
      const a = h.excerpt.match(
          /\broof\s+(?:pitch|slope)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:°|deg(?:rees?)?\b)/i,
        ),
        b = h.excerpt.match(/\beave\s+(?:height|elevation)\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*m\b/i);
      if (a && Number(a[1]) > 0 && Number(a[1]) <= 75) {
        pitch.push(Number(a[1]));
        pages.add(p.page);
      }
      if (b && Math.abs(Number(b[1])) <= 10000) {
        height.push(Number(b[1]));
        pages.add(p.page);
      }
    }
  }
  const unique = (v: number[]) => (new Set(v).size === 1 ? v[0] : null);
  return { pitch: unique(pitch), height: unique(height), pages: [...pages].sort((a, b) => a - b) };
}
/** All exact noded boundary edges for a face; an eave candidate is a support line
 * with every vertex uphill. Try shared edge continuity, not an arbitrary default direction. */
export function solveCommonEaves(
  doc: GeometryDocument,
  layer: string,
  pitch: number,
  height: number,
  reference: string,
  hints: LevelInput['eaveHints'] = [],
  overrides: LevelInput['pitchOverrides'] = [],
) {
  const plan = analyse(doc);
  const shared = plan.edges.filter((e) => e.faces.length === 2);
  if (
    plan.issues.includes('Non-manifold or ambiguous shared boundary') ||
    doc.faces.some((f) => f.holes.length)
  )
    return { reconstruction: null, reason: 'Nested or non-manifold plan' };
  const options = doc.faces
    .map((f) => {
      const sign = Math.sign(signedArea(f.outer.map(([x, y]) => ({ x, y }))));
      const candidates: PlaneEvidence[] = [];
      const hint = hints.find((h) => h.face === f.id);
      const facePitch = overrides.find((h) => h.face === f.id)?.pitch ?? pitch;
      for (let i = 0; i < f.outer.length; i++) {
        if (hint && hint.edge !== i) continue;
        const a = f.outer[i],
          b = f.outer[(i + 1) % f.outer.length];
        const dx = b[0] - a[0],
          dy = b[1] - a[1],
          length = Math.hypot(dx, dy);
        if (length < EPS) continue;
        // A full face side must be outside, not partly shared with another cell.
        const boundary = plan.edges.filter(
          (e) =>
            e.faces.length === 1 &&
            e.faces[0] === f.id &&
            [e.a, e.b].every(
              (v) =>
                Math.abs((v[0] - a[0]) * dy - (v[1] - a[1]) * dx) / length < EPS &&
                ((v[0] - a[0]) * dx + (v[1] - a[1]) * dy) / length >= -EPS &&
                ((v[0] - a[0]) * dx + (v[1] - a[1]) * dy) / length <= length + EPS,
            ),
        );
        if (Math.abs(boundary.reduce((s, e) => s + e.projected, 0) - length) > EPS) continue;
        const ux = (sign * dy) / length,
          uy = (-sign * dx) / length;
        if (f.outer.some((v) => ux * (v[0] - a[0]) + uy * (v[1] - a[1]) > EPS)) continue;
        const downhill = ((Math.atan2(uy, ux) * 180) / Math.PI + 360) % 360;
        const c = { id: f.id, pitch: facePitch, downhill, anchorVertex: i, height, reference };
        if (
          !candidates.some(
            (p) =>
              Math.abs(Math.sin(((p.downhill - c.downhill) * Math.PI) / 360)) < 1e-8 &&
              Math.abs(z(doc, p, a) - height) < EPS,
          )
        )
          candidates.push(c);
      }
      return { id: f.id, candidates };
    })
    .sort((a, b) => a.candidates.length - b.candidates.length || a.id.localeCompare(b.id));
  if (options.some((o) => !o.candidates.length))
    return {
      reconstruction: null,
      reason:
        'One or more faces have no supported common-eave boundary; use face-specific evidence',
    };
  const solutions: PlaneEvidence[][] = [];
  let steps = 0;
  const assigned = new Map<string, PlaneEvidence>();
  const fit = (a: PlaneEvidence, b: PlaneEvidence, e: ModelEdge) =>
    Math.abs(z(doc, a, e.a) - z(doc, b, e.a)) <= EPS &&
    Math.abs(z(doc, a, e.b) - z(doc, b, e.b)) <= EPS &&
    (Math.abs(a.pitch - b.pitch) > 1e-8 ||
      Math.abs(Math.sin(((a.downhill - b.downhill) * Math.PI) / 360)) > 1e-8);
  function visit(i: number) {
    if (solutions.length > 1 || ++steps > MAX_SEARCH) return;
    if (i === options.length) {
      solutions.push([...assigned.values()]);
      return;
    }
    const o = options[i];
    for (const c of o.candidates) {
      if (
        shared
          .filter((e) => e.faces.includes(c.id))
          .every((e) => {
            const other = assigned.get(e.faces.find((id) => id !== c.id)!);
            return !other || fit(c, other, e);
          })
      ) {
        assigned.set(c.id, c);
        visit(i + 1);
        assigned.delete(c.id);
      }
    }
  }
  // A flat roof has no unique downhill direction; do not label it pitched.
  if (pitch <= 0)
    return {
      reconstruction: null,
      reason: 'Flat or zero pitch requires explicit drainage and boundary review',
    };
  visit(0);
  if (steps > MAX_SEARCH || solutions.length !== 1)
    return {
      reconstruction: null,
      reason:
        steps > MAX_SEARCH
          ? 'Topology search budget exceeded'
          : solutions.length
            ? 'Several roof arrangements fit the plan; review eave/barge scope'
            : 'Common pitch/eave arrangement conflicts with internal lines',
    };
  const order = doc.faces.map((f) => solutions[0].find((p) => p.id === f.id)!);
  const reconstruction: Reconstruction = { sourceHash: doc.sourceHash, layer, planes: order };
  const result = reconstruct(doc, layer, reconstruction);
  if (
    result.conditionalSurface === null ||
    result.gaps.length ||
    result.metrics.issues.includes('Non-manifold or ambiguous shared boundary')
  )
    return { reconstruction: null, reason: 'Native continuity/overlap check held' };
  return { reconstruction, reason: null };
}
function z(doc: GeometryDocument, p: PlaneEvidence, v: Vec) {
  const a = doc.faces.find((f) => f.id === p.id)!.outer[p.anchorVertex],
    r = (p.downhill * Math.PI) / 180;
  return (
    p.height -
    Math.tan((p.pitch * Math.PI) / 180) *
      (Math.cos(r) * (v[0] - a[0]) + Math.sin(r) * (v[1] - a[1]))
  );
}
export function parsePlanReview(p: PdfPaths, d: Dossier, raw: unknown): PlanReviewInput {
  if (
    p.sourceHash !== d.sourceHash ||
    d.truncated ||
    p.truncated ||
    !d.pages.some((x) => x.page === p.page)
  )
    throw Error('Current complete master roof plan evidence required');
  const r = object(raw),
    denominator = num(r.denominator, 1, 100000),
    reference = text(r.reference, 160),
    datum = text(r.datum, 160),
    c = object(r.control),
    face = text(c.face, 100),
    path = pdfCandidates(p).find((x) => x.id === face);
  if (!path) throw Error('Unknown calibration boundary');
  const edge = integer(c.edge, 0, path.ring.length - 1),
    metres = num(c.metres, 0.01, 10000);
  const a = path.ring[edge],
    b = path.ring[(edge + 1) % path.ring.length],
    scaled = (Math.hypot(b[0] - a[0], b[1] - a[1]) * denominator * 0.0254) / 72;
  if (Math.abs(scaled - metres) > Math.max(0.001, metres * 0.005))
    throw Error(
      'Printed dimension disagrees with scale (0.5% / 1 mm tolerance); correct scale, not geometry',
    );
  if (!Array.isArray(r.levels) || !r.levels.length || r.levels.length > 8)
    throw Error('Choose one to eight explicitly drawn roof groups');
  const seen = new Set<string>();
  const levels = r.levels.map((v) => {
    const l = object(v),
      s = parseSelection(p, { ids: l.ids, denominator, reference });
    for (const id of s.ids) {
      if (seen.has(id)) throw Error('A source cell cannot be used twice');
      seen.add(id);
    }
    const optionalRows = (x: unknown, key: 'edge' | 'pitch') => {
      if (x === undefined) return [];
      if (!Array.isArray(x) || x.length > s.ids.length) throw Error('Invalid face exceptions');
      const used = new Set<string>();
      return x.map((v) => {
        const q = object(v),
          face = text(q.face, 100);
        if (!s.ids.includes(face) || used.has(face))
          throw Error('Unknown or duplicate face exception');
        used.add(face);
        return {
          face,
          value:
            key === 'edge'
              ? integer(q.edge, 0, pdfCandidates(p).find((c) => c.id === face)!.ring.length - 1)
              : num(q.pitch, 0.01, 75),
        };
      });
    };
    const eaveHints = optionalRows(l.eaveHints, 'edge').map((x) => ({
        face: x.face,
        edge: x.value,
      })),
      pitchOverrides = optionalRows(l.pitchOverrides, 'pitch').map((x) => ({
        face: x.face,
        pitch: x.value,
      }));
    return {
      ids: s.ids,
      pitch: num(l.pitch, 0.01, 75),
      height: num(l.height, -10000, 10000),
      label: text(l.label, 60),
      reference: text(l.reference, 160),
      eaveHints,
      pitchOverrides,
    };
  });
  if (new Set(levels.map((l) => l.label.toLowerCase())).size !== levels.length)
    throw Error('Roof group labels must be distinct');
  if (seen.size > 40 || !seen.has(face)) throw Error('Roof selection or calibration scope invalid');
  if (!Array.isArray(r.checks) || r.checks.length > 60) throw Error('Invalid reference review');
  const checked = new Set<number>();
  const checks = r.checks.map((v) => {
    const q = object(v),
      page = integer(q.page, 1, d.pageCount);
    if (
      page === p.page ||
      !d.pages.some((p) => p.page === page) ||
      checked.has(page) ||
      (q.status !== 'agrees' && q.status !== 'missing' && q.status !== 'conflict')
    )
      throw Error('Invalid drawing page finding');
    checked.add(page);
    return { page, status: q.status, note: text(q.note, 200) } as PageCheck;
  });
  return {
    denominator,
    reference,
    control: { face, edge, metres },
    levels,
    datum,
    checks,
    ...(r.unclosedReview === undefined || r.unclosedReview === ''
      ? {}
      : { unclosedReview: text(r.unclosedReview, 300) }),
    ...(r.styleReview === undefined || r.styleReview === ''
      ? {}
      : { styleReview: text(r.styleReview, 300) }),
    scopeConfirmed: r.scopeConfirmed === true,
  };
}
export function reviewRoofPlan(p: PdfPaths, d: Dossier, raw: unknown) {
  const input = parsePlanReview(p, d, raw),
    findings: string[] = [];
  const groups = input.levels.map((l, i) => {
    const selection: PdfSelection = {
      ids: l.ids,
      denominator: input.denominator,
      reference: input.reference,
    };
    const plan = pdfPlanar(p, selection),
      layer = pdfPlaneKey(p, selection);
    const ref = `Master plan page ${p.page}; ${l.reference}; datum ${input.datum}`;
    const solved = solveCommonEaves(
      plan,
      layer,
      l.pitch,
      l.height,
      ref,
      l.eaveHints,
      l.pitchOverrides,
    );
    const result = solved.reconstruction ? reconstruct(plan, layer, solved.reconstruction) : null;
    if (!result) findings.push(`${l.label}: ${solved.reason}`);
    return {
      id: `level-${i + 1}`,
      label: l.label,
      selection,
      plan,
      reconstruction: solved.reconstruction,
      result,
    };
  });
  const modelFaces = groups.flatMap((g) =>
    (g.result?.document.faces ?? []).map((f) => ({
      ...f,
      id: groups.length === 1 ? f.id : `${g.id}:${f.id}`,
    })),
  );
  const document: GeometryDocument = {
    ...groups[0].plan,
    basis: 'inferred-planes',
    faces: modelFaces,
    issues: [
      'Measurement review candidate; inferred planes, scope and commercial approval not established',
    ],
  };
  const overlaps: {
    a: string;
    b: string;
    projected: number;
    gap: number | null;
    state: 'separated' | 'conflict' | 'unknown';
  }[] = [];
  for (let i = 0; i < groups.length; i++)
    for (let j = i + 1; j < groups.length; j++) {
      const a = groups[i],
        b = groups[j];
      for (const fa of a.plan.faces)
        for (const fb of b.plan.faces) {
          const region = intersect(
            fromRing(fa.outer.map(([x, y]) => ({ x, y }))),
            fromRing(fb.outer.map(([x, y]) => ({ x, y }))),
          );
          const projected = area(region);
          if (projected <= 1e-7) continue;
          const pa = a.reconstruction?.planes.find((p) => p.id === fa.id),
            pb = b.reconstruction?.planes.find((p) => p.id === fb.id);
          let gap: null | number = null,
            state: 'separated' | 'conflict' | 'unknown' = 'unknown';
          if (pa && pb) {
            const diffs = region
              .flatMap(bandRing)
              .map((v) => z(a.plan, pa, [v.x, v.y, 0]) - z(b.plan, pb, [v.x, v.y, 0]));
            const lo = Math.min(...diffs),
              hi = Math.max(...diffs);
            if (lo > EPS || hi < -EPS) {
              gap = Math.min(Math.abs(lo), Math.abs(hi));
              state = 'separated';
            } else state = 'conflict';
          }
          overlaps.push({
            a: `${a.label}: ${fa.id}`,
            b: `${b.label}: ${fb.id}`,
            projected,
            gap,
            state,
          });
        }
    }
  if (groups.length > 1)
    findings.push(
      'Multiple roof groups: inspect each level; aggregate/native cost handoff held until independently reconciled. No concealed extension inferred.',
    );
  if (overlaps.some((o) => o.state !== 'separated'))
    findings.push('Overlapping faces intersect or lack sufficient height evidence.');
  if (overlaps.some((o) => o.state === 'separated'))
    findings.push(
      'Vertically separated overlap is possible; visible cover vs concealed extent and flashing scope still require review.',
    );
  // Explicit printed group or whole-roof observations are compared automatically. No perspective fitting.
  const literalChecks: {
    page: number;
    line: number;
    excerpt: string;
    status: 'agrees' | 'missing' | 'conflict' | 'unknown';
  }[] = [];
  for (const pg of d.pages) {
    if (pg.status !== 'text') continue;
    const seen = new Set<number>();
    for (const h of pg.hits) {
      if (seen.has(h.line)) continue;
      seen.add(h.line);
      const scope = h.excerpt.match(/^\s*(?:group\s+([A-Za-z0-9_-]{1,30})\b|(all\s+roofs?)\b)/i);
      if (!scope) continue;
      const match = scope[1]
        ? input.levels
            .map((l, i) => (l.label.toLowerCase() === scope[1].toLowerCase() ? i : -1))
            .filter((i) => i >= 0)
        : input.levels.map((_, i) => i);
      const pitch = h.excerpt.match(
        /\broof\s+(?:pitch|slope)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:°|deg(?:rees?)?\b)/i,
      );
      const height = h.excerpt.match(
        /\b(eave|ridge)\s+(?:height|elevation)\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*m\b/i,
      );
      if (!pitch && !height) continue;
      let status: 'agrees' | 'missing' | 'conflict' | 'unknown' = 'agrees';
      if (!match.length) status = 'missing';
      else if (match.some((i) => !groups[i].result)) status = 'unknown';
      else
        for (const i of match) {
          const l = input.levels[i],
            g = groups[i];
          if (
            pitch &&
            g.result!.metrics.faces.some((f) => Math.abs(f.pitch - Number(pitch[1])) > 1e-6)
          )
            status = 'conflict';
          if (height) {
            const actual =
              height[1].toLowerCase() === 'eave'
                ? l.height
                : Math.max(...g.result!.document.faces.flatMap((f) => f.outer.map((v) => v[2])));
            if (Math.abs(actual - Number(height[2])) > 0.005) status = 'conflict';
          }
        }
      literalChecks.push({ page: pg.page, line: h.line, excerpt: h.excerpt, status });
      if (status !== 'agrees')
        findings.push(
          `Page ${pg.page}, line ${h.line}: explicit roof-group evidence ${status}; inspect original drawing.`,
        );
    }
  }
  const relevant = referencePages(d, p.page);
  for (const x of d.pages.filter(
    (x) => relevant.some((r) => r.page === x.page) || input.checks.some((c) => c.page === x.page),
  )) {
    const check = input.checks.find((c) => c.page === x.page);
    if (!check || check.status !== 'agrees')
      findings.push(
        `Page ${x.page}: ${check ? check.status : 'not cross-checked'} — verify additional roofs, heights, openings and overhangs.`,
      );
  }
  const defaults = planDefaults(d, p.page);
  if (
    defaults.pitch !== null &&
    groups.length === 1 &&
    !input.levels[0].pitchOverrides?.length &&
    Math.abs(defaults.pitch - input.levels[0].pitch) > 1e-8
  )
    findings.push(
      'Selected common pitch differs from the unique master-plan printed pitch; resolve source conflict in manual face review.',
    );
  if (
    groups.length === 1 &&
    p.topology?.cells.some((c) => c.sourceGroup === 'solid') &&
    p.topology.cells.some((c) => c.sourceGroup === 'dashed') &&
    !input.styleReview
  )
    findings.push(
      'Solid and dashed closed candidate sets exist: distinguish separate roof levels or record why the alternative lines are not roof scope.',
    );
  if (p.topology?.unclosed && !input.unclosedReview)
    findings.push(
      'Unclosed source lines remain. Inspect the original overlay and record why these do not add roof scope.',
    );
  if (
    p.topology?.held ||
    input.levels.some((l) =>
      l.ids.some((id) => pdfCandidates(p).find((c) => c.id === id)?.appearanceUnresolved),
    )
  )
    findings.push(
      'Native linework has omitted, open or nested geometry; review missing scope before native handoff.',
    );
  if (!input.scopeConfirmed)
    findings.push('Outline, eave scope, openings and drawing references not confirmed.');
  const eligible = groups.length === 1 && !!groups[0].result && findings.length === 0;
  return {
    input,
    groups,
    document,
    overlaps,
    findings,
    eligible,
    literalChecks,
    referencePages: relevant.map((x) => x.page),
    commercialAuthorized: false as const,
  };
}
export function restorePlanReview(p: PdfPaths, d: Dossier, receipt: PlanReviewReceipt) {
  if (receipt.schemaVersion !== 1 || receipt.sourceHash !== p.sourceHash || receipt.page !== p.page)
    throw Error('Stale roof plan review');
  return reviewRoofPlan(p, d, receipt.input);
}
