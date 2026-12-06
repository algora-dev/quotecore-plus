/** Project actual canonical rows in the existing transaction adapter. The
 * caller must authenticate, lock and load the full bounded source universe. */
import type { Transaction } from '../../intelligence/persistence/store';
import { sameScope } from '../../intelligence/contracts/evidence';
import { ensure, unique } from '../../intelligence/contracts/validation';
import { digest } from '../../intelligence/policy/approval';
import { prepareMeasurements } from '../../intelligence/measurements/prepare';
import { measureCurrentGeometry } from '../../takeoff/headlessMeasurement';
import type {
  CanonicalSnapshot,
  QuoteScope,
  VerifiedSource,
  SourceKind,
} from './canonical-estimate';
type Row = Record<string, unknown>;
export type RawEstimateRows = Pick<
  CanonicalSnapshot,
  'quote' | 'areas' | 'components' | 'entries' | 'context' | 'libraries' | 'genericTradesEnabled'
> & { area_entries: Row[]; takeoff: Row[]; pages: Row[]; sessions: Row[] };
export type SourceSelection = {
  catalogRevision: string;
  selected: { kind: SourceKind; id: string; verification: VerifiedSource['verification'] }[];
  excluded: { kind: SourceKind; id: string; reason: string }[];
};
const key = (x: { kind: SourceKind; id: unknown }) => `${x.kind}:${x.id}`;
const rowKey = (x: VerifiedSource) => key({ kind: x.kind, id: x.row.id });
export function canonicalSourceCatalog(tx: Transaction, scope: QuoteScope, raw: RawEstimateRows) {
  ensure(
    sameScope(tx.job.scope, scope) &&
      sameScope(tx.authority.scope, scope) &&
      raw.quote.id === scope.quoteId &&
      raw.quote.company_id === scope.companyId,
    'source scope',
  );
  ensure(
    raw.takeoff.every((r) => r.quote_id === scope.quoteId && r.company_id === scope.companyId) &&
      [...raw.pages, ...raw.sessions].every((r) => r.quote_id === scope.quoteId),
    'takeoff scope',
  );
  for (const rows of [
    raw.areas,
    raw.components,
    raw.entries,
    raw.area_entries,
    raw.takeoff,
    raw.pages,
    raw.sessions,
  ])
    unique(rows, (r) => String(r.id), 'source rows');
  const sources: VerifiedSource[] = [];
  const add = (kind: SourceKind, row: Row) => sources.push({ kind, row, verification: null });
  raw.areas.forEach((r) => add('manual_area', r));
  for (const r of raw.entries) {
    const c = raw.components.find((c) => c.id === r.quote_component_id);
    ensure(c, 'entry parent');
    if (!(c.calc_audit as Row | null)?.intelligence_measurement_binding) add('manual_entry', r);
  }
  for (const r of raw.takeoff) {
    const p = raw.pages.find((p) => p.id === r.page_id),
      session = raw.sessions.find((s) => s.id === p?.session_id);
    let current = false;
    let measurementDiagnostic = 'unsupported_or_missing_source';
    if (
      p &&
      session &&
      typeof p.image_revision === 'string' &&
      r.entry_inputs == null &&
      ['area', 'line', 'point'].includes(String(r.measurement_type))
    ) {
      const result = measureCurrentGeometry({
        imageRevision: p.image_revision,
        calibrationMetadata: p.calibration_metadata,
        type: r.measurement_type as 'area' | 'line' | 'point',
        points: r.canvas_points,
      });
      if (result.state === 'held') measurementDiagnostic = result.reason;
      else {
        const expectedUnit =
          r.measurement_type === 'point'
            ? 'each'
            : r.measurement_type === 'area'
              ? r.measurement_unit === 'feet'
                ? 'ft2'
                : 'm2'
              : r.measurement_unit === 'feet'
                ? 'ft'
                : 'm';
        current =
          ['metres', 'meters', 'feet'].includes(String(r.measurement_unit)) &&
          result.unit === expectedUnit &&
          typeof r.measurement_value === 'number' &&
          Number.isFinite(r.measurement_value) &&
          r.measurement_value > 0 &&
          (result.unit === 'each'
            ? result.value === r.measurement_value
            : Math.abs(result.value - r.measurement_value) <= 0.00005);
        measurementDiagnostic = current
          ? 'geometry_recomputed'
          : 'stored_quantity_or_unit_mismatch';
      }
    }
    add('takeoff', {
      ...r,
      calibrationCurrent: current,
      measurementDiagnostic,
      calibrationRevision: digest({ page: p ?? null, session: session ?? null }),
    });
  }
  if (tx.job.brief) {
    const prepared = prepareMeasurements(tx.job.brief);
    for (const c of prepared.candidates) {
      const q = c.source;
      const unit = q.unit === 'roof_square' ? 'rs' : q.unit === 'count' ? 'each' : q.unit;
      const basis = q.basis === 'surface' ? 'actual' : q.basis;
      add('confirmed_fact', {
        id: c.factId,
        company_id: scope.companyId,
        quote_id: scope.quoteId,
        state: 'confirmed',
        quantity: q.value,
        unit,
        basis,
        concept: c.line.label,
        factVersion: c.factVersion,
        evidenceRevision: digest(c.evidence),
        evidenceIds: c.evidence.map((e) => e.id),
        briefRevision: prepared.briefRevision,
        manifestRevision: prepared.manifestRevision,
      });
    }
    for (const f of tx.job.brief.facts.filter(
      (f) =>
        f.category === 'quantity' &&
        f.state !== 'rejected' &&
        f.state !== 'superseded' &&
        !sources.some((s) => s.kind === 'confirmed_fact' && s.row.id === f.id),
    ))
      add('confirmed_fact', {
        id: f.id,
        state: 'held',
        factRevision: digest(f),
        briefRevision: prepared.briefRevision,
      });
  }
  sources.sort((a, b) => rowKey(a).localeCompare(rowKey(b)));
  unique(sources, rowKey, 'canonical sources');
  return { sources, revision: digest(sources.map((s) => ({ kind: s.kind, row: s.row }))) };
}
/** Selection is a trusted scope-verification result, not model arguments.
 * Coverage is invalidated by new/changed source rows, even excluded ones. */
export function projectCanonicalSnapshot(
  tx: Transaction,
  scope: QuoteScope,
  requesterId: string,
  raw: RawEstimateRows,
  selection: SourceSelection,
): CanonicalSnapshot {
  ensure(
    raw.context.company_id == null || raw.context.company_id === scope.companyId,
    'pricing context company',
  );
  const catalog = canonicalSourceCatalog(tx, scope, raw);
  const all = [...selection.selected, ...selection.excluded];
  unique(all, key, 'source dispositions');
  const complete =
    selection.catalogRevision === catalog.revision &&
    all.length === catalog.sources.length &&
    all.every((x) => catalog.sources.some((s) => rowKey(s) === key(x))) &&
    selection.excluded.every((x) => x.reason.trim().length > 0);
  const sources = catalog.sources
    .filter((s) => selection.selected.some((x) => key(x) === rowKey(s)))
    .map((s) => {
      const v = selection.selected.find((x) => key(x) === rowKey(s))!.verification;
      const valid =
        v &&
        v.rowRevision === digest(s.row) &&
        (s.kind !== 'takeoff' || s.row.calibrationCurrent === true) &&
        (s.kind !== 'confirmed_fact' ||
          (s.row.state === 'confirmed' &&
            digest([...v.evidenceIds].sort()) ===
              digest([...(s.row.evidenceIds as string[])].sort())));
      return { ...s, verification: valid ? v : null };
    });
  return {
    scope,
    requesterId,
    quote: raw.quote,
    areas: raw.areas,
    components: raw.components,
    entries: raw.entries,
    areaEntries: raw.area_entries,
    context: { ...raw.context, company_id: scope.companyId },
    libraries: raw.libraries,
    genericTradesEnabled: raw.genericTradesEnabled,
    sources,
    coverageComplete: complete,
    coverageRevision: digest({
      catalog: catalog.revision,
      selected: [...selection.selected].sort((a, b) => key(a).localeCompare(key(b))),
      excluded: [...selection.excluded].sort((a, b) => key(a).localeCompare(key(b))),
    }),
    policyRevision: digest(tx.company.policy),
    nowMs: tx.nowMs,
    memory: tx.company.memory,
  };
}
