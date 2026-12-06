/** R6.3: canonical, append-only measured draft. No duplicate quote, pricing
 * formula, or planner. Only the existing native draft planner calculates rows.
 * Server-side transaction ports must be bound to the real account and locks. */
import { type JobScope, parseScope, sameScope } from '../../intelligence/contracts/evidence';
import {
  ensure,
  hash,
  id,
  text,
  unique,
  choice,
  record,
  finite,
} from '../../intelligence/contracts/validation';
import { activeMemory, parseMemory, type MemoryRecord } from '../../intelligence/contracts/memory';
import { digest } from '../../intelligence/policy/approval';
import {
  prepareVerifiedComponents,
  type EstimateInput,
  type Measurement,
  type MappingRule,
  type PreviewIssue,
} from './estimate-preview';
import { buildDraft, parseDraft, type DraftIdentities } from '../v2/draft-plan';
import { isUuid } from '../v2/contracts';
import { ProposalError } from '../v2/action-domain';
import { computeQuoteTotals, type QuoteComponent } from '../../pricing/engine';
import { baseUnit } from '../v2/units';
import { normalizeAssistantCallName } from '../workflow-controller/call-names';

type Row = Record<string, unknown>;
export type QuoteScope = Extract<JobScope, { kind: 'quote' }>;
export type SourceKind = 'manual_area' | 'manual_entry' | 'takeoff' | 'confirmed_fact';
/** A verifier pins the exact canonical row, basis and semantic role; not model input.
 * geometryKey is an authoritative disjoint quantity identity across source types.
 * A shared source can intentionally map to multiple products, not multiple quantities. */
export type VerifiedSource = {
  kind: SourceKind;
  row: Row;
  verification: {
    rowRevision: string;
    concept: string;
    geometryKey: string;
    basis: Measurement['basis'];
    pitchDegrees: number | null;
    areaId: string | null;
    evidenceIds: string[];
    quantity: number;
    unit: Measurement['unit'];
  } | null;
};
export type CanonicalSnapshot = {
  scope: QuoteScope;
  quote: Row;
  areas: Row[];
  components: Row[];
  entries: Row[];
  areaEntries: Row[];
  sources: VerifiedSource[];
  coverageComplete: boolean;
  coverageRevision?: string;
  context: Row;
  libraries: Row[];
  memory: MemoryRecord[];
  policyRevision: string;
  nowMs: number;
  requesterId: string;
  genericTradesEnabled: boolean;
};
export type NativeComponent = ReturnType<typeof buildDraft>['children']['components'][number];
export type NativeEntry = NativeComponent['entry'];
export type PlanComponent = Omit<NativeComponent, 'entry' | 'entries' | 'calc_audit'> & {
  entries: NativeEntry[];
  calc_audit: Row;
};
export type DraftPlan = {
  scope: QuoteScope;
  previewDigest: string;
  dependencyRevision: string;
  baselineRevision: string;
  components: PlanComponent[];
};
export type Decision = { id: string; issues: PreviewIssue[]; message: string };
export type EstimatePreview = {
  state: 'prepared' | 'needs_input' | 'already_priced';
  scope: QuoteScope;
  previewDigest: string | null;
  dependencyRevision: string;
  decision: Decision | null;
  directCosts: { currency: string; material: number; labour: number; direct: number } | null;
  lineCount: number;
  lines: {
    name: string;
    quantity: number;
    materialCost: number;
    labourCost: number;
    sourceIds: string[];
  }[];
  target: { kind: 'draft_quote'; id: string };
  manualAvailable: true;
  customerQuoteTotal: null;
  plan: DraftPlan | null;
};
const issue = (
  code: string,
  measurementId: string | null = null,
  ruleId: string | null = null,
  hint?: string,
): PreviewIssue => ({ code, measurementId, ruleId, ...(hint ? { hint } : {}) });
const sorted = (rows: Row[]) => [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
const stableUUID = (key: unknown) => {
  const h = digest(key);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const qid = (x: unknown) => {
  ensure(isUuid(x), 'canonical uuid');
  return x;
};
const sourceId = (s: VerifiedSource) => `${s.kind}:${id(s.row.id, 'source id')}`;
const checkedNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const canonicalSource = (
  scope: QuoteScope,
  s: VerifiedSource,
  areas: Row[],
  components: Row[],
  entries: Row[],
  areaEntries: Row[],
): Measurement | null => {
  const key = sourceId(s),
    v = s.verification,
    r = s.row;
  if (!v || v.rowRevision !== digest(r)) return null;
  id(v.geometryKey, 'geometry identity');
  unique(v.evidenceIds, (e) => e, 'source evidence');
  if (!v.evidenceIds.length || !checkedNum(v.quantity)) return null;
  if (v.areaId !== null && !areas.some((a) => a.id === v.areaId)) return null;
  if (s.kind === 'manual_area') {
    if (
      r.quote_id !== scope.quoteId ||
      !areas.some((a) => a.id === r.id && digest(a) === digest(r)) ||
      v.areaId !== r.id ||
      v.unit !== 'm2'
    )
      return null;
    // Area entries may each carry different pitches; don't treat aggregate as a plan.
    const children = areaEntries.filter((e) => e.quote_roof_area_id === r.id);
    if (v.basis === 'plan') {
      if (
        children.length ||
        r.input_mode !== 'calculated' ||
        r.calc_plan_sqm !== v.quantity ||
        r.calc_pitch_degrees !== v.pitchDegrees
      )
        return null;
    } else if (v.basis !== 'actual' || r.computed_sqm !== v.quantity) return null;
  } else if (s.kind === 'manual_entry') {
    const c = components.find((c) => c.id === r.quote_component_id);
    if (
      !c ||
      c.quote_id !== scope.quoteId ||
      !entries.some((e) => e.id === r.id && digest(e) === digest(r)) ||
      r.page_id != null ||
      r.is_combined === true ||
      r.combined_from != null ||
      r.entry_inputs != null ||
      c.is_quantity_overridden === true
    )
      return null;
    if (v.areaId !== (c.quote_roof_area_id ?? null) || r.raw_value !== v.quantity) return null;
    try {
      if (baseUnit(c.measurement_type) !== v.unit) return null;
    } catch {
      return null;
    }
    if (
      v.basis !==
        (v.unit === 'each' ? 'count' : c.input_mode === 'calculated' ? 'plan' : 'actual') ||
      (v.basis === 'plan' && v.pitchDegrees !== (r.pitch_degrees ?? c.calc_pitch_degrees ?? null))
    )
      return null;
  } else if (s.kind === 'takeoff') {
    if (
      r.quote_id !== scope.quoteId ||
      r.company_id !== scope.companyId ||
      r.page_id == null ||
      v.areaId !== (r.quote_roof_area_id ?? null)
    )
      return null;
    // Native takeoff persists raw canvas values in metres/feet, not the adjusted pricing quantity.
    // Complex shared/pitched/offcut/height/depth metadata needs the native takeoff engine.
    if (
      r.entry_inputs != null ||
      r.measurement_value !== v.quantity ||
      !['metres', 'meters', 'feet'].includes(String(r.measurement_unit))
    )
      return null;
    const imperial = r.measurement_unit === 'feet';
    const unit =
      r.measurement_type === 'area'
        ? imperial
          ? 'ft2'
          : 'm2'
        : r.measurement_type === 'line'
          ? imperial
            ? 'ft'
            : 'm'
          : r.measurement_type === 'point'
            ? 'each'
            : null;
    if (unit !== v.unit || v.basis !== (unit === 'each' ? 'count' : 'plan')) return null;
  } else if (s.kind === 'confirmed_fact') {
    // Existing reviewed brief adapter must supply a current fact/evidence projection.
    // No inferred dimensions, converted values, or proposed fact is admitted.
    if (
      r.company_id !== scope.companyId ||
      r.quote_id !== scope.quoteId ||
      r.state !== 'confirmed' ||
      r.basis !== v.basis ||
      r.quantity !== v.quantity ||
      r.unit !== v.unit ||
      r.concept !== v.concept
    )
      return null;
  } else return null;
  return {
    id: key,
    revision: digest({ row: r, verification: v }),
    concept: v.concept,
    quantity: v.quantity,
    unit: v.unit,
    basis: v.basis,
    pitchDegrees: v.pitchDegrees,
    verified: true,
    evidenceIds: [...v.evidenceIds],
  };
};
/** Only approved structured mappings in existing memory. Free text is not executable policy.
 * Job-specific mappings replace company mappings for the same exact concept only. */
export function approvedMappings(s: CanonicalSnapshot): MappingRule[] {
  const all: { rule: MappingRule; job: boolean }[] = [];
  for (const raw of s.memory) {
    const m = parseMemory(raw);
    if (
      m.kind !== 'mapping' ||
      m.scope.kind === 'user' ||
      !activeMemory(m, {
        companyId: s.scope.companyId,
        userId: s.requesterId,
        quoteId: s.scope.quoteId,
        nowMs: s.nowMs,
      })
    )
      continue;
    let value: unknown;
    try {
      value = JSON.parse(m.content);
    } catch {
      continue;
    }
    if (!value || typeof value !== 'object' || (value as Row).schema !== 'estimate_mapping_v1')
      continue;
    const r = record(value, 'approved mapping', [
      'schema',
      'libraryId',
      'pitchType',
      'zeroMaterialApproved',
      'zeroLabourApproved',
    ]);
    ensure(
      typeof r.zeroMaterialApproved === 'boolean' && typeof r.zeroLabourApproved === 'boolean',
      'mapping zero approval',
    );
    all.push({
      job: m.scope.kind === 'job',
      rule: {
        id: m.id,
        revision: digest(m),
        concept: m.subject,
        libraryId: qid(r.libraryId),
        pitchType: choice(r.pitchType, 'mapping pitch', ['none', 'rafter', 'valley_hip'] as const),
        zeroMaterialApproved: r.zeroMaterialApproved,
        zeroLabourApproved: r.zeroLabourApproved,
      },
    });
  }
  const overrides = new Set(
    all.filter((x) => x.job).map((x) => normalizeAssistantCallName(x.rule.concept)),
  );
  return all
    .filter((x) => x.job || !overrides.has(normalizeAssistantCallName(x.rule.concept)))
    .map((x) => x.rule)
    .sort((a, b) => a.id.localeCompare(b.id));
}
export function canonicalDependency(s: CanonicalSnapshot): string {
  // Exclude newly appended estimate outputs, but include original source row
  // and all rule/rate/policy inputs. Full baseline separately protects manual edits.
  return digest({
    calculationRevision: 'r6.5a2-decimal-derived-quantity-v2',
    scope: s.scope,
    quote: {
      id: s.quote.id,
      company_id: s.quote.company_id,
      currency: s.quote.currency,
      measurement_system: s.quote.measurement_system,
      trade: s.quote.trade,
      collection: s.quote.component_collection_id,
      status: s.quote.status,
    },
    sources: [...s.sources].sort((a, b) => sourceId(a).localeCompare(sourceId(b))),
    coverage: s.coverageComplete,
    coverageRevision: s.coverageRevision ?? null,
    context: s.context,
    libraries: sorted(s.libraries),
    rules: approvedMappings(s),
    policy: s.policyRevision,
    generic: s.genericTradesEnabled,
  });
}
export function canonicalBaseline(s: CanonicalSnapshot): string {
  return digest({
    quote: s.quote,
    areas: sorted(s.areas),
    components: sorted(s.components),
    entries: sorted(s.entries),
    areaEntries: sorted(s.areaEntries),
  });
}
export function prepareCanonicalEstimate(
  expected: QuoteScope,
  s: CanonicalSnapshot,
): EstimatePreview {
  const scope = parseScope(s.scope);
  ensure(
    scope.kind === 'quote' &&
      sameScope(scope, expected) &&
      s.quote.id === scope.quoteId &&
      s.quote.company_id === scope.companyId,
    'canonical scope',
  );
  qid(scope.quoteId);
  hash(s.policyRevision, 'policy revision');
  ensure(
    s.context.company_id === scope.companyId &&
      s.libraries.every((l) => l.company_id === scope.companyId),
    'pricing company',
  );
  for (const rows of [s.areas, s.components, s.entries, s.areaEntries, s.libraries])
    unique(rows, (r) => qid(r.id), 'canonical rows');
  ensure(
    s.areas.every((a) => a.quote_id === scope.quoteId) &&
      s.components.every(
        (c) =>
          c.quote_id === scope.quoteId &&
          (c.quote_roof_area_id == null || s.areas.some((a) => a.id === c.quote_roof_area_id)),
      ) &&
      s.entries.every((e) => s.components.some((c) => c.id === e.quote_component_id)) &&
      s.areaEntries.every((e) => s.areas.some((a) => a.id === e.quote_roof_area_id)),
    'canonical row ownership',
  );
  const dependencyRevision = canonicalDependency(s),
    baselineRevision = canonicalBaseline(s),
    issues: PreviewIssue[] = [];
  const base = {
    scope,
    dependencyRevision,
    manualAvailable: true as const,
    customerQuoteTotal: null,
    target: { kind: 'draft_quote' as const, id: scope.quoteId },
    lines: [] as EstimatePreview['lines'],
  };
  const hold = (): EstimatePreview => ({
    ...base,
    state: 'needs_input',
    previewDigest: null,
    decision: {
      id: digest({ scope, dependencyRevision, baselineRevision, issues }),
      issues,
      message:
        'Resolve the listed measurement or pricing exceptions in the existing job. No draft rows have been changed.',
    },
    directCosts: null,
    lineCount: 0,
    plan: null,
  });
  if (
    s.quote.status !== 'draft' ||
    s.quote.entry_mode !== 'manual' ||
    s.quote.shared !== false ||
    s.quote.acceptance_token !== null ||
    s.quote.accepted_at !== null ||
    s.quote.withdrawn_at !== null ||
    s.quote.declined_at !== null
  ) {
    issues.push(issue('draft_not_editable'));
    return hold();
  }
  if (!s.coverageComplete) issues.push(issue('scope_coverage_required'));
  if (s.sources.length > 24) {
    issues.push(issue('native_measurement_capacity'));
    return hold();
  }
  unique(s.sources, sourceId, 'source identities');
  const measurements: Measurement[] = [];
  const sources = new Map<string, VerifiedSource>();
  const geometry = new Set<string>();
  for (const x of [...s.sources].sort((a, b) => sourceId(a).localeCompare(sourceId(b)))) {
    const key = sourceId(x),
      m = canonicalSource(scope, x, s.areas, s.components, s.entries, s.areaEntries);
    if (!m) {
      issues.push(issue('source_verification_required', key));
      continue;
    }
    if (geometry.has(x.verification!.geometryKey)) {
      issues.push(issue('duplicate_geometry', key));
      continue;
    }
    geometry.add(x.verification!.geometryKey);
    measurements.push(m);
    sources.set(key, x);
  }
  const rules = approvedMappings(s),
    collectionId = qid(s.quote.component_collection_id);
  const input: EstimateInput = {
    scope,
    sourceRevision: dependencyRevision,
    policyRevision: s.policyRevision,
    collectionRevision: digest(sorted(s.libraries)),
    context: s.context,
    libraries: s.libraries,
    measurements,
    rules,
    customerName: text(s.quote.customer_name, 'customer', 200),
    jobName: text(s.quote.job_name, 'job', 200),
    measurementSystem: choice(s.quote.measurement_system, 'measurement system', [
      'metric',
      'imperial_ft',
      'imperial_rs',
    ] as const),
    collectionId,
  };
  const valid = prepareVerifiedComponents(scope, input);
  issues.push(...valid.issues);
  const groups = new Map<
    string,
    { inputs: Row[]; links: typeof valid.links; areaId: string | null; libraryId: string }
  >();
  const priced = new Map<string, Row[]>();
  for (const c of s.components) {
    const key = digest([c.component_library_id ?? null, c.quote_roof_area_id ?? null]);
    priced.set(key, [...(priced.get(key) ?? []), c]);
  }
  for (const [i, c] of valid.components.entries()) {
    const link = valid.links[i],
      source = sources.get(link.measurementId)!,
      areaId = source.verification!.areaId,
      libraryId = link.libraryId,
      key = digest([libraryId, areaId]);
    const group = groups.get(key);
    if (group) {
      const first = group.inputs[0];
      if (first.basis !== c.basis || first.pitch_type !== c.pitch_type) {
        issues.push(issue('mixed_component_basis_or_pitch', link.measurementId, link.ruleId));
        continue;
      }
      group.inputs.push(c);
      group.links.push(link);
    } else groups.set(key, { inputs: [c], links: [link], areaId, libraryId });
  }
  if (s.areas.length > 12 || s.components.length > 24 || s.entries.length > 600) {
    issues.push(issue('native_draft_capacity'));
    return hold();
  }
  if (issues.length) return hold();
  const planned: PlanComponent[] = [];
  let already = 0;
  const existingOrder = Math.max(
    -1,
    ...s.components.map((c) => finite(c.sort_order, 'sort order', -1, 1e6)),
  );
  for (const [key, g] of groups) {
    const groupId = stableUUID([scope, 'estimate-component', key]);
    const linkRevision = digest(g.links);
    const previous = priced.get(key) ?? [];
    if (previous.length) {
      const stored = previous[0];
      const audit = stored.calc_audit as Row | null;
      // Existing manual/other-assistant lines are never overwritten or duplicated.
      // Even a previous Intelligence line is not silently repriced after changes.
      const prior = audit?.intelligence_measurement_binding as Row | undefined;
      const savedEntries = s.entries.filter((e) => e.quote_component_id === stored.id);
      if (
        previous.length === 1 &&
        stored.id === groupId &&
        prior?.dependencyRevision === dependencyRevision &&
        prior?.linkRevision === linkRevision &&
        prior?.savedDigest === storedComponentDigest(stored, savedEntries) &&
        nativeDefaults(stored, savedEntries)
      ) {
        already++;
        continue;
      }
      issues.push(
        issue(
          'existing_component_requires_reconciliation',
          g.links[0].measurementId,
          g.links[0].ruleId,
        ),
      );
      continue;
    }
    if (
      s.components.some(
        (c) =>
          c.component_library_id === g.libraryId &&
          (g.areaId === null || c.quote_roof_area_id == null),
      ) ||
      [...groups.values()].some(
        (other) =>
          other !== g &&
          other.libraryId === g.libraryId &&
          (other.areaId === null || g.areaId === null),
      )
    ) {
      issues.push(
        issue('overlapping_component_scope', g.links[0].measurementId, g.links[0].ruleId),
      );
      continue;
    }
    // Group one product/area before pack rounding. Individual entries still retain
    // their measurements and fixed-per-segment waste. Different entry pitches are preserved; mixed basis or pitch type is held.
    const first = g.inputs[0];
    const identities: DraftIdentities = {
      areas: [],
      components: [
        {
          id: groupId,
          entries: g.links.map((l) =>
            stableUUID([scope, 'estimate-entry', key, l.measurementId, l.ruleId]),
          ),
        },
      ],
    };
    try {
      const spec = parseDraft(
        {
          customer_name: input.customerName,
          job_name: input.jobName,
          measurement_system: input.measurementSystem,
          trade: s.quote.trade,
          collection_id: collectionId,
          pitch_degrees: 0,
          areas: [],
          components: [
            {
              ...first,
              quantity: undefined,
              unit: undefined,
              entries: g.inputs.map((x) => ({
                quantity: x.quantity,
                unit: x.unit,
                pitch_degrees: x.pitch_degrees,
              })),
              area_index: null,
            },
          ].map(({ quantity, unit, ...rest }) => rest),
        },
        s.context,
        s.genericTradesEnabled,
      );
      const built = buildDraft(spec, s.context, s.libraries, identities);
      ensure(built.currency === s.quote.currency, 'quote currency');
      const { entry, entries, calc_audit, ...fields } = built.children.components[0];
      const audit: Row = { ...(calc_audit as Row), generatedAt: new Date(s.nowMs).toISOString() };
      const component = {
        ...fields,
        area_id: g.areaId,
        sort_order: existingOrder + planned.length + 1,
        entries: entries ?? [entry],
        calc_audit: audit,
      };
      ensure(
        component.final_quantity > 0 && component.material_cost >= 0 && component.labour_cost >= 0,
        'native result',
      );
      const savedDigest = storedComponentDigest(
        componentRow(scope, component),
        entryRows(component),
      );
      audit.intelligence_measurement_binding = {
        dependencyRevision,
        linkRevision,
        links: g.links,
        savedDigest,
      };
      planned.push(component);
    } catch (error) {
      if (!(error instanceof ProposalError)) throw error;
      issues.push(
        issue(
          'existing_engine_refused',
          g.links[0].measurementId,
          g.links[0].ruleId,
          error.message,
        ),
      );
    }
  }
  if (
    s.components.length + planned.length > 24 ||
    s.entries.length + planned.reduce((n, c) => n + c.entries.length, 0) > 600
  )
    issues.push(issue('native_draft_capacity'));
  if (issues.length) return hold();
  if (!planned.length)
    return {
      ...base,
      state: 'already_priced',
      previewDigest: null,
      decision: null,
      directCosts: null,
      lineCount: already,
      plan: null,
    };
  const previewDigest = digest({
    scope,
    dependencyRevision,
    baselineRevision,
    components: planned.map((c) => {
      const calc_audit = { ...c.calc_audit };
      delete calc_audit.generatedAt;
      return { ...c, calc_audit };
    }),
  });
  for (const c of planned)
    (c.calc_audit.intelligence_measurement_binding as Row).previewDigest = previewDigest;
  const costs = computeQuoteTotals(
    planned.map((c) => ({
      materialCost: c.material_cost,
      labourCost: c.labour_cost,
    })) as QuoteComponent[],
    { materialMarginPct: 0, labourMarginPct: 0, taxRate: 0 },
  );
  ensure(
    [costs.totalMaterials, costs.totalLabour, costs.subtotal].every(Number.isFinite),
    'direct costs',
  );
  return {
    ...base,
    state: 'prepared',
    previewDigest,
    decision: null,
    directCosts: {
      currency: String(s.quote.currency),
      material: costs.totalMaterials,
      labour: costs.totalLabour,
      direct: costs.subtotal,
    },
    lineCount: planned.length,
    lines: planned.map((c) => ({
      name: String(c.name),
      quantity: c.final_quantity,
      materialCost: c.material_cost,
      labourCost: c.labour_cost,
      sourceIds: (
        (c.calc_audit.intelligence_measurement_binding as Row).links as { measurementId: string }[]
      ).map((l) => l.measurementId),
    })),
    plan: { scope, previewDigest, dependencyRevision, baselineRevision, components: planned },
  };
}
/** The exact fields accepted by the existing structural child writer. Keep the
 * native row and entry field names, not a competing estimate table. */
export function componentRow(scope: QuoteScope, c: PlanComponent): Row {
  const { library_id, area_id, entries, ...fields } = c;
  return {
    ...fields,
    quote_id: scope.quoteId,
    component_library_id: library_id,
    quote_roof_area_id: area_id,
  };
}
export function entryRows(c: PlanComponent): Row[] {
  return c.entries.map((e) => ({ ...e, quote_component_id: c.id }));
}
const componentKeys = [
  'id',
  'quote_id',
  'component_library_id',
  'quote_roof_area_id',
  'name',
  'component_type',
  'measurement_type',
  'input_mode',
  'material_rate',
  'labour_rate',
  'waste_type',
  'waste_percent',
  'waste_fixed',
  'pitch_type',
  'calc_pitch_degrees',
  'final_quantity',
  'material_cost',
  'labour_cost',
  'priced_quantity',
  'pack_size_snapshot',
  'sort_order',
  'calc_audit',
];
const entryKeys = [
  'id',
  'quote_component_id',
  'raw_value',
  'value_after_waste',
  'pitch_degrees',
  'sort_order',
];
function selectKeys(r: Row, keys: string[]): Row {
  return Object.fromEntries(keys.map((k) => [k, r[k] ?? null]));
}
function nativeDefaults(c: Row, entries: Row[]): boolean {
  return (
    [
      'is_rate_overridden',
      'is_quantity_overridden',
      'is_waste_overridden',
      'is_pitch_overridden',
      'use_custom_pitch',
      'units_per_area_enabled',
    ].every((k) => c[k] == null || c[k] === false) &&
    c.custom_pitch_degrees == null &&
    c.quantity_spacing_m == null &&
    entries.every(
      (e) =>
        e.page_id == null &&
        e.entry_inputs == null &&
        e.combined_from == null &&
        e.is_combined !== true,
    )
  );
}
function storedComponentDigest(c: Row, entries: Row[]): string {
  const fields = selectKeys(c, componentKeys),
    audit = { ...(fields.calc_audit as Row) };
  delete audit.intelligence_measurement_binding;
  delete audit.generatedAt;
  fields.calc_audit = audit;
  return digest({
    component: fields,
    entries: sorted(entries).map((e) => selectKeys(e, entryKeys)),
  });
}
/** Same-transaction readback compares every field the native writer owns and
 * exact preservation of all pre-existing rows; DB-generated timestamps ignored
 * for new rows only. It must fail the transaction, not report a partial save. */
export function verifyCanonicalReadback(
  before: CanonicalSnapshot,
  after: CanonicalSnapshot,
  plan: DraftPlan,
): string {
  ensure(
    sameScope(before.scope, after.scope) && canonicalDependency(after) === plan.dependencyRevision,
    'readback dependencies',
  );
  const priorQuote = { ...before.quote },
    nextQuote = { ...after.quote };
  delete priorQuote.updated_at;
  delete nextQuote.updated_at;
  ensure(
    digest(priorQuote) === digest(nextQuote) &&
      digest(sorted(before.areas)) === digest(sorted(after.areas)) &&
      digest(sorted(before.areaEntries)) === digest(sorted(after.areaEntries)),
    'readback manual quote/areas',
  );
  ensure(
    after.components.length === before.components.length + plan.components.length &&
      after.entries.length ===
        before.entries.length + plan.components.reduce((n, c) => n + c.entries.length, 0),
    'readback row counts',
  );
  for (const [old, now] of [
    [before.components, after.components],
    [before.entries, after.entries],
  ])
    for (const row of old)
      ensure(
        now.some((r) => r.id === row.id && digest(r) === digest(row)),
        'readback manual rows',
      );
  for (const c of plan.components) {
    const found = after.components.find((r) => r.id === c.id);
    ensure(
      found &&
        nativeDefaults(
          found,
          after.entries.filter((e) => e.quote_component_id === found.id),
        ) &&
        digest(selectKeys(found, componentKeys)) ===
          digest(selectKeys(componentRow(plan.scope, c), componentKeys)),
      'readback component',
    );
    for (const e of entryRows(c)) {
      const found = after.entries.find((r) => r.id === e.id);
      ensure(
        found && digest(selectKeys(found, entryKeys)) === digest(selectKeys(e, entryKeys)),
        'readback entry',
      );
    }
  }
  return digest({
    scope: plan.scope,
    previewDigest: plan.previewDigest,
    components: plan.components.map((c) => c.id),
    readback: canonicalBaseline(after),
  });
}

/** Shape accepted by the existing private SQL structural writer. Existing rows
 * are identical on both sides: no proposed edit, delete, or replacement. The
 * live adapter must handle native writer eligibility and transaction locks. */
export function nativeStructuralTransport(s: CanonicalSnapshot, p: DraftPlan) {
  ensure(
    sameScope(s.scope, p.scope) &&
      canonicalBaseline(s) === p.baselineRevision &&
      canonicalDependency(s) === p.dependencyRevision,
    'native transport revision',
  );
  const before = {
    areas: structuredClone(s.areas),
    components: s.components.map((c) => ({
      ...c,
      library_id: c.component_library_id ?? null,
      area_id: c.quote_roof_area_id ?? null,
      entries: s.entries.filter((e) => e.quote_component_id === c.id),
    })),
  };
  const after = {
    areas: structuredClone(before.areas),
    components: [...structuredClone(before.components), ...structuredClone(p.components)],
  };
  return { before, after };
}
