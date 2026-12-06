/** Conditional job-only costing against canonical source and native library. No quote write,
 * no inferred rate, no promotion of private BIP observations or candidate geometry. */
import { canonicalRoof, type RoofSource } from './canonical-review';
import { requirementReview } from './requirements';
import type { State } from '../owner-pilot/core';
import type { CostSelection } from './native-cost-contract';
import {
  methodRequirements,
  methodStatus,
  parseMethodRef,
  resolveMethod,
  proposeMethod,
  approveMethod,
  type MethodSettings,
} from './company-methods';
import type { RuleRow } from '../owner-pilot/company-defaults';
export type { CostSelection, CostReview } from './native-cost-contract';
import { ensure, record, text, list, choice, unique, finite, hash } from '../contracts/validation';
import { digest, canonicalJson } from '../policy/approval';
import { parseDraft, buildDraft } from '../../smart-assistant/v2/draft-plan';
import { computeQuoteTotals, type QuoteComponent } from '../../pricing/engine';
import { isUuid } from '../../smart-assistant/v2/contracts';
type Row = Record<string, unknown>;
export type CostJob = { id: string; revision: number; state: State };
export type CostLibrary = { currency: string; collection: Row; rows: Row[] };
const supported = methodRequirements;
const good = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
function libraryCheck(company: string, lib: CostLibrary) {
  ensure(
    /^[A-Z]{3}$/.test(lib.currency) &&
      isUuid(lib.collection.id) &&
      lib.collection.company_id === company &&
      lib.collection.is_bootstrap === true &&
      (lib.collection.currency == null || lib.collection.currency === lib.currency),
    'native workspace currency and default collection',
  );
  ensure(
    lib.rows.length <= 1000 &&
      lib.rows.every(
        (r) =>
          r.company_id === company &&
          r.collection_id === lib.collection.id &&
          r.is_active === true &&
          isUuid(r.id),
      ),
    'native library scope',
  );
  unique(lib.rows, (r) => String(r.id), 'native library identities');
}
const scalar = (r: Row) =>
  ['area', 'lineal', 'linear'].includes(String(r.measurement_type)) &&
  r.pricing_setup_practice === false &&
  (r.sold_by == null || r.sold_by === 'area') &&
  r.units_per_area_enabled !== true &&
  (r.quantity_spacing_m == null || r.quantity_spacing_m === 0) &&
  ['none', 'percent'].includes(String(r.default_waste_type)) &&
  ['per_unit', 'per_pack_area', 'per_pack_length', 'per_pack_coverage'].includes(
    String(r.pricing_strategy),
  );
export function costOptions(
  company: string,
  job: CostJob,
  source: unknown,
  lib: CostLibrary,
  methods?: ReturnType<typeof methodStatus>,
) {
  libraryCheck(company, lib);
  const roof = canonicalRoof(job.state, source);
  ensure(
    roof.source === 'pdf' ||
      (roof.source === 'model' && job.state.structured?.source.format === 'dxf'),
    'native PDF or DXF only for this cost review',
  );
  const requirements = requirementReview(roof, job.state.roofScopeHistory).filter(
    (r) =>
      (supported as readonly string[]).includes(r.id) &&
      r.applicability === 'applicable' &&
      r.quantity &&
      r.quantity.value !== null &&
      r.quantity.value > 0 &&
      r.quantity.features.length > 0,
  );
  const collectionRevision = digest(lib.collection);
  const choices = requirements.map((r) => ({
    id: r.id,
    label: r.label,
    quantity: r.quantity!,
    items: lib.rows
      .filter(
        (l) =>
          scalar(l) &&
          (r.quantity!.unit === 'm2'
            ? l.measurement_type === 'area'
            : ['lineal', 'linear'].includes(String(l.measurement_type))),
      )
      .map((l) => ({
        id: String(l.id),
        name: String(l.name),
        revision: digest(l),
        materialRate: l.default_material_rate,
        labourRate: l.default_labour_rate,
        strategy: l.pricing_strategy,
      })),
  }));
  const suggestions = suggestCostSelections(choices, lib, collectionRevision, methods);
  return {
    revision: job.revision,
    fingerprint: roof.inputFingerprint,
    currency: lib.currency,
    collection: String(lib.collection.name),
    collectionRevision,
    ...(methods ? { methods: methods.active, methodConflicts: methods.conflicts } : {}),
    requirements: choices,
    suggestions,
  };
}
/** Candidate-only assignment: prefer an exact current approved mapping, then
 * a unique exact library name or explicit native takeoff slot for edge types.
 * A stale/conflicting mapping never silently falls back. No inferred products,
 * zero-rate approval, scope approval, duplicate component, or commercial write. */
export function suggestCostSelections(
  choices: readonly {
    id: CostSelection['requirement'];
    label: string;
    items: readonly { id: string; name: string; revision: string }[];
  }[],
  lib: CostLibrary,
  collectionRevision: string,
  methods?: ReturnType<typeof methodStatus>,
): CostSelection[] {
  const out: CostSelection[] = [];
  const key = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const r of choices) {
    if (r.id === 'labour' || methods?.conflicts.some((k) => k === r.id)) continue;
    const eligible = r.items.filter((i) => {
      const l = lib.rows.find((x) => x.id === i.id);
      return (
        l?.is_system === false &&
        l.is_active === true &&
        l.pricing_setup_practice === false &&
        good(l.default_labour_rate) &&
        good(l.default_material_rate) &&
        (l.pricing_strategy === 'per_unit' || good(l.pack_price))
      );
    });
    const approved = methods?.active.filter((m) => m.settings.requirement === r.id) ?? [];
    if (approved.length) {
      const m = approved[0],
        i = eligible.find(
          (i) => i.id === m.settings.libraryId && i.revision === m.settings.libraryRevision,
        );
      if (
        approved.length === 1 &&
        i &&
        m.settings.collectionRevision === collectionRevision &&
        m.settings.currency === lib.currency
      )
        out.push({
          requirement: r.id,
          libraryId: i.id,
          libraryRevision: i.revision,
          reason: 'Suggested current company mapping. Check applicability for this job.',
          zeroMaterialApproved: false,
          zeroLabourApproved: false,
          method: m.ref,
        });
      continue;
    }
    const exact = eligible.filter((i) => key(i.name) === key(r.label));
    const slot = ['ridge', 'hip', 'valley'].includes(r.id)
      ? eligible.filter((i) => lib.rows.find((l) => l.id === i.id)?.takeoff_slot === r.id)
      : [];
    const matches = exact.length ? exact : slot;
    if (matches.length === 1) {
      const i = matches[0];
      out.push({
        requirement: r.id,
        libraryId: i.id,
        libraryRevision: i.revision,
        reason: exact.length
          ? 'Suggested exact requirement name match. Check specification.'
          : 'Suggested unique native takeoff slot. Check specification.',
        zeroMaterialApproved: false,
        zeroLabourApproved: false,
      });
    }
  }
  return out.filter((s) => out.filter((x) => x.libraryId === s.libraryId).length === 1);
}
export function costPreview(
  company: string,
  user: string,
  job: CostJob,
  source: unknown,
  lib: CostLibrary,
  raw: unknown,
  methods?: ReturnType<typeof methodStatus>,
) {
  const options = costOptions(company, job, source, lib),
    roof = canonicalRoof(job.state, source),
    requirements = requirementReview(roof, job.state.roofScopeHistory);
  const input = record(raw, 'conditional cost review', ['sourceFingerprint', 'selections']);
  ensure(input.sourceFingerprint === roof.inputFingerprint, 'measurement source changed');
  const selections = list(
    input.selections,
    'cost selections',
    (v): CostSelection => {
      const r = record(v, 'component selection', [
        'requirement',
        'libraryId',
        'libraryRevision',
        'reason',
        'zeroMaterialApproved',
        'zeroLabourApproved',
        'method',
      ]);
      ensure(
        isUuid(r.libraryId) &&
          typeof r.zeroMaterialApproved === 'boolean' &&
          typeof r.zeroLabourApproved === 'boolean',
        'component and explicit zero choices',
      );
      return {
        requirement: choice(r.requirement, 'requirement', supported),
        libraryId: String(r.libraryId),
        libraryRevision: hash(r.libraryRevision, 'component revision'),
        reason: text(r.reason, 'job method and source reason', 500).trim(),
        zeroMaterialApproved: r.zeroMaterialApproved,
        zeroLabourApproved: r.zeroLabourApproved,
        ...(r.method !== undefined ? { method: parseMethodRef(r.method) } : {}),
      };
    },
    20,
  ).sort((a, b) => a.requirement.localeCompare(b.requirement));
  ensure(selections.length > 0, 'select at least one component');
  unique(selections, (s) => s.requirement, 'one component per requirement');
  unique(selections, (s) => s.libraryId, 'no duplicate component across requirements');
  const components = selections.map((s) => {
    const option = options.requirements.find((r) => r.id === s.requirement),
      item = option?.items.find((i) => i.id === s.libraryId),
      l = lib.rows.find((r) => r.id === s.libraryId);
    ensure(
      option && item && l && item.revision === s.libraryRevision,
      'current applicable requirement and native component revision',
    );
    if (s.method) {
      ensure(methods, 'company methods unavailable');
      resolveMethod(s, methods, digest(lib.collection), lib.currency);
    }
    const q = option.quantity;
    finite(q.value, 'physical quantity', 0.000001, 1e8);
    ensure(q.basis === 'gross-surface' || q.basis === 'physical-length', 'physical basis only');
    ensure(
      good(l.default_labour_rate) && (l.default_labour_rate > 0 || s.zeroLabourApproved),
      'current labour rate or explicitly confirmed zero',
    );
    ensure(good(l.default_material_rate), 'current material rate');
    if (l.pricing_strategy === 'per_unit')
      ensure(
        l.default_material_rate > 0 || s.zeroMaterialApproved,
        'current material rate or explicitly confirmed zero',
      );
    else
      ensure(
        good(l.pack_price) && (l.pack_price > 0 || s.zeroMaterialApproved),
        'current pack price or explicitly confirmed zero',
      );
    if (l.default_waste_type === 'percent')
      finite(l.default_waste_percent, 'native percentage waste', 0, 100);
    // Avoid combining a separate labour line with a component that also charges installation.
    if (s.requirement === 'labour')
      ensure(
        l.pricing_strategy === 'per_unit' &&
          l.default_material_rate === 0 &&
          s.zeroMaterialApproved &&
          l.default_labour_rate > 0 &&
          l.default_waste_type === 'none',
        'labour-only measured quantity component; no material or waste',
      );
    return {
      library_id: s.libraryId,
      quantity: q.value,
      unit: q.unit,
      basis: 'actual',
      pitch_type: 'none',
      pitch_degrees: 0,
      area_index: null,
    };
  });
  if (selections.some((s) => s.requirement === 'labour'))
    ensure(
      selections
        .filter((s) => s.requirement !== 'labour')
        .every((s) => lib.rows.find((l) => l.id === s.libraryId)?.default_labour_rate === 0),
      'separate labour line would duplicate embedded labour',
    );
  const built = buildCostDraft(company, job.state.title, lib, components);
  const lines = built.children.components.map((c, i) => {
    const s = selections[i],
      q = options.requirements.find((r) => r.id === s.requirement)!.quantity;
    ensure(
      c.final_quantity > 0 &&
        good(c.material_cost) &&
        good(c.labour_cost) &&
        (c.priced_quantity === null || good(c.priced_quantity)),
      'native cost output',
    );
    return {
      requirement: s.requirement,
      componentId: s.libraryId,
      componentRevision: s.libraryRevision,
      name: String(c.name),
      physical: q,
      nativeQuantity: c.final_quantity,
      pricedQuantity: c.priced_quantity,
      materialRate: c.material_rate,
      labourRate: c.labour_rate,
      wasteType: c.waste_type,
      wastePercent: c.waste_percent,
      materialCost: c.material_cost,
      labourCost: c.labour_cost,
      calculation: stableAudit(c.calc_audit),
      scopeDecision: requirements.find((r) => r.id === s.requirement)!.decision,
    };
  });
  const totals = computeQuoteTotals(lines as unknown as QuoteComponent[], {
    materialMarginPct: 0,
    labourMarginPct: 0,
    taxRate: 0,
  });
  ensure(good(totals.subtotal), 'native cost subtotal');
  const data = {
    schemaVersion: 1 as const,
    company,
    user,
    jobId: job.id,
    jobRevision: job.revision,
    source: roof.source as RoofSource,
    sourceHash: roof.sourceHash,
    sourceFingerprint: roof.inputFingerprint,
    sourceLocator: roof.locator,
    collectionId: String(lib.collection.id),
    collectionRevision: digest(lib.collection),
    currency: built.currency,
    selections,
    lines,
    unresolved: requirements
      .filter(
        (r) => r.applicability !== 'excluded' && !selections.some((s) => s.requirement === r.id),
      )
      .map((r) => ({ id: r.id, label: r.label, applicability: r.applicability, reason: r.reason })),
    costs: { material: totals.totalMaterials, labour: totals.totalLabour, direct: totals.subtotal },
    quantityApproved: false as const,
    commercialAuthorized: false as const,
    customerQuoteTotal: null,
    complete: false as const,
  };
  return { ...data, fingerprint: digest(data) };
}
function stableAudit(raw: unknown) {
  const { generatedAt, ...calculation } = raw as Row;
  return calculation;
}
const libraryRevision = (lib: CostLibrary) =>
  digest({
    currency: lib.currency,
    collection: digest(lib.collection),
    rows: lib.rows.map((r) => digest(r)),
  });
export type CostPreview = ReturnType<typeof costPreview>;
export type CostPorts = {
  authorize: () => Promise<void>;
  read: () => Promise<CostJob>;
  readLibrary: () => Promise<CostLibrary>;
  cas: (job: CostJob, state: State) => Promise<CostJob>;
  methods?: {
    authorize: () => Promise<void>;
    read: () => Promise<RuleRow[]>;
    insert: (rule: RuleRow['record']) => Promise<void>;
    revoke: (id: string) => Promise<void>;
  };
};
export async function executeCostReview(
  company: string,
  user: string,
  raw: unknown,
  p: CostPorts,
  now = Date.now(),
) {
  const cmd = record(raw, 'cost command', [
    'action',
    'revision',
    'source',
    'input',
    'fingerprint',
    'approved',
    'requirement',
    'applicability',
    'method',
  ]);
  await p.authorize();
  const job = await p.read();
  ensure(
    job.revision === cmd.revision && !job.state.attempts.some((a) => a.state === 'running'),
    'current idle job',
  );
  const sameJob = async () => {
    const x = await p.read();
    ensure(
      x.id === job.id &&
        x.revision === job.revision &&
        canonicalJson(x.state) === canonicalJson(job.state),
      'job changed during review',
    );
  };
  if (cmd.action === 'roof-cost-revoke') {
    ensure(
      Object.keys(cmd).length === 3 &&
        cmd.approved === true &&
        job.state.roofCostReview &&
        !job.state.roofCostReview.revokedAt,
      'current reviewed candidate and explicit revocation',
    );
    await p.authorize();
    const state = {
      ...job.state,
      roofCostReview: { ...job.state.roofCostReview, revokedAt: new Date(now).toISOString() },
    };
    return { job: await commit(state) };
  }
  if (p.methods) await p.methods.authorize();
  const methodRows = p.methods ? await p.methods.read() : undefined;
  const methods = methodRows ? methodStatus(methodRows, company, user, now) : undefined;
  if (cmd.action === 'roof-cost-method-revoke') {
    ensure(
      p.methods && methods && Object.keys(cmd).length === 5 && cmd.approved === true,
      'method revocation fields and permission',
    );
    const ref = parseMethodRef(cmd.method);
    const existing = methods.active.find(
      (m) => m.ref.id === ref.id && m.ref.revision === ref.revision,
    );
    ensure(existing, 'current approved method');
    await sameJob();
    await p.methods.authorize();
    ensure(
      methodStatus(await p.methods.read(), company, user, now).revision === methods.revision,
      'company methods changed during revocation',
    );
    await p.methods.authorize();
    await p.methods.revoke(ref.id);
    await p.methods.authorize();
    const reread = await p.methods.read();
    ensure(
      reread.some((r) => r.record.id === ref.id && r.revokedAt),
      'method revocation not verified',
    );
    return { methodStatus: methodStatus(reread, company, user, now) };
  }
  const lib = await p.readLibrary();
  const verify = async () => {
    await sameJob();
    const current = await p.readLibrary();
    ensure(libraryRevision(current) === libraryRevision(lib), 'library changed during review');
    if (p.methods && methods) {
      await p.methods.authorize();
      ensure(
        methodStatus(await p.methods.read(), company, user, now).revision === methods.revision,
        'company methods changed during review',
      );
    }
    await p.authorize();
  };
  if (cmd.action === 'roof-cost-read-reviewed') {
    ensure(Object.keys(cmd).length === 3, 'reviewed candidate read fields');
    const receipt = job.state.roofCostReview;
    ensure(
      receipt &&
        !receipt.revokedAt &&
        receipt.actor === user &&
        receipt.jobRevision + 1 === job.revision &&
        receipt.source === cmd.source,
      'current saved candidate required',
    );
    // Reproduce exactly the previously reviewed calculation, including its original
    // revision. The only allowed later revision is the review receipt itself.
    const preview = costPreview(
      company,
      user,
      { ...job, revision: receipt.jobRevision },
      cmd.source,
      lib,
      { sourceFingerprint: receipt.sourceFingerprint, selections: receipt.selections },
      methods,
    );
    ensure(
      preview.fingerprint === receipt.fingerprint &&
        preview.sourceHash === receipt.sourceHash &&
        preview.collectionRevision === receipt.collectionRevision,
      'candidate review changed; calculate and review again',
    );
    await verify();
    return { preview };
  }
  if (cmd.action === 'roof-cost-options') {
    ensure(Object.keys(cmd).length === 3, 'cost options fields');
    const options = costOptions(company, job, cmd.source, lib, methods);
    await verify();
    return { options };
  }
  ensure(
    [
      'roof-cost-preview',
      'roof-cost-confirm',
      'roof-cost-method-preview',
      'roof-cost-method-approve',
    ].includes(String(cmd.action)),
    'cost action',
  );
  const preview = costPreview(company, user, job, cmd.source, lib, cmd.input, methods);
  await verify();
  if (cmd.action === 'roof-cost-method-preview' || cmd.action === 'roof-cost-method-approve') {
    ensure(p.methods && methodRows && methods, 'company methods unavailable');
    await p.methods.authorize();
    const requirement = choice(cmd.requirement, 'method requirement', supported),
      selection = preview.selections.find((s) => s.requirement === requirement);
    ensure(
      selection && !selection.method,
      'explicit current job component selection, not a reused method',
    );
    const settings: MethodSettings = {
      schemaVersion: 1,
      requirement,
      libraryId: selection.libraryId,
      libraryRevision: selection.libraryRevision,
      collectionRevision: preview.collectionRevision,
      currency: preview.currency,
      applicability: text(
        cmd.applicability,
        'company method applicability and evidence',
        500,
      ).trim(),
      source: {
        jobId: job.id,
        jobRevision: job.revision,
        sourceHash: preview.sourceHash,
        sourceFingerprint: preview.sourceFingerprint,
        costFingerprint: preview.fingerprint,
      },
    };
    const proposal = proposeMethod(methodRows, company, user, settings, now);
    if (cmd.action === 'roof-cost-method-preview') {
      ensure(Object.keys(cmd).length === 6, 'method preview fields');
      return { methodProposal: proposal };
    }
    ensure(Object.keys(cmd).length === 8, 'method approval fields');
    const rule = approveMethod(
      methodRows,
      company,
      user,
      settings,
      cmd.fingerprint,
      cmd.approved,
      now,
    );
    await verify();
    await p.methods.authorize();
    await p.methods.insert(rule);
    await p.methods.authorize();
    const reread = await p.methods.read(),
      status = methodStatus(reread, company, user, now);
    ensure(
      !status.conflicts.includes(requirement) &&
        status.active.some((m) => m.ref.id === rule.id && m.ref.revision === digest(rule)),
      'method activation not verified',
    );
    await p.authorize();
    return { methodStatus: status };
  }
  if (cmd.action === 'roof-cost-preview') {
    ensure(Object.keys(cmd).length === 4, 'preview fields');
    return { preview };
  }
  ensure(
    Object.keys(cmd).length === 6 &&
      cmd.approved === true &&
      cmd.fingerprint === preview.fingerprint,
    'exact candidate review confirmation',
  );
  const history = job.state.roofCostReviewHistory ?? [];
  ensure(
    Array.isArray(history) && history.length < 30,
    'candidate review history limit; contact installer',
  );
  const state = {
    ...job.state,
    roofCostReviewHistory: job.state.roofCostReview
      ? [...history, job.state.roofCostReview]
      : history,
    roofCostReview: {
      fingerprint: preview.fingerprint,
      source: preview.source,
      sourceFingerprint: preview.sourceFingerprint,
      sourceHash: preview.sourceHash,
      jobRevision: job.revision,
      collectionRevision: preview.collectionRevision,
      selections: preview.selections,
      actor: user,
      at: new Date(now).toISOString(),
    },
  };
  return { job: await commit(state) };
  async function commit(state: State) {
    await p.authorize();
    const saved = await p.cas(job, state);
    ensure(
      saved.id === job.id &&
        saved.revision === job.revision + 1 &&
        canonicalJson(saved.state) === canonicalJson(state),
      'candidate review write not verified',
    );
    await p.authorize();
    const reread = await p.read();
    ensure(
      reread.id === saved.id &&
        reread.revision === saved.revision &&
        canonicalJson(reread.state) === canonicalJson(state),
      'candidate review readback not verified',
    );
    await p.authorize();
    return reread;
  }
}

/** Same native planner as review. No independent formulas or stored rates. */
function buildCostDraft(
  company: string,
  title: string,
  lib: CostLibrary,
  components: Record<string, unknown>[],
) {
  const context = {
    company_id: company,
    currency: lib.currency,
    bootstrap_collection_id: lib.collection.id,
    collections: [lib.collection],
  };
  return buildDraft(
    parseDraft(
      {
        customer_name: 'Internal candidate review',
        job_name: title,
        measurement_system: 'metric',
        trade: 'roofing',
        collection_id: lib.collection.id,
        pitch_degrees: 0,
        areas: [],
        components,
      },
      context,
      false,
    ),
    context,
    lib.rows,
  );
}
export function nativeHandoffPlan(p: CostPreview, lib: CostLibrary) {
  libraryCheck(p.company, lib);
  ensure(
    lib.collection.id === p.collectionId &&
      digest(lib.collection) === p.collectionRevision &&
      lib.currency === p.currency,
    'current approved collection',
  );
  const inputs = p.lines.map((l) => {
    const row = lib.rows.find((x) => x.id === l.componentId);
    ensure(
      row && scalar(row) && digest(row) === l.componentRevision,
      'current reviewed native component',
    );
    return {
      library_id: l.componentId,
      quantity: l.physical.value,
      unit: l.physical.unit,
      basis: 'actual',
      pitch_type: 'none',
      pitch_degrees: 0,
      area_index: null,
    };
  });
  const built = buildCostDraft(p.company, 'Reviewed estimate', lib, inputs);
  return built.children.components.map((native, i) => {
    const l = p.lines[i];
    const library = lib.rows.find((x) => x.id === l.componentId)!;
    ensure(
      native.final_quantity === l.nativeQuantity &&
        native.priced_quantity === l.pricedQuantity &&
        native.material_cost === l.materialCost &&
        native.labour_cost === l.labourCost &&
        native.material_rate === l.materialRate &&
        native.labour_rate === l.labourRate &&
        canonicalJson(stableAudit(native.calc_audit)) === canonicalJson(l.calculation),
      'native calculation differs from reviewed cost',
    );
    return { native, library };
  });
}
