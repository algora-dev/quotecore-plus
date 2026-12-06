/** B363B isolated material alternatives. Host-supplied rules are hypotheses,
 * not verified manufacturer data. No rates, persistence or purchase authority. */
import {
  decimalPercentAllowance,
  decimalPackCount,
  decimalProduct,
  decimalSpacingCount,
} from '../../pricing/decimal-quantity';
import {
  reviewDimensionMaterials,
  type MaterialScenario,
} from '../../takeoff/dimensionMaterialReview';
import { type JobScope } from '../contracts/evidence';
import { ensure, finite, id, text, record, unique, choice } from '../contracts/validation';
import { canonicalJson, digest } from '../policy/approval';
import { currentPhysicalRevision, type PhysicalLedger, type Unit } from './physical-ledger';
import {
  reviewLibraryBindings,
  type CatalogSnapshot,
  type Requirement,
  type ReviewSelection,
} from './multi-library-review';
export type Method =
  | {
      id: string;
      kind: 'area-allowance' | 'length-allowance';
      wastePercent: number;
      packCapacity: number | null;
    }
  | {
      id: string;
      kind: 'area-density';
      unitsPerM2: number;
      wastePercent: number;
      packCapacity: number | null;
    }
  | {
      id: string;
      kind: 'edge-spacing';
      spacingM: number;
      allowancePercent: number;
      roundUp: 1 | 5 | 10;
    }
  | { id: string; kind: 'native-offcuts'; scenario: MaterialScenario }
  | { id: string; kind: 'physical-direct' };
export type RuleSnapshot = { version: string; methods: Method[]; note: string };
export type RuleBinding = { requirementId: string; rule: RuleSnapshot };
export type ScenarioRow = {
  methodId: string;
  kind: Method['kind'];
  state: 'conditional' | 'held';
  reason: string | null;
  physicalValue: number | null;
  physicalUnit: Unit;
  required: number | null;
  requiredUnit: Unit;
  purchase: number | null;
  purchaseUnit: Unit;
  packCount: number | null;
  packCapacity: number | null;
  native: ReturnType<typeof reviewDimensionMaterials>['quantities'] | null;
  stockSchedule: ReturnType<typeof reviewDimensionMaterials>['stockSchedule'];
  warnings: string[];
};
const positive = (v: number, n: string) => finite(v, n, 0.000001, 1e9);
function checkRule(rule: RuleSnapshot) {
  record(rule, 'rule', ['version', 'methods', 'note']);
  id(rule.version, 'rule version');
  text(rule.note, 'rule note', 1000);
  ensure(
    Array.isArray(rule.methods) && rule.methods.length > 0 && rule.methods.length <= 8,
    'method count',
  );
  unique(rule.methods, (m) => id(m.id, 'method ID'), 'method IDs');
  for (const m of rule.methods) {
    choice(m.kind, 'method kind', [
      'area-allowance',
      'length-allowance',
      'area-density',
      'edge-spacing',
      'native-offcuts',
      'physical-direct',
    ]);
    if (m.kind === 'area-allowance' || m.kind === 'length-allowance' || m.kind === 'area-density') {
      record(m, 'allowance method', [
        'id',
        'kind',
        'wastePercent',
        'packCapacity',
        ...(m.kind === 'area-density' ? ['unitsPerM2'] : []),
      ]);
      finite(m.wastePercent, 'waste', 0, 100);
      if (m.packCapacity !== null) positive(m.packCapacity, 'pack capacity');
      if (m.kind === 'area-density') {
        positive(m.unitsPerM2, 'density');
        if (m.packCapacity !== null)
          ensure(Number.isSafeInteger(m.packCapacity), 'whole item pack');
      }
    } else if (m.kind === 'edge-spacing') {
      record(m, 'spacing method', ['id', 'kind', 'spacingM', 'allowancePercent', 'roundUp']);
      positive(m.spacingM, 'spacing');
      finite(m.allowancePercent, 'allowance', 0, 100);
      ensure([1, 5, 10].includes(m.roundUp), 'rounding');
    } else if (m.kind === 'native-offcuts') {
      record(m, 'offcuts method', ['id', 'kind', 'scenario']);
      record(m.scenario, 'offcuts scenario', [
        'id',
        'geometryBasis',
        'profile',
        'settings',
        'assumptions',
      ]);
      ensure(m.scenario.id === m.id, 'scenario ID mismatch');
      ensure(
        m.scenario.settings.maxTrials <= 100 &&
          m.scenario.settings.maxTrials > 0 &&
          m.scenario.settings.maxMilliseconds <= 10000 &&
          m.scenario.settings.maxMilliseconds > 0,
        'offcut experiment bounds',
      );
    } else record(m, 'direct method', ['id', 'kind']);
  }
  digest(rule);
}
export function reviewMaterialScenarios(
  scope: JobScope,
  ledger: PhysicalLedger,
  head: string,
  catalog: CatalogSnapshot,
  requirements: Requirement[],
  selection: ReviewSelection,
  rules: RuleBinding[],
) {
  const revision = currentPhysicalRevision(ledger, scope, head);
  const bindings = reviewLibraryBindings(scope, ledger, head, catalog, requirements, selection);
  ensure(Array.isArray(rules) && rules.length <= requirements.length, 'rules');
  unique(rules, (x) => id(x.requirementId, 'rule requirement'), 'rule requirement IDs');
  for (const b of rules) {
    record(b, 'rule binding', ['requirementId', 'rule']);
    ensure(
      requirements.some((q) => q.id === b.requirementId),
      'unknown rule requirement',
    );
    checkRule(b.rule);
  }
  const rulesHash = digest(
    [...rules].sort((a, b) => a.requirementId.localeCompare(b.requirementId)),
  );
  const rows = bindings.rows.map((b) => {
    const rule = rules.find((x) => x.requirementId === b.requirement.id)?.rule;
    if (!b.selected || !rule)
      return {
        requirementId: b.requirement.id,
        libraryId: b.selected?.libraryId ?? null,
        itemId: b.selected?.itemId ?? null,
        state: 'held' as const,
        reason: 'selected item and matching rule required',
        alternatives: [] as ScenarioRow[],
      };
    ensure(digest(rule) === b.selected.ruleHash, 'rule snapshot hash mismatch');
    const p = b.physical;
    const alternatives = rule.methods.map((m): ScenarioRow => {
      const row: ScenarioRow = {
        methodId: m.id,
        kind: m.kind,
        state: 'held',
        reason: null,
        physicalValue: p.value,
        physicalUnit: p.unit,
        required: null,
        requiredUnit: p.unit,
        purchase: null,
        purchaseUnit: p.unit,
        packCount: null,
        packCapacity: null,
        native: null,
        stockSchedule: null,
        warnings: [],
      };
      const hold = (reason: string) => ({
        ...row,
        state: 'held' as const,
        reason,
        required: null,
        purchase: null,
        packCount: null,
        native: null,
        stockSchedule: null,
      });
      if (p.state !== 'candidate' || p.value === null) return hold('physical quantity incomplete');
      const actualArea = p.basis === 'gross-surface' || p.basis === 'net-surface';
      try {
        if (m.kind === 'physical-direct') {
          if (p.slope === 'projected' || p.unit === 'deg')
            return hold('direct requires physical quantity');
          row.required = p.value;
          row.purchase = p.value;
        } else if (b.requirement.kind !== 'product')
          return hold('material transforms cannot be applied to services or labour');
        else if (
          m.kind === 'area-allowance' ||
          m.kind === 'length-allowance' ||
          m.kind === 'area-density'
        ) {
          if (m.kind === 'length-allowance' ? p.basis !== 'physical-length' : !actualArea)
            return hold('wrong physical basis');
          row.required = decimalPercentAllowance(
            m.kind === 'area-density' ? decimalProduct(p.value, m.unitsPerM2) : p.value,
            m.wastePercent,
          );
          if (m.kind === 'area-density') {
            row.requiredUnit = 'each';
            row.purchaseUnit = 'each';
          }
          if (m.packCapacity !== null) {
            row.packCapacity = m.packCapacity;
            row.packCount = decimalPackCount(row.required, m.packCapacity);
            row.purchase = decimalProduct(row.packCount, m.packCapacity);
          } else
            row.purchase =
              m.kind === 'area-density' ? decimalPackCount(row.required, 1) : row.required;
          row.warnings.push('Allowance estimate only; not a cut, lap or installation layout.');
        } else if (m.kind === 'edge-spacing') {
          if (
            p.basis !== 'physical-length' ||
            !p.id.startsWith('edge:') ||
            p.features.length !== 1 ||
            p.features[0] !== p.id.slice(0, -':physical'.length)
          )
            return hold('spacing requires individual physical edge, not aggregate');
          row.requiredUnit = 'each';
          row.purchaseUnit = 'each';
          row.required =
            p.value === 0
              ? 0
              : decimalSpacingCount(p.value, m.spacingM, m.allowancePercent, m.roundUp);
          row.purchase = row.required;
          row.warnings.push(
            'Native strict-next spacing convention; endpoint/fixing applicability must be verified.',
          );
        } else if (m.kind === 'native-offcuts') {
          if (b.requirement.system !== 'longrun' || p.id !== 'roof:gross')
            return hold('offcuts limited to whole-roof longrun gross surface');
          const native = reviewDimensionMaterials(revision.binding, revision.input, m.scenario);
          if (!native.quantities || native.state !== 'conditional-material-candidate')
            return hold(native.reasons.join('; ') || 'native solver held');
          if (Math.abs(native.quantities.grossCoveredSurfaceM2 - p.value) > 1e-6)
            return hold('native coverage mismatch');
          row.required = p.value;
          row.purchase = native.quantities.suppliedCoverAreaM2;
          row.native = native.quantities;
          row.stockSchedule = native.stockSchedule;
          row.warnings.push(...native.warnings);
        }
        if (
          row.required === null ||
          row.purchase === null ||
          !Number.isFinite(row.required) ||
          !Number.isFinite(row.purchase) ||
          row.purchase < row.required
        )
          return hold('quantity reconciliation failed');
        row.state = 'conditional';
        return row;
      } catch (e) {
        return hold('calculation held: ' + String(e));
      }
    });
    const complex =
      revision.geometry.faces.length > 2 ||
      revision.geometry.edges.some((e) => e.kind === 'hip' || e.kind === 'valley');
    return {
      requirementId: b.requirement.id,
      libraryId: b.selected.libraryId,
      itemId: b.selected.itemId,
      state: 'review' as const,
      reason: null,
      physicalBasis: p.basis,
      physicalQuantityId: p.id,
      features: p.features,
      advisory:
        complex &&
        alternatives.some((a) => a.kind === 'native-offcuts' && a.state === 'conditional')
          ? 'Compare native offcuts against the allowance method; roof has multiple faces or hips/valleys. Not a selection.'
          : null,
      alternatives,
    };
  });
  const payload = {
    measurementHead: head,
    catalogHash: bindings.catalogHash,
    requirementsHash: bindings.requirementsHash,
    selectionHash: digest(selection),
    rulesHash,
    ruleSnapshots: rules,
    rows,
    quantityApproved: false as const,
    orderReady: false as const,
    pricingAuthorized: false as const,
    writeAuthorized: false as const,
  };
  const snapshot = JSON.parse(canonicalJson(payload)) as typeof payload;
  return { ...snapshot, fingerprint: digest(snapshot) };
}
export type ScenarioReview = ReturnType<typeof reviewMaterialScenarios>;
/** Host recomputes review from trusted inputs; selection binds to exact result,
 * never adds competing alternatives together. No automatic cheapest choice. */
export function selectMaterialMethods(
  review: ScenarioReview,
  expectedFingerprint: string,
  choices: { requirementId: string; methodId: string }[],
) {
  const { fingerprint, ...payload } = review;
  ensure(
    fingerprint === expectedFingerprint && digest(payload) === fingerprint,
    'stale material scenario',
  );
  ensure(
    review.quantityApproved === false &&
      review.pricingAuthorized === false &&
      review.orderReady === false &&
      review.writeAuthorized === false,
    'review authority',
  );
  ensure(Array.isArray(choices) && choices.length <= review.rows.length, 'method choices');
  unique(choices, (c) => c.requirementId, 'duplicate method choice');
  const selected = choices.map((c) => {
    record(c, 'method choice', ['requirementId', 'methodId']);
    const r = review.rows.find((x) => x.requirementId === c.requirementId);
    const m = r?.alternatives.find((x) => x.methodId === c.methodId);
    ensure(m?.state === 'conditional', 'held or unknown method');
    return {
      requirementId: c.requirementId,
      libraryId: r!.libraryId,
      itemId: r!.itemId,
      method: m,
    };
  });
  return JSON.parse(
    canonicalJson({
      scenarioFingerprint: fingerprint,
      selected,
      allSelected: review.rows.length > 0 && selected.length === review.rows.length,
      quantityApproved: false,
      pricingAuthorized: false,
      orderReady: false,
      writeAuthorized: false,
    }),
  );
}
