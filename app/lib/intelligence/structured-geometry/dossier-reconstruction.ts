/** Literal, face-scoped associations only. No OCR, perspective dimensions or global pitch guess. */
import type { Dossier } from './roof-recognition';
import { pdfPlanar, pdfPlaneKey, savePdfPlanes } from './roof-recognition';
import type { PdfPaths, PdfSelection } from './pdf-evidence';
export type Literal = { page: number; line: number; excerpt: string; value: number };
export type FaceAssociation = {
  id: string;
  label: string;
  pitch: number;
  downhill: number;
  anchorVertex: number;
  height: number;
  pitchPage: number;
  heightPage: number;
  directionPage: number;
  referencePage: number | null;
  note: string;
};
export type DossierRoofReceipt = {
  schemaVersion: 1;
  sourceHash: string;
  planPage: number;
  selectionKey: string;
  datum: string;
  assignments: FaceAssociation[];
  at: string;
};
const labelPattern = /^\s*(?:face|group)\s+([A-Za-z0-9_-]{1,30})\b/i;
export function labels(d: Dossier) {
  return [
    ...new Set(
      d.pages.flatMap((p) =>
        p.hits.flatMap((h) => {
          const m = h.excerpt.match(labelPattern);
          return m ? [m[1].toUpperCase()] : [];
        }),
      ),
    ),
  ].sort();
}
export function literalCandidates(d: Dossier, label: string) {
  const pitch: Literal[] = [],
    height: Literal[] = [],
    direction: Literal[] = [],
    anchor: Literal[] = [];
  for (const p of d.pages) {
    if (p.status !== 'text') continue;
    for (const h of p.hits) {
      const m = h.excerpt.match(labelPattern);
      if (
        !m ||
        m[1].toUpperCase() !== label.toUpperCase() ||
        /\b(?:face|group)\s+[A-Za-z0-9_-]+\b/i.test(h.excerpt.slice(m[0].length))
      )
        continue;
      const add = (arr: Literal[], pattern: RegExp, min: number, max: number, offset = 0) => {
        const x = h.excerpt.match(pattern);
        if (x) {
          const value = Number(x[1]) + offset;
          if (Number.isFinite(value) && value >= min && value <= max)
            arr.push({ page: p.page, line: h.line, excerpt: h.excerpt, value });
        }
      };
      add(
        pitch,
        /\broof\s+(?:pitch|slope)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:°|degrees?\b|deg\b)/i,
        0,
        75,
      );
      add(height, /\belevation\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*m\b/i, -10000, 10000);
      add(direction, /\bdownhill\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:°|degrees?\b|deg\b)/i, 0, 360);
      add(anchor, /\bvertex\s+(\d+)\b/i, 0, 299, -1);
    }
  }
  return { pitch, height, direction, anchor };
}
export function uniqueLiteral(rows: Literal[]) {
  return rows.length && new Set(rows.map((r) => r.value)).size === 1 ? rows[0] : null;
}
const obj = (x: unknown) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw Error('Invalid face association');
  return x as Record<string, unknown>;
};
const str = (x: unknown, max: number) => {
  if (typeof x !== 'string' || !x.trim() || x.length > max || /[\u0000-\u001f]/.test(x))
    throw Error('Provide a bounded drawing reference');
  return x.trim();
};
const numeric = (v: unknown, min: number, max: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
    throw Error('Invalid face evidence number');
  return v;
};
export function reconstructFromDossier(
  d: Dossier,
  p: PdfPaths,
  s: PdfSelection,
  raw: unknown,
  now = new Date().toISOString(),
) {
  if (
    d.sourceHash !== p.sourceHash ||
    d.truncated ||
    p.truncated ||
    !d.pages.some((x) => x.page === p.page && x.status === 'text')
  )
    throw Error('Drawing evidence incomplete or stale; reconstruction held');
  const input = obj(raw);
  if (input.confirmed !== true)
    throw Error('Confirm face association, scale, axes and common datum on original drawings');
  const datum = str(input.datum, 100),
    doc = pdfPlanar(p, s);
  if (
    !Array.isArray(input.assignments) ||
    !input.assignments.length ||
    input.assignments.length > doc.faces.length
  )
    throw Error('Choose supported roof faces');
  const page = (x: unknown) => {
    const n = numeric(x, 1, d.pageCount);
    if (!Number.isInteger(n) || !d.pages.some((p) => p.page === n))
      throw Error('Invalid original page reference');
    return n;
  };
  const seen = new Set<string>();
  const assignments = input.assignments.map((raw) => {
    const a = obj(raw),
      id = str(a.id, 100),
      face = doc.faces.find((f) => f.id === id);
    if (!face || seen.has(id)) throw Error('Duplicate or missing roof face');
    seen.add(id);
    const label = str(a.label, 30).toUpperCase();
    if (!/^[A-Z0-9_-]+$/.test(label)) throw Error('Use a face or group label');
    const pitch = numeric(a.pitch, 0, 75),
      downhill = numeric(a.downhill, 0, 360),
      height = numeric(a.height, -10000, 10000),
      anchorVertex = numeric(a.anchorVertex, 0, face.outer.length - 1);
    if (!Number.isInteger(anchorVertex)) throw Error('Invalid anchor vertex');
    const pitchPage = page(a.pitchPage),
      heightPage = page(a.heightPage),
      directionPage = page(a.directionPage),
      referencePage = a.referencePage == null ? null : page(a.referencePage),
      note = str(a.note, 120);
    const c = literalCandidates(d, label);
    // Unique evidence is authoritative for automatic association. Conflicts need explicit manual resolution and matching original page.
    for (const [rows, value, sourcePage] of [
      [c.pitch, pitch, pitchPage],
      [c.height, height, heightPage],
      [c.direction, downhill, directionPage],
      [c.anchor, anchorVertex, heightPage],
    ] as [Literal[], number, number][]) {
      const single = uniqueLiteral(rows);
      if (single && single.value !== value)
        throw Error('Face values conflict with explicit printed evidence');
      if (rows.length && !rows.some((r) => r.page === sourcePage && r.value === value))
        throw Error('Choose the matching printed evidence page/value');
    }
    return {
      id,
      label,
      pitch,
      downhill,
      anchorVertex,
      height,
      pitchPage,
      heightPage,
      directionPage,
      referencePage,
      note,
    };
  });
  const planes = assignments.map((a) => ({
    id: a.id,
    pitch: a.pitch,
    downhill: a.downhill,
    anchorVertex: a.anchorVertex,
    height: a.height,
    reference: `Face/group ${a.label}; plan page ${p.page}; pitch page ${a.pitchPage}; elevation page ${a.heightPage}; direction page ${a.directionPage}; reference page ${a.referencePage ?? 'none'}; datum ${datum}; ${a.note}`,
  }));
  const reconstruction = savePdfPlanes(p, s, planes);
  const receipt: DossierRoofReceipt = {
    schemaVersion: 1,
    sourceHash: p.sourceHash,
    planPage: p.page,
    selectionKey: pdfPlaneKey(p, s),
    datum,
    assignments,
    at: now,
  };
  return { reconstruction, receipt };
}
