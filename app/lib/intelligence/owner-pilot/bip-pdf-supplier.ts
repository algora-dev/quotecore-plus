/** Private worker boundary: literal rows only, no cross-line joins or inferred fields. */
import { ensure, record, integer, finite, hash, list } from '../contracts/validation';
import { extractSupplierRows, type SupplierPriceEvidence } from './bip-pricing';
export function parseSupplierPdf(raw: unknown, sourceHash: string): SupplierPriceEvidence {
  const r = record(raw, 'PDF supplier response', [
    'schemaVersion',
    'sourceHash',
    'pageCount',
    'truncated',
    'globalHold',
    'pages',
  ]);
  ensure(
    r.schemaVersion === 1 && hash(r.sourceHash, 'PDF hash') === sourceHash,
    'PDF supplier identity',
  );
  const total = integer(r.pageCount, 'PDF pages', 1, 1000000);
  ensure(r.truncated === total > 20 && typeof r.globalHold === 'boolean', 'PDF coverage');
  let held = 0,
    read = 0;
  const records: { values: string[]; location: (cols: number[]) => string }[] = [];
  const pages = list(r.pages, 'PDF pages', (v, f) => record(v, f, ['page', 'status', 'rows']), 20);
  ensure(pages.length === Math.min(total, 20), 'PDF page coverage');
  for (const [i, p] of pages.entries()) {
    ensure(
      p.page === i + 1 && (p.status === 'literal' || p.status === 'held'),
      'PDF page order/status',
    );
    const rows = list(p.rows, 'PDF rows', (v, f) => record(v, f, ['line', 'text', 'region']), 200);
    if (p.status === 'held') {
      ensure(!rows.length, 'held PDF page rows');
      held++;
      continue;
    }
    ensure(rows.length > 0, 'empty literal page');
    read++;
    let prev = Infinity;
    for (const [j, row] of rows.entries()) {
      ensure(
        row.line === j + 1 &&
          typeof row.text === 'string' &&
          /^[\x20-\x7e]{1,1000}$/.test(row.text),
        'PDF literal row',
      );
      const region = list(row.region, 'PDF row region', (v, f) => finite(v, f, -20000, 20000), 4);
      ensure(
        region.length === 4 && region[0] < region[2] && region[1] < region[3] && region[3] <= prev,
        'PDF region order',
      );
      prev = region[1];
      const values = row.text.split('|');
      ensure(values.length <= 100, 'PDF row columns');
      records.push({
        values,
        location: (cols) =>
          `PDF page ${i + 1}, line ${j + 1}, fields ${cols.map((k) => k + 1).join(', ')}, conservative region [${region.join(', ')}] pt (bottom-left origin)`,
      });
      ensure(records.length <= 200, 'PDF record cap');
    }
  }
  const e = extractSupplierRows(records, sourceHash, true).evidence;
  if (held || r.truncated || r.globalHold) {
    e.incomplete = true;
    e.issues.push('PDF contains held, unprocessed or interactive content; review original.');
  }
  // Multiple pages can carry different price scopes/revisions. Never combine them into a complete rate table.
  if (total !== 1) {
    e.incomplete = true;
    e.issues.push('Multi-page supplier coverage requires manual reconciliation.');
  }
  const { packOnlyHold: _packOnlyHold, ...base } = e; // PDF remains held even when the literal table is complete.
  return {
    ...base,
    pdfCoverage: {
      format: 'pdf',
      pageCount: total,
      pagesRead: read,
      heldPages: held,
      unprocessedPages: total - pages.length,
    },
  };
}
