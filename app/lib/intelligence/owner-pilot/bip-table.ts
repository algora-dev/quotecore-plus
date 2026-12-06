/** Bounded historical CSV evidence, not a pricing importer. Exact explicit area headings only.
 * No formula evaluation, locale inference, semantic guessing or automated rule activation. */
import { ensure, hash } from '../contracts/validation';
export const BIP_CSV_MAX = 1024 * 1024;
export type TableAreaCandidate = { location: string; physicalM2: number; materialM2: number };
export type BipTableEvidence = {
  sourceHash: string;
  recordsRead: number;
  candidates: TableAreaCandidate[];
  issues: string[];
  incomplete: boolean;
};
export function csvText(bytes: Buffer) {
  ensure(bytes.length > 0 && bytes.length <= BIP_CSV_MAX, 'CSV size limit');
  const s = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  ensure(
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s),
    'CSV text contains binary or control data',
  );
  return s;
}
/** RFC-style comma records, including escaped quotes and multiline fields. Reject ambiguous
 * dialects and invalid quoted fields. Keep exact logical record/column numbers. */
export function csvRecords(s: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    mode: 'plain' | 'quoted' | 'closed' = 'plain';
  const push = () => {
    ensure(row.length < 100, 'CSV column limit');
    row.push(field);
    field = '';
    mode = 'plain';
  };
  const end = () => {
    push();
    ensure(rows.length < 1000, 'CSV record limit');
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (mode === 'quoted') {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else mode = 'closed';
      } else field += c;
    } else if (c === ',') {
      push();
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      end();
    } else if (c === '"') {
      ensure(mode === 'plain' && field === '', 'CSV unexpected quote');
      mode = 'quoted';
    } else {
      ensure(mode !== 'closed', 'CSV characters after quoted field');
      field += c;
    }
    ensure(field.length <= 4000, 'CSV field limit');
  }
  ensure(mode !== 'quoted', 'CSV unterminated quoted field');
  if (field || row.length || mode === 'closed') end();
  return rows;
}
const heading = (s: string) => s.toLowerCase().trim().replace(/²/g, '2').replace(/\s+/g, ' ');
const PHYSICAL = new Set([
  'physical roof area (m2)',
  'physical roof (m2)',
  'measured roof area (m2)',
]);
const MATERIAL = new Set([
  'estimated material area (m2)',
  'estimated material (m2)',
  'material allowance area (m2)',
]);
const num = (s: string) => (/^\d+(?:\.\d{1,6})?$/.test(s.trim()) ? Number(s.trim()) : NaN);
export function extractCsvAreaEvidence(bytes: Buffer, sourceHash: string): BipTableEvidence {
  hash(sourceHash, 'CSV source hash');
  const rows = csvRecords(csvText(bytes));
  const issues: string[] = [],
    candidates: TableAreaCandidate[] = [];
  const headers = rows
    .map((r, i) => ({
      i,
      p: r
        .map(heading)
        .map((x, k) => (PHYSICAL.has(x) ? k : -1))
        .filter((k) => k >= 0),
      m: r
        .map(heading)
        .map((x, k) => (MATERIAL.has(x) ? k : -1))
        .filter((k) => k >= 0),
    }))
    .filter((r) => r.p.length && r.m.length);
  if (headers.length !== 1 || headers[0].p.length !== 1 || headers[0].m.length !== 1) {
    issues.push(
      'No unique table with explicit physical and estimated material square-metre headings. Review original manually.',
    );
    return { sourceHash, recordsRead: rows.length, candidates, issues, incomplete: true };
  }
  const h = headers[0],
    p = h.p[0],
    m = h.m[0];
  let invalid = 0,
    overflow = false;
  for (let i = h.i + 1; i < rows.length; i++) {
    const r = rows[i],
      a = r[p] ?? '',
      b = r[m] ?? '';
    if (!a.trim() && !b.trim()) continue;
    const physicalM2 = num(a),
      materialM2 = num(b);
    if (
      !(
        physicalM2 >= 0.01 &&
        physicalM2 <= 1e7 &&
        materialM2 >= physicalM2 &&
        materialM2 <= physicalM2 * 2
      )
    ) {
      invalid++;
      continue;
    }
    if (candidates.length >= 12) {
      overflow = true;
      continue;
    }
    candidates.push({
      location: `CSV record ${i + 1}, columns ${p + 1} and ${m + 1}`,
      physicalM2,
      materialM2,
    });
  }
  if (invalid)
    issues.push(
      `${invalid} rows contain incomplete or unsupported area values; no values inferred.`,
    );
  if (overflow) issues.push('More than 12 candidate rows; review original for remaining scope.');
  if (!candidates.length) issues.push('No supported area pairs found.');
  return {
    sourceHash,
    recordsRead: rows.length,
    candidates,
    issues,
    incomplete: invalid > 0 || overflow || !candidates.length,
  };
}
