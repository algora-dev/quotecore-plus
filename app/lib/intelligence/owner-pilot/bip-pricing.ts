/** Account-private supplier evidence. No price, tax, currency or product inference; no native writes. */
import { hash, ensure } from '../contracts/validation';
import { csvText, csvRecords } from './bip-table';
import type { BipState } from './bip';
export type SupplierPriceCandidate = {
  location: string;
  sku: string;
  product: string;
  unit: string;
  rate: string;
  currency: string;
  tax: 'exclusive' | 'inclusive';
  validFrom: string;
  validUntil: string;
  pack?: { quantity: string; unit: string };
};
export type SupplierPriceEvidence = {
  sourceHash: string;
  recordsRead: number;
  candidates: SupplierPriceCandidate[];
  issues: string[];
  incomplete: boolean;
  packOnlyHold?: true;
  pdfCoverage?: {
    format: 'pdf';
    pageCount: number;
    pagesRead: number;
    heldPages: number;
    unprocessedPages: number;
  };
  coverage?: {
    format: 'xlsx';
    worksheets: number;
    cellsRead: number;
    formulaCells: number;
    heldRows: number;
  };
};
const headings = [
  'sku',
  'product',
  'unit',
  'supplier price',
  'currency',
  'tax treatment',
  'valid from',
  'valid until',
] as const;
const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');
const currencies = new Set(Intl.supportedValuesOf('currency'));
// Shared literal gate only. Native rulebook remains authoritative for conversion and classification.
const explicitUnits = new Set([
  'm2',
  'm²',
  'm^2',
  'sqm',
  'squaremetre',
  'squaremeter',
  'ft2',
  'ft²',
  'ft^2',
  'sqft',
  'squarefeet',
  'roofingsquare',
  'm',
  'lm',
  'linm',
  'linealm',
  'metre',
  'meter',
  'linearmetre',
  'ft',
  'feet',
  'linft',
  'linearfeet',
  'ea',
  'each',
  'piece',
  'pcs',
  'pc',
  'item',
  'no',
  'unit',
]);
export const supportedSupplierPurchaseUnit = (unit: string) =>
  explicitUnits.has(unit.toLowerCase().trim().replace(/\s+/g, ''));
const date = (x: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) &&
  new Date(x).toISOString().slice(0, 10) === x;
const literal = (x: string, max: number) =>
  x.length > 0 && x.length <= max && !/^[=+\-@]/.test(x) && !/[\r\n\t]/.test(x);
export function extractSupplierCsv(bytes: Buffer, sourceHash: string): SupplierPriceEvidence {
  return extractSupplierRows(
    csvRecords(csvText(bytes)).map((values, i) => ({
      values,
      location: (cols) => `CSV record ${i + 1}, columns ${cols.map((k) => k + 1).join(', ')}`,
    })),
    sourceHash,
    true,
  ).evidence;
}
export function extractSupplierRows(
  records: readonly { values: string[]; location: (cols: number[]) => string }[],
  sourceHash: string,
  strictCoverage = false,
) {
  hash(sourceHash, 'supplier source hash');
  const rows = records.map((r) => r.values),
    issues: string[] = [],
    candidates: SupplierPriceCandidate[] = [];
  const headers = rows
    .map((row, i) => ({
      i,
      keys: headings.map((h) => row.map(norm).flatMap((v, k) => (v === h ? [k] : []))),
    }))
    .filter((h) => h.keys.every((k) => k.length > 0));
  const result = (
    incomplete: boolean,
    packOnlyHold = false,
  ): { headerCount: number; evidence: SupplierPriceEvidence } => ({
    headerCount: headers.length,
    evidence: {
      sourceHash,
      recordsRead: rows.length,
      candidates,
      issues,
      incomplete,
      ...(packOnlyHold ? { packOnlyHold: true as const } : {}),
    },
  });
  if (headers.length !== 1 || headers[0].keys.some((k) => k.length !== 1)) {
    issues.push(
      'No unique table with all eight explicit supplier price headings. Review the original; no rates inferred.',
    );
    return result(true);
  }
  const h = headers[0];
  const packKeys = ['pack quantity', 'pack unit'].map((name) =>
    rows[h.i].map(norm).flatMap((v, k) => (v === name ? [k] : [])),
  );
  const explicitPack = packKeys.every((k) => k.length === 1),
    partialPack = packKeys.some((k) => k.length > 0) && !explicitPack;
  const cols = [...h.keys, ...(explicitPack ? packKeys : [])].map((k) => k[0]);
  const used = new Set(cols);
  if (explicitPack)
    issues.push(
      'Explicit pack metadata retained for review; native rate/draft activation remains held.',
    );
  if (partialPack)
    issues.push('Pack headings are incomplete or ambiguous; no pack quantity or unit inferred.');
  const extra = (row: string[]) => row.some((v, i) => v.trim() && !used.has(i));
  const outside =
    strictCoverage &&
    (rows.slice(0, h.i).some((r) => r.some((v) => v.trim())) || rows.slice(h.i).some(extra));
  if (outside)
    issues.push(
      'Non-empty cells outside the explicit supplier table require review; pack or other metadata is not inferred.',
    );
  let invalid = 0,
    overflow = false;
  for (let i = h.i + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row.some((v) => v.trim())) continue;
    const [sku, product, unit, rate, currency, tax, validFrom, validUntil] = h.keys.map((k) =>
      (row[k[0]] ?? '').trim(),
    );
    if (
      !literal(sku, 100) ||
      !literal(product, 200) ||
      !literal(unit, 40) ||
      !/^\d{1,9}(?:\.\d{1,4})?$/.test(rate) ||
      Number(rate) <= 0 ||
      !currencies.has(currency) ||
      !(tax === 'exclusive' || tax === 'inclusive') ||
      !date(validFrom) ||
      !date(validUntil) ||
      validUntil < validFrom
    ) {
      invalid++;
      continue;
    }
    let pack: SupplierPriceCandidate['pack'];
    if (explicitPack) {
      const [quantity, packUnit] = packKeys.map((k) => (row[k[0]] ?? '').trim());
      if (
        !/^\d{1,9}(?:\.\d{1,4})?$/.test(quantity) ||
        Number(quantity) <= 0 ||
        !literal(packUnit, 40)
      ) {
        invalid++;
        continue;
      }
      pack = { quantity, unit: packUnit };
    }
    if (candidates.length >= 30) {
      overflow = true;
      continue;
    }
    candidates.push({
      location: records[i].location(cols),
      sku,
      product,
      unit,
      rate,
      currency,
      tax,
      validFrom,
      validUntil,
      ...(pack ? { pack } : {}),
    });
  }
  if (invalid)
    issues.push(
      `${invalid} unsupported or incomplete rows; review original. No missing values inferred.`,
    );
  if (overflow) issues.push('More than 30 candidates; remaining rows require review.');
  if (!candidates.length) issues.push('No supported supplier price rows found.');
  const coverageGap = !!invalid || overflow || !candidates.length || outside || partialPack;
  return result(coverageGap || explicitPack, explicitPack && !coverageGap && strictCoverage);
}
/** Dated review of literal evidence only. Labels are not verified supplier IDs;
 * even non-overlapping versions retain the existing duplicate hold. */
export function supplierFindings(s: BipState, asOf: string) {
  ensure(date(asOf), 'supplier comparison date');
  const documents = s.jobs
    .filter((j) => j.purpose === 'pricing' && !j.heldOut)
    .flatMap((j) =>
      j.documents
        .filter((d) => d.status === 'registered' && !d.withdrawnAt && !d.deletion)
        .map((d) => ({ j, d })),
    );
  const candidates = documents
    .filter(({ d }) => d.pricingAnalysis?.sourceHash === d.hash)
    .flatMap(({ j, d }) =>
      (d.pricingAnalysis?.candidates ?? []).map((c, index) => ({
        ...c,
        supplier: j.label,
        jobId: j.id,
        documentId: d.id,
        sourceHash: d.hash,
        index,
        revisionLabel: d.revisionLabel,
        documentDate: d.documentDate,
        confirmed: d.confirmedPrices?.includes(index) ?? false,
        coverageHeld:
          !!d.pricingAnalysis?.incomplete || !!d.pricingAnalysis?.pdfCoverage || !!c.pack,
      })),
    );
  type Candidate = (typeof candidates)[number];
  const supplierKey = (c: Candidate) => norm(c.supplier),
    skuKey = (c: Candidate) => norm(c.sku),
    productKey = (c: Candidate) => norm(c.product);
  // Exact field equality, not inferred aliases or unit/pack equivalence. Decimal text remains literal.
  const basis = (c: Candidate) =>
    JSON.stringify([
      c.sku,
      c.product,
      c.unit,
      c.currency,
      c.tax,
      c.pack?.quantity ?? null,
      c.pack?.unit ?? null,
    ]);
  const period = (c: Candidate) =>
    c.validUntil < asOf
      ? ('historical' as const)
      : c.validFrom > asOf
        ? ('future' as const)
        : ('in-date' as const);
  return {
    asOf,
    candidates: candidates.map((c) => {
      const sameSupplier = candidates.filter((p) => p !== c && supplierKey(p) === supplierKey(c));
      const peers = sameSupplier.filter((p) => skuKey(p) === skuKey(c));
      const earlier = peers.filter((p) => p.validUntil < c.validFrom),
        later = peers.filter((p) => p.validFrom > c.validUntil);
      const overlapping = peers.length - earlier.length - later.length;
      const basisConflicts = peers.filter((p) => basis(p) !== basis(c)).length;
      const otherBundles = peers.filter((p) => p.jobId !== c.jobId).length;
      const sameNameOtherSku = sameSupplier.filter(
        (p) => productKey(p) === productKey(c) && skuKey(p) !== skuKey(c),
      ).length;
      const otherSupplierSameName = candidates.filter(
        (p) => supplierKey(p) !== supplierKey(c) && productKey(p) === productKey(c),
      ).length;
      const unresolvedDocuments = documents.filter(
        ({ j, d }) =>
          norm(j.label) === supplierKey(c) &&
          d.id !== c.documentId &&
          (!d.pricingAnalysis ||
            d.pricingAnalysis.sourceHash !== d.hash ||
            d.pricingAnalysis.incomplete ||
            d.pricingAnalysis.pdfCoverage),
      ).length;
      // Only display a prior observation if its exact basis and source review agree, the
      // prior period is uniquely latest and no overlap/identity/coverage uncertainty exists.
      const prior = earlier
        .filter(
          (p) => p.jobId === c.jobId && basis(p) === basis(c) && p.confirmed && !p.coverageHeld,
        )
        .sort((a, b) => b.validUntil.localeCompare(a.validUntil));
      const previous =
        supportedSupplierPurchaseUnit(c.unit) &&
        c.confirmed &&
        !c.coverageHeld &&
        !overlapping &&
        !basisConflicts &&
        !otherBundles &&
        !sameNameOtherSku &&
        !unresolvedDocuments &&
        prior.length &&
        prior.length === earlier.length &&
        (!prior[1] || prior[0].validFrom > prior[1].validUntil)
          ? prior[0]
          : null;
      const status = peers.length
        ? ('duplicate-or-conflict' as const)
        : sameNameOtherSku
          ? ('identity-conflict' as const)
          : period(c) === 'historical'
            ? ('expired' as const)
            : period(c) === 'future'
              ? ('future' as const)
              : c.coverageHeld
                ? ('source-incomplete' as const)
                : unresolvedDocuments
                  ? ('supplier-source-unresolved' as const)
                  : !c.confirmed
                    ? ('unconfirmed' as const)
                    : ('reviewed' as const);
      return {
        ...c,
        status,
        period: period(c),
        reconciliation: {
          earlier: earlier.length,
          later: later.length,
          overlapping,
          basisConflicts,
          otherBundles,
          sameNameOtherSku,
          otherSupplierSameName,
          unresolvedDocuments,
          previous: previous
            ? {
                documentId: previous.documentId,
                index: previous.index,
                sourceHash: previous.sourceHash,
                location: previous.location,
                revisionLabel: previous.revisionLabel,
                rate: previous.rate,
                validUntil: previous.validUntil,
              }
            : null,
        },
      };
    }),
    commercialAuthorized: false as const,
  };
}
/** Library candidates are collision evidence only, never verified supplier identity. */
export type NativePriceIdentity = {
  id: string;
  name: string;
  measurement_type: string | null;
  collection_id: string | null;
  sku?: string | null;
  is_active?: boolean;
};
export function nativePriceMatches(
  candidate: SupplierPriceCandidate,
  items: readonly NativePriceIdentity[],
) {
  return items.flatMap((i) => {
    const nameMatch = norm(i.name) === norm(candidate.product),
      skuMatch = !!i.sku?.trim() && norm(i.sku) === norm(candidate.sku);
    if (!nameMatch && !skuMatch) return [];
    return [
      {
        id: i.id,
        name: i.name,
        measurementType: i.measurement_type,
        collectionId: i.collection_id,
        sku: i.sku ?? null,
        active: i.is_active ?? null,
        match:
          nameMatch && skuMatch
            ? ('name-and-sku' as const)
            : skuMatch
              ? ('sku-only' as const)
              : ('name-only' as const),
      },
    ];
  });
}
/** Server-derived request after exact original reread. Never a native draft. */
export type NativePackReviewRequest = { demand: string; eligible: boolean };
export type NativePackPurchase = {
  strategy: 'per_pack_area' | 'per_pack_length';
  canonicalUnit: 'm²' | 'm';
  materialDemand: number;
  packSize: number;
  packPrice: number;
  packCount: number;
  purchasedQuantity: number;
  materialCost: number;
  currency: string;
};
export type NativePackReview = { holds: string[]; purchase: NativePackPurchase | null };
export type NativeCostPreview = {
  companyCurrency: string | null;
  holds: string[];
  draft: null | {
    measurementType: string;
    pitchType: string;
    takeoffSlot: string;
    materialRate: number;
    canonicalUnit: string;
    labourRate: null;
    wasteKind: 'unknown';
    warnings: string[];
  };
  packReview?: NativePackReview;
  commercialAuthorized: false;
};
