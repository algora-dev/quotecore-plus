/** B363D review orchestration. All inputs except explicit choices come from a
 * trusted server host. No approval, persistence, rates, or canonical writes.
 * Revision stamp must cover source/ledger, requirements, native catalogue,
 * sidecars, setup, rules, aliases and permissions. It is NOT authorization. */
import { parseScope, sameScope, type JobScope } from '../contracts/evidence';
import { ensure, hash, id, record, unique } from '../contracts/validation';
import { canonicalJson, digest } from '../policy/approval';
import { currentPhysicalRevision, type PhysicalLedger } from './physical-ledger';
import {
  projectNativeCatalog,
  rankLibraryMatches,
  reviewRankedChoices,
  type NativePacket,
  type ReviewedItem,
  type MatchDetail,
  type ApprovedAlias,
} from './library-matching';
import { reviewLibraryReadiness, type TypicalJob, type SetupItem } from './library-readiness';
import {
  reviewMaterialScenarios,
  selectMaterialMethods,
  type RuleSnapshot,
  type RuleBinding,
} from './material-scenarios';
import type { Requirement, ItemChoice, ReviewSelection } from './multi-library-review';
export type SetupInventory = {
  companyId: string;
  complete: boolean;
  items: SetupItem[];
  jobs: TypicalJob[];
};
export type ItemRule = {
  libraryId: string;
  itemId: string;
  libraryRevision: string;
  itemRevision: string;
  rule: RuleSnapshot;
};
export type ReviewInputs = {
  scope: JobScope;
  ledger: PhysicalLedger;
  head: string;
  packet: NativePacket;
  metadata: ReviewedItem[];
  details: MatchDetail[];
  requirements: Requirement[];
  approved: ApprovedAlias[];
  setup: SetupInventory;
  rules: ItemRule[];
};
export type ReviewHost = {
  assertAuthorized: (scope: JobScope) => Promise<void>;
  readStamp: (scope: JobScope) => Promise<string>;
  readInputs: (scope: JobScope) => Promise<ReviewInputs>;
};
const copy = <T>(v: T): T => JSON.parse(canonicalJson(v));
const key = (v: { libraryId: string; itemId: string }) => JSON.stringify([v.libraryId, v.itemId]);
const flags = {
  quantityApproved: false as const,
  pricingAuthorized: false as const,
  orderReady: false as const,
  writeAuthorized: false as const,
};
function checked(scope: JobScope, inputs: ReviewInputs) {
  const s = parseScope(scope);
  ensure(sameScope(s, parseScope(inputs.scope)), 'input scope');
  ensure(
    inputs.setup.companyId === s.companyId && inputs.setup.complete === true,
    'complete authorized setup inventory required',
  );
  const r = currentPhysicalRevision(inputs.ledger, s, inputs.head);
  const projection = projectNativeCatalog(s, inputs.packet, inputs.metadata);
  const matching = rankLibraryMatches(
    s,
    inputs.ledger,
    inputs.head,
    projection,
    inputs.details,
    inputs.requirements,
    inputs.approved,
  );
  const readiness = reviewLibraryReadiness(s.companyId, inputs.setup.items, inputs.setup.jobs);
  ensure(Array.isArray(inputs.rules) && inputs.rules.length <= 1000, 'item rules');
  unique(inputs.rules, key, 'item rules');
  for (const rule of inputs.rules) {
    record(rule, 'item rule', ['libraryId', 'itemId', 'libraryRevision', 'itemRevision', 'rule']);
    for (const k of ['libraryId', 'itemId', 'libraryRevision', 'itemRevision'] as const)
      id(rule[k], k);
    const item = projection.catalog.items.find((i) => key(i) === key(rule));
    ensure(
      item &&
        item.libraryRevision === rule.libraryRevision &&
        item.itemRevision === rule.itemRevision &&
        item.ruleHash === digest(rule.rule),
      'item rule not current',
    );
  }
  // Hash the whole reviewed context, not just the selected rows. Setup and alias
  // changes also stale decisions. Hashes are change detectors, not signatures.
  const context = digest({
    scope: s,
    head: inputs.head,
    projection: projection.fingerprint,
    matching: matching.fingerprint,
    readiness: readiness.fingerprint,
    rules: inputs.rules,
  });
  const measurement = {
    head: r.fingerprint,
    revision: r.revision,
    reason: r.reason,
    sources: r.binding.sources,
    rawReadings: r.rawReadings,
    dimensions: r.input.dimensions,
    scope: r.input.scope,
    geometry: r.geometry,
    rows: r.rows,
  };
  const review = { context, measurement, readiness, matching, ...flags };
  return { review, projection };
}
export type UnifiedReview = ReturnType<typeof checked>['review'];
export type LibraryDecision = { context: string; choices: ItemChoice[] };
export type MethodDecision = {
  scenarioFingerprint: string;
  choices: { requirementId: string; methodId: string }[];
};
export type ReviewRequest = { library?: LibraryDecision; method?: MethodDecision };
/** Re-read authority and version before and after potentially expensive work.
 * A trusted monotonic composite stamp (or atomic snapshot) is mandatory. */
export async function runUnifiedReview(
  scope: JobScope,
  host: ReviewHost,
  request: ReviewRequest = {},
) {
  const s = parseScope(scope);
  await host.assertAuthorized(s);
  const stamp = hash(await host.readStamp(s), 'review stamp');
  const inputs = copy(await host.readInputs(s));
  const { review, projection } = checked(s, inputs);
  const context = digest({ content: review.context, stamp });
  const base = { ...review, context };
  const finish = async () => {
    await host.assertAuthorized(s);
    ensure(
      hash(await host.readStamp(s), 'review stamp') === stamp,
      'review changed during operation',
    );
  };
  record(request, 'review request', ['library', 'method']);
  ensure(!request.method || request.library, 'library choice required first');
  if (!request.library) {
    await finish();
    return {
      view: base,
      binding: null,
      scenarios: null,
      selected: null,
      allSuppliedRequirementsSelected: false,
      ...flags,
    };
  }
  const decision = request.library;
  record(decision, 'library decision', ['context', 'choices']);
  ensure(decision.context === context, 'stale unified review');
  // Always re-run ranked compatibility and overlap checks; no direct B363B bypass.
  const binding = reviewRankedChoices(
    s,
    inputs.ledger,
    inputs.head,
    projection,
    inputs.details,
    inputs.requirements,
    review.matching.fingerprint,
    decision.choices,
    inputs.approved,
  );
  const selection: ReviewSelection = {
    measurementHead: inputs.head,
    catalogHash: binding.catalogHash,
    requirementsHash: binding.requirementsHash,
    choices: copy(decision.choices),
  };
  const rules: RuleBinding[] = binding.rows.flatMap((row) => {
    const item = row.selected;
    if (!item) return [];
    const match = inputs.rules.find((x) => key(x) === key(item));
    return match ? [{ requirementId: row.requirement.id, rule: match.rule }] : [];
  });
  const scenarios = reviewMaterialScenarios(
    s,
    inputs.ledger,
    inputs.head,
    projection.catalog,
    inputs.requirements,
    selection,
    rules,
  );
  // Context includes setup+permissions as well as calculation result. A user
  // may not reuse a prior scenario decision after even a non-quantity change.
  const scenarioFingerprint = digest({ context, scenario: scenarios.fingerprint });
  if (!request.method) {
    await finish();
    return {
      view: base,
      binding,
      scenarios: { ...scenarios, reviewFingerprint: scenarioFingerprint },
      selected: null,
      allSuppliedRequirementsSelected: false,
      ...flags,
    };
  }
  const m = request.method;
  record(m, 'method decision', ['scenarioFingerprint', 'choices']);
  ensure(m.scenarioFingerprint === scenarioFingerprint, 'stale unified scenario');
  const selected = selectMaterialMethods(scenarios, scenarios.fingerprint, m.choices) as {
    scenarioFingerprint: string;
    selected: {
      requirementId: string;
      libraryId: string;
      itemId: string;
      method: import('./material-scenarios').ScenarioRow;
    }[];
    allSelected: boolean;
    quantityApproved: false;
    pricingAuthorized: false;
    orderReady: false;
    writeAuthorized: false;
  };
  await finish();
  return {
    view: base,
    binding,
    scenarios: { ...scenarios, reviewFingerprint: scenarioFingerprint },
    selected,
    allSuppliedRequirementsSelected: binding.allRequirementsSelected && selected.allSelected,
    ...flags,
  };
}
export type UnifiedReviewResult = Awaited<ReturnType<typeof runUnifiedReview>>;
