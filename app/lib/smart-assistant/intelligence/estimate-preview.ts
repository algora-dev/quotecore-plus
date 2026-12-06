/** Shared Smart Assistant calculation path for verified measurements. Server-side
 * preview only: never create another quote, mutate a library, or authorize sending.
 * The adapter must load this snapshot through fresh scoped access, not accept
 * it as model arguments. Existing proposeDraft/quote edit services own writes. */
import { parseDraft, buildDraft } from '../v2/draft-plan';
import { ProposalError } from '../v2/action-domain';
import { type JobScope, parseScope, sameScope } from '../../intelligence/contracts/evidence';
import { digest } from '../../intelligence/policy/approval';
import { ensure, finite, hash, id, text, unique } from '../../intelligence/contracts/validation';
import { normalizeAssistantCallName } from '../workflow-controller/call-names';
import { computeQuoteTotals, type QuoteComponent } from '../../pricing/engine';

export type Measurement = {
  id: string;
  revision: string;
  concept: string;
  quantity: number;
  unit: 'm2' | 'ft2' | 'rs' | 'm' | 'ft' | 'each';
  basis: 'plan' | 'actual' | 'count';
  pitchDegrees: number | null;
  verified: boolean;
  evidenceIds: string[];
};
export type MappingRule = {
  id: string;
  revision: string;
  concept: string;
  libraryId: string;
  pitchType: 'none' | 'rafter' | 'valley_hip';
  zeroMaterialApproved: boolean;
  zeroLabourApproved: boolean;
};
export type EstimateInput = {
  scope: JobScope;
  sourceRevision: string;
  policyRevision: string;
  collectionRevision: string;
  context: Record<string, unknown>;
  libraries: Record<string, unknown>[];
  measurements: Measurement[];
  rules: MappingRule[];
  customerName: string;
  jobName: string;
  measurementSystem: 'metric' | 'imperial_ft' | 'imperial_rs';
  collectionId: string;
};
export type PreviewIssue = {
  code: string;
  measurementId: string | null;
  ruleId: string | null;
  hint?: string;
};
export function prepareVerifiedComponents(expectedScope: JobScope, snapshot: EstimateInput) {
  const scope = parseScope(snapshot.scope);
  ensure(sameScope(scope, parseScope(expectedScope)), 'preview scope');
  hash(snapshot.sourceRevision, 'source revision');
  hash(snapshot.policyRevision, 'policy revision');
  hash(snapshot.collectionRevision, 'collection revision');
  ensure(snapshot.context.company_id === scope.companyId, 'context company');
  ensure(
    snapshot.measurements.length <= 24 &&
      snapshot.rules.length <= 1000 &&
      snapshot.libraries.length <= 1000,
    'preview limits',
  );
  unique(snapshot.measurements, (m) => m.id, 'measurements');
  unique(snapshot.rules, (r) => r.id, 'mapping rules');
  unique(snapshot.libraries, (l) => String(l.id), 'library rows');
  ensure(
    snapshot.libraries.every((l) => l.company_id === scope.companyId),
    'library company',
  );
  const inputDigest = digest(snapshot);
  // A repeated source reference for two measurement rows may double count. The
  // adapter should provide a distinct canonical geometry/measurement reference
  // for each distinct quantity, even when they came from one drawing page.
  const evidenceUse = new Map<string, number>();
  for (const m of snapshot.measurements)
    for (const e of new Set(m.evidenceIds)) evidenceUse.set(e, (evidenceUse.get(e) ?? 0) + 1);
  const issues: PreviewIssue[] = [];
  const components: Record<string, unknown>[] = [];
  const links: {
    measurementId: string;
    measurementRevision: string;
    ruleId: string;
    ruleRevision: string;
    libraryId: string;
    evidenceIds: string[];
  }[] = [];
  const issue = (code: string, m: Measurement | null, r: MappingRule | null = null) =>
    issues.push({ code, measurementId: m?.id ?? null, ruleId: r?.id ?? null });
  for (const m of snapshot.measurements) {
    id(m.id, 'measurement');
    hash(m.revision, 'measurement revision');
    text(m.concept, 'concept', 200);
    finite(m.quantity, 'quantity', 0.000001, 1e8);
    ensure(
      ['m2', 'ft2', 'rs', 'm', 'ft', 'each'].includes(m.unit) &&
        ['plan', 'actual', 'count'].includes(m.basis),
      'measurement unit/basis',
    );
    ensure((m.unit === 'each') === (m.basis === 'count'), 'count basis');
    if (m.unit === 'each') ensure(Number.isSafeInteger(m.quantity), 'count quantity');
    ensure(m.evidenceIds.length <= 100, 'evidence limit');
    m.evidenceIds.forEach((e) => id(e, 'evidence'));
    unique(m.evidenceIds, (e) => e, 'evidence');
    if (m.verified !== true || !m.evidenceIds.length) {
      issue('measurement_not_verified', m);
      continue;
    }
    if (m.evidenceIds.every((e) => (evidenceUse.get(e) ?? 0) > 1)) {
      issue('shared_measurement_evidence', m);
      continue;
    }
    const key = normalizeAssistantCallName(m.concept);
    ensure(key, 'measurement concept');
    const rules = snapshot.rules.filter((r) => normalizeAssistantCallName(r.concept) === key);
    if (!rules.length) {
      issue('mapping_required', m);
      continue;
    }
    // Multiple intentional products for one quantity are supported by explicit
    // approved rules, but the same product must not be counted twice.
    if (new Set(rules.map((r) => r.libraryId)).size !== rules.length) {
      issue('duplicate_mapping', m);
      continue;
    }
    for (const r of rules) {
      id(r.id, 'mapping rule');
      hash(r.revision, 'rule revision');
      ensure(['none', 'rafter', 'valley_hip'].includes(r.pitchType), 'rule pitch');
      const lib = snapshot.libraries.find((l) => l.id === r.libraryId);
      if (!lib || lib.is_active !== true || lib.collection_id !== snapshot.collectionId) {
        issue('library_unavailable', m, r);
        continue;
      }
      const strategy = lib.pricing_strategy ?? 'per_unit';
      // The scalar draft planner does not implement these native builder variants.
      if (
        lib.sold_by === 'lineal' ||
        lib.units_per_area_enabled === true ||
        Number(lib.quantity_spacing_m ?? 0) > 0
      ) {
        issue('specialist_calculation_required', m, r);
        continue;
      }
      if (
        (strategy === 'per_pack_length' &&
          !['lineal', 'linear'].includes(String(lib.measurement_type))) ||
        (['per_pack_area', 'per_pack_coverage'].includes(String(strategy)) &&
          lib.measurement_type !== 'area') ||
        (strategy === 'per_pack_volume' && lib.measurement_type !== 'volume_3d')
      ) {
        issue('pack_unit_mismatch', m, r);
        continue;
      }
      const waste = lib.default_waste_type ?? 'none';
      const validNonnegative = (v: unknown) =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0;
      if (
        (waste === 'percent' && !validNonnegative(lib.default_waste_percent)) ||
        (['fixed', 'fixed_per_segment'].includes(String(waste)) &&
          !validNonnegative(lib.default_waste_fixed))
      ) {
        issue('invalid_waste_rule', m, r);
        continue;
      }
      const rate = (v: unknown, allowZero: boolean) =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0 && (v > 0 || allowZero === true);
      if (
        !rate(lib.default_labour_rate, r.zeroLabourApproved) ||
        (strategy === 'per_unit' && !rate(lib.default_material_rate, r.zeroMaterialApproved))
      ) {
        issue('rate_missing_or_unapproved_zero', m, r);
        continue;
      }
      if (strategy !== 'per_unit' && !rate(lib.pack_price, r.zeroMaterialApproved)) {
        issue('pack_price_missing', m, r);
        continue;
      }
      if (m.basis === 'count' && r.pitchType !== 'none') {
        issue('count_pitch_mismatch', m, r);
        continue;
      }
      if (
        m.basis === 'plan' &&
        r.pitchType !== 'none' &&
        (typeof m.pitchDegrees !== 'number' ||
          !Number.isFinite(m.pitchDegrees) ||
          m.pitchDegrees < 0 ||
          m.pitchDegrees > 89)
      ) {
        issue('pitch_required', m, r);
        continue;
      }
      components.push({
        library_id: r.libraryId,
        quantity: m.quantity,
        unit: m.unit,
        basis: m.basis === 'plan' ? 'plan' : 'actual',
        pitch_type: r.pitchType,
        pitch_degrees: m.basis === 'plan' && r.pitchType !== 'none' ? m.pitchDegrees : 0,
        area_index: null,
      });
      links.push({
        measurementId: m.id,
        measurementRevision: m.revision,
        ruleId: r.id,
        ruleRevision: r.revision,
        libraryId: r.libraryId,
        evidenceIds: [...m.evidenceIds],
      });
    }
  }
  if (!components.length) issue('no_priced_measurements', null);
  return { scope, inputDigest, issues, links, components };
}
export function previewVerifiedEstimate(expectedScope: JobScope, snapshot: EstimateInput) {
  const { scope, inputDigest, issues, links, components } = prepareVerifiedComponents(
    expectedScope,
    snapshot,
  );
  if (components.length > 24)
    issues.push({ code: 'existing_draft_capacity', measurementId: null, ruleId: null });
  const base = {
    scope,
    inputDigest,
    issues,
    links,
    manualAvailable: true as const,
    writeAuthorized: false as const,
  };
  if (issues.length) return { ...base, state: 'needs_input' as const, lines: [], costs: null };
  try {
    // The current planner requires a global pitch. Each component here has an
    // explicit local pitch (or none); 0 is a transport default, not an inferred roof pitch.
    const spec = parseDraft(
      {
        customer_name: snapshot.customerName,
        job_name: snapshot.jobName,
        measurement_system: snapshot.measurementSystem,
        trade: 'roofing',
        collection_id: snapshot.collectionId,
        pitch_degrees: 0,
        areas: [],
        components,
      },
      snapshot.context,
      false,
    );
    const built = buildDraft(spec, snapshot.context, snapshot.libraries);
    const lines = built.children.components.map((c, i) => ({
      ...links[i],
      quantity: c.final_quantity,
      materialCost: c.material_cost,
      labourCost: c.labour_cost,
      pricedQuantity: c.priced_quantity,
      calculation: c.calc_audit,
    }));
    // Stored costs only. Margins, tax, custom items and scope reconciliation remain
    // in canonical builder / R3 review; this is deliberately not a quote total.
    const totals = computeQuoteTotals(lines as unknown as QuoteComponent[], {
      materialMarginPct: 0,
      labourMarginPct: 0,
      taxRate: 0,
    });
    ensure(
      [totals.totalMaterials, totals.totalLabour, totals.subtotal].every(Number.isFinite),
      'computed totals',
    );
    ensure(
      lines.every(
        (l) =>
          Number.isFinite(l.quantity) &&
          l.quantity > 0 &&
          Number.isFinite(l.materialCost) &&
          l.materialCost >= 0 &&
          Number.isFinite(l.labourCost) &&
          l.labourCost >= 0,
      ),
      'computed lines',
    );
    return {
      ...base,
      state: 'prepared' as const,
      lines,
      costs: {
        currency: built.currency,
        material: totals.totalMaterials,
        labour: totals.totalLabour,
        direct: totals.subtotal,
      },
    };
  } catch (error) {
    // Known planner validation failures are actionable; unexpected exceptions are
    // not missing data and must reach the existing runtime's failure handling.
    if (!(error instanceof ProposalError)) throw error;
    return {
      ...base,
      issues: [
        ...issues,
        { code: 'existing_engine_refused', measurementId: null, ruleId: null, hint: error.message },
      ],
      state: 'needs_input' as const,
      lines: [],
      costs: null,
    };
  }
}
