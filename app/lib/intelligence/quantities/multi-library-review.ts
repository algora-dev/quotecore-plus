/** B363A early read-only cross-library binding contract. No pricing engine call,
 * rates, automatic selection, substitution, or tenant authorization here.
 * A trusted server adapter must project current authorised catalogue snapshots.
 * Concept/system/basis fields are proposed normalized metadata, not fields
 * assumed present in the existing LibraryCatalogItem table. */
import type { Citation } from '../../takeoff/dimensionGeometry';
import { parseScope, sameScope, type JobScope } from '../contracts/evidence';
import { ensure, id, text, hash, choice, unique, record } from '../contracts/validation';
import { digest, canonicalJson } from '../policy/approval';
import {
  currentPhysicalRevision,
  type PhysicalLedger,
  type Basis,
  type Unit,
} from './physical-ledger';
export type ItemKind = 'product' | 'labour' | 'service';
export type CatalogItem = {
  libraryId: string;
  libraryRevision: string;
  itemId: string;
  itemRevision: string;
  active: boolean;
  kind: ItemKind;
  concept: string;
  system: string;
  basis: Basis;
  unit: Unit;
  ruleHash: string | null;
};
export type CatalogSnapshot = { scope: JobScope; epoch: string; items: CatalogItem[] };
export type Requirement = {
  id: string;
  kind: ItemKind;
  concept: string;
  system: string;
  quantityId: string;
  sourceEvidence: Citation[];
};
export type ItemChoice = {
  requirementId: string;
  libraryId: string;
  libraryRevision: string;
  itemId: string;
  itemRevision: string;
};
export type ReviewSelection = {
  measurementHead: string;
  catalogHash: string;
  requirementsHash: string;
  choices: ItemChoice[];
};
const bases: Basis[] = [
  'projected-area',
  'gross-surface',
  'net-surface',
  'known-opening-surface',
  'complete-opening-surface',
  'projected-length',
  'physical-length',
  'pitch',
  'opening-count',
];
const units: Unit[] = ['m2', 'm', 'deg', 'each'];
const kinds: ItemKind[] = ['product', 'labour', 'service'];
const key = (x: { libraryId: string; itemId: string }) => JSON.stringify([x.libraryId, x.itemId]);
export function reviewLibraryBindings(
  scope: JobScope,
  ledger: PhysicalLedger,
  head: string,
  catalog: CatalogSnapshot,
  requirements: Requirement[],
  selection?: ReviewSelection,
) {
  const s = parseScope(scope),
    r = currentPhysicalRevision(ledger, s, head);
  ensure(sameScope(s, parseScope(catalog.scope)), 'catalog scope');
  id(catalog.epoch, 'catalog epoch');
  ensure(Array.isArray(catalog.items) && catalog.items.length <= 1000, 'catalog size');
  unique(catalog.items, key, 'catalog item identity');
  const revisions = new Map<string, string>();
  for (const i of catalog.items) {
    record(i, 'catalog item', [
      'libraryId',
      'libraryRevision',
      'itemId',
      'itemRevision',
      'active',
      'kind',
      'concept',
      'system',
      'basis',
      'unit',
      'ruleHash',
    ]);
    for (const k of [
      'libraryId',
      'libraryRevision',
      'itemId',
      'itemRevision',
      'concept',
      'system',
    ] as const)
      id(i[k], k);
    choice(i.kind, 'item kind', kinds);
    choice(i.basis, 'basis', bases);
    choice(i.unit, 'unit', units);
    ensure(typeof i.active === 'boolean', 'active');
    if (i.ruleHash !== null) hash(i.ruleHash, 'rule hash');
    const prev = revisions.get(i.libraryId);
    ensure(prev === undefined || prev === i.libraryRevision, 'mixed library revisions');
    revisions.set(i.libraryId, i.libraryRevision);
  }
  // Stable ordering means simply changing catalog display order does not stale a choice.
  const catalogHash = digest({
    scope: s,
    epoch: catalog.epoch,
    items: [...catalog.items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)),
  });
  ensure(Array.isArray(requirements) && requirements.length <= 100, 'requirements');
  unique(requirements, (q) => id(q.id, 'requirement ID'), 'requirement IDs');
  const requirementsHash = digest(
    [...requirements].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  );
  if (selection) {
    ensure(
      selection.measurementHead === head &&
        selection.catalogHash === catalogHash &&
        selection.requirementsHash === requirementsHash,
      'stale selection',
    );
    ensure(
      Array.isArray(selection.choices) && selection.choices.length <= requirements.length,
      'choice count',
    );
    unique(selection.choices, (c) => c.requirementId, 'duplicate choice');
    ensure(
      selection.choices.every((c) => requirements.some((q) => q.id === c.requirementId)),
      'unknown requirement choice',
    );
  }
  const seen = new Set<string>();
  const rows = requirements.map((q) => {
    record(q, 'requirement', ['id', 'kind', 'concept', 'system', 'quantityId', 'sourceEvidence']);
    choice(q.kind, 'kind', kinds);
    id(q.concept, 'concept');
    id(q.system, 'system');
    text(q.quantityId, 'quantity ID', 512);
    ensure(
      Array.isArray(q.sourceEvidence) &&
        q.sourceEvidence.length > 0 &&
        q.sourceEvidence.length <= 32,
      'requirement evidence',
    );
    q.sourceEvidence.forEach((e) => {
      record(e, 'source evidence', ['sourceId', 'locator', 'raw']);
      ensure(
        r.binding.sources.some((s) => s.id === e.sourceId),
        'unknown evidence source',
      );
      text(e.locator, 'evidence locator', 256);
      text(e.raw, 'evidence excerpt', 512);
    });
    const physical = r.rows.find((x) => x.id === q.quantityId);
    ensure(physical, 'unknown measurement reference');
    // Overall and per-face quantities have shared atoms. Do not allocate the same
    // semantic requirement twice; product and labour are distinct purposes.
    for (const feature of physical.features.length ? physical.features : ['row:' + physical.id]) {
      const k = JSON.stringify([q.kind, q.concept, feature]);
      ensure(!seen.has(k), 'overlapping requirement coverage');
      seen.add(k);
    }
    const options = catalog.items
      .filter(
        (i) =>
          i.active &&
          i.kind === q.kind &&
          i.concept === q.concept &&
          i.system === q.system &&
          i.basis === physical.basis &&
          i.unit === physical.unit &&
          i.ruleHash !== null,
      )
      .sort((a, b) => (key(a) < key(b) ? -1 : 1));
    const available = physical.state === 'candidate' && physical.value !== null;
    const chosen = selection?.choices.find((c) => c.requirementId === q.id);
    const selected = chosen
      ? options.find(
          (i) =>
            i.libraryId === chosen.libraryId &&
            i.libraryRevision === chosen.libraryRevision &&
            i.itemId === chosen.itemId &&
            i.itemRevision === chosen.itemRevision,
        )
      : undefined;
    ensure(!chosen || (available && selected), 'ineligible or stale choice');
    const state = !available
      ? 'measurement-held'
      : options.length === 0
        ? 'no-compatible-item'
        : selected
          ? 'selected-for-review'
          : options.length === 1
            ? 'unique-candidate'
            : 'ambiguous';
    return {
      requirement: { ...q, sourceEvidence: [...q.sourceEvidence] },
      physical,
      options,
      selected: selected ?? null,
      state,
    };
  });
  // Detach snapshots from host catalog; no mutation of measurement or catalog.
  const result = {
    scope: s,
    measurementHead: head,
    catalogHash,
    requirementsHash,
    rows,
    selectedLibraryIds: [
      ...new Set(rows.flatMap((x) => (x.selected ? [x.selected.libraryId] : []))),
    ].sort(),
    allRequirementsSelected:
      rows.length > 0 && rows.every((x) => x.state === 'selected-for-review'),
    pricingAuthorized: false as const,
    writeAuthorized: false as const,
    quantityApproved: false as const,
  };
  return JSON.parse(canonicalJson(result)) as typeof result;
}
