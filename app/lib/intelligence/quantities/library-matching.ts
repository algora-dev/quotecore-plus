/** B363C: deterministic, read-only matching. Native rows must be obtained by a
 * trusted authenticated host; sidecars are proposed reviewed metadata, not DB
 * fields. Names and aliases never override a compatibility failure. */
import type { LibraryCatalogItem } from '../../smart-assistant/library-workflow/contracts';
import { auditLibraryNames, type NameRecord } from './library-naming';
import {
  reviewLibraryBindings,
  type CatalogItem,
  type CatalogSnapshot,
  type Requirement,
  type ReviewSelection,
  type ItemKind,
} from './multi-library-review';
import type { PhysicalLedger, Basis, Unit } from './physical-ledger';
import { parseScope, sameScope, type JobScope } from '../contracts/evidence';
import { ensure, id, text, hash, unique, choice, record, integer } from '../contracts/validation';
import { digest, canonicalJson } from '../policy/approval';
const key = (x: { libraryId: string; itemId: string }) => JSON.stringify([x.libraryId, x.itemId]);
const nativeKey = (x: LibraryCatalogItem) => key({ libraryId: x.collectionId, itemId: x.id });
const profileRequired = (x: { kind: ItemKind; system: string; concept: string }) =>
  x.kind === 'product' && x.system === 'longrun' && ['cover', 'roof_area'].includes(x.concept);
const normalized = (s: string) => s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
const words = (s: string) =>
  new Set(
    s
      .normalize('NFKC')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
  );
const label = (s: string) => [...words(s)].join(' ');
const keys = [
  'profile',
  'specification',
  'manufacturer',
  'supplier',
  'region',
  'serviceScope',
] as const;
export type Attributes = Partial<Record<(typeof keys)[number], string>>;
export type Inclusion = { kind: ItemKind; concept: string };
export type ReviewedItem = {
  item: CatalogItem;
  nativeHash: string;
  trade: string;
  aliases: string[];
  attributes: Attributes;
  inclusions: Inclusion[] | null;
};
export type NativePacket = {
  scope: JobScope;
  epoch: string;
  complete: boolean;
  rows: LibraryCatalogItem[];
};
export type MatchDetail = { requirementId: string; description: string; attributes: Attributes };
export type ApprovedAlias = {
  companyId: string;
  description: string;
  signature: string;
  libraryId: string;
  itemId: string;
  itemFingerprint: string;
};
function attributes(v: Attributes) {
  record(v, 'attributes', keys);
  for (const val of Object.values(v)) text(val, 'attribute', 200);
  return v;
}
function compatible(required: Attributes, actual: Attributes) {
  return Object.entries(required)
    .filter(
      ([k, v]) =>
        actual[k as keyof Attributes] === undefined ||
        normalized(actual[k as keyof Attributes]!) !== normalized(v!),
    )
    .map(([k]) => k);
}
function inclusionKey(x: Inclusion) {
  return JSON.stringify([x.kind, x.concept]);
}
function validateItem(i: CatalogItem) {
  record(i, 'reviewed item', [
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
  choice(i.kind, 'kind', ['product', 'labour', 'service']);
  choice(i.basis, 'basis', [
    'projected-area',
    'gross-surface',
    'net-surface',
    'known-opening-surface',
    'complete-opening-surface',
    'projected-length',
    'physical-length',
    'pitch',
    'opening-count',
  ]);
  choice(i.unit, 'unit', ['m2', 'm', 'deg', 'each']);
  ensure(typeof i.active === 'boolean', 'active');
  if (i.ruleHash !== null) hash(i.ruleHash, 'rule hash');
}
function validateInclusions(v: Inclusion[] | null) {
  if (v === null) return;
  ensure(Array.isArray(v) && v.length <= 30, 'included components');
  unique(
    v,
    (x) => {
      record(x, 'inclusion', ['kind', 'concept']);
      choice(x.kind, 'kind', ['product', 'labour', 'service']);
      id(x.concept, 'concept');
      return inclusionKey(x);
    },
    'duplicate inclusion',
  );
}
const detached = <T>(x: T): T => JSON.parse(canonicalJson(x));
export function projectNativeCatalog(
  scope: JobScope,
  packet: NativePacket,
  metadata: ReviewedItem[],
) {
  const s = parseScope(scope);
  ensure(sameScope(s, parseScope(packet.scope)), 'native scope');
  ensure(packet.complete === true, 'incomplete authorized catalog');
  id(packet.epoch, 'catalog epoch');
  ensure(Array.isArray(packet.rows) && packet.rows.length <= 1000, 'native inventory');
  unique(packet.rows, nativeKey, 'native identity');
  ensure(Array.isArray(metadata) && metadata.length <= 1000, 'metadata inventory');
  unique(metadata, (m) => key(m.item), 'metadata identity');
  const byId = new Map(packet.rows.map((r) => [nativeKey(r), r]));
  const metadataById = new Map(metadata.map((m) => [key(m.item), m]));
  for (const m of metadata) {
    record(m, 'review metadata', [
      'item',
      'nativeHash',
      'trade',
      'aliases',
      'attributes',
      'inclusions',
    ]);
    validateItem(m.item);
    ensure(byId.has(key(m.item)), 'metadata outside authorized rows');
    hash(m.nativeHash, 'native hash');
    text(m.trade, 'trade', 200);
    attributes(m.attributes);
    validateInclusions(m.inclusions);
    ensure(Array.isArray(m.aliases) && m.aliases.length <= 19, 'aliases');
    m.aliases.forEach((a) => text(a, 'alias', 200));
  }
  const excluded: { libraryId: string; itemId: string; reason: string }[] = [];
  const entries: {
    item: CatalogItem;
    name: NameRecord;
    attributes: Attributes;
    inclusions: Inclusion[] | null;
    fingerprint: string;
  }[] = [];
  for (const r of packet.rows) {
    id(r.id, 'item');
    id(r.collectionId, 'library');
    text(r.name, 'native name', 200);
    text(r.collectionName, 'native library name', 200);
    if (r.callName !== null) text(r.callName, 'call name', 200);
    const m = metadataById.get(nativeKey(r));
    const reject = (reason: string) =>
      excluded.push({ libraryId: r.collectionId, itemId: r.id, reason });
    if (r.active !== true) {
      reject('inactive');
      continue;
    }
    if (!m) {
      reject('reviewed-metadata-missing');
      continue;
    }
    if (digest(r) !== m.nativeHash) {
      reject('native-row-changed');
      continue;
    }
    if (
      m.item.active !== true ||
      !r.conceptKey ||
      r.conceptKey !== m.item.concept ||
      r.unit !== m.item.unit
    ) {
      reject('native-concept-or-unit-mismatch');
      continue;
    }
    // Native unit alone is not enough: a projected vs true surface basis and the
    // exact rule hash must come from separately reviewed quantity metadata.
    if (m.item.ruleHash === null) {
      reject('quantity-rule-missing');
      continue;
    }
    const name: NameRecord = {
      libraryId: r.collectionId,
      itemId: r.id,
      libraryName: r.collectionName,
      itemName: r.name,
      aliases: [...new Set([...(r.callName ? [r.callName] : []), ...m.aliases])],
      trade: m.trade,
      system: m.item.system,
      concept: m.item.concept,
      profile: m.attributes.profile ?? null,
      specification: m.attributes.specification ?? null,
      unit: m.item.unit,
      kind: m.item.kind,
    };
    entries.push({
      item: m.item,
      name,
      attributes: m.attributes,
      inclusions: m.inclusions,
      fingerprint: digest({ native: r, metadata: m }),
    });
  }
  entries.sort((a, b) => key(a.item).localeCompare(key(b.item)));
  excluded.sort((a, b) => key(a).localeCompare(key(b)));
  const catalog: CatalogSnapshot = {
    scope: s,
    epoch: packet.epoch,
    items: entries.map((x) => x.item),
  };
  const result = {
    catalog,
    entries,
    excluded,
    namingAudit: auditLibraryNames(entries.map((x) => x.name)),
    writeAuthorized: false as const,
  };
  return detached({ ...result, fingerprint: digest(result) });
}
export type Projection = ReturnType<typeof projectNativeCatalog>;
function signature(q: Requirement, d: MatchDetail, basis: Basis, unit: Unit) {
  return digest({
    kind: q.kind,
    concept: q.concept,
    system: q.system,
    basis,
    unit,
    attributes: d.attributes,
  });
}
export function rankLibraryMatches(
  scope: JobScope,
  ledger: PhysicalLedger,
  head: string,
  p: Projection,
  details: MatchDetail[],
  requirements: Requirement[],
  approved: ApprovedAlias[] = [],
) {
  const { fingerprint, ...payload } = p;
  ensure(digest(payload) === fingerprint, 'catalog projection changed');
  const review = reviewLibraryBindings(scope, ledger, head, p.catalog, requirements);
  ensure(details.length === requirements.length, 'requirement details coverage');
  unique(details, (d) => id(d.requirementId, 'requirement detail'), 'detail IDs');
  ensure(approved.length <= 1000, 'approved aliases');
  for (const a of approved) {
    record(a, 'approved alias', [
      'companyId',
      'description',
      'signature',
      'libraryId',
      'itemId',
      'itemFingerprint',
    ]);
    ensure(id(a.companyId, 'alias company') === review.scope.companyId, 'alias company scope');
    text(a.description, 'approved label', 200);
    hash(a.signature, 'signature');
    hash(a.itemFingerprint, 'item fingerprint');
    id(a.libraryId, 'library');
    id(a.itemId, 'item');
  }
  const rows = review.rows.map((row) => {
    const q = row.requirement;
    const d = details.find((x) => x.requirementId === q.id);
    ensure(d, 'missing detail');
    text(d.description, 'description', 200);
    attributes(d.attributes);
    const sig = signature(q, d, row.physical.basis, row.physical.unit);
    const candidates = row.options
      .map((item) => {
        const e = p.entries.find((e) => key(e.item) === key(item))!;
        const missingOrConflicting = compatible(d.attributes, e.attributes);
        const names = [e.name.itemName, ...e.name.aliases];
        const exact = names.some((n) => label(n) === label(d.description));
        const query = words(d.description);
        const overlap = Math.max(
          0,
          ...names.map((n) => [...words(n)].filter((w) => query.has(w)).length),
        );
        const learned = approved.some(
          (a) =>
            a.signature === sig &&
            label(a.description) === label(d.description) &&
            key(a) === key(item) &&
            a.itemFingerprint === e.fingerprint,
        );
        const issues = [
          ...missingOrConflicting.map((k) => 'attribute:' + k),
          ...(e.inclusions === null ? ['bundle-scope-unknown'] : []),
          ...(profileRequired(q) && (!d.attributes.profile || !e.attributes.profile)
            ? ['longrun-profile-unestablished']
            : []),
        ];
        return {
          item,
          name: e.name.itemName,
          libraryName: e.name.libraryName,
          issues,
          eligible: issues.length === 0,
          discoveryScore: (learned ? 100 : 0) + (exact ? 20 : 0) + overlap,
          learned,
          exact,
          itemFingerprint: e.fingerprint,
        };
      })
      .sort(
        (a, b) =>
          Number(b.eligible) - Number(a.eligible) ||
          b.discoveryScore - a.discoveryScore ||
          key(a.item).localeCompare(key(b.item)),
      );
    const nearMatches = p.entries
      .filter(
        (e) => !row.options.some((i) => key(i) === key(e.item)) && e.item.concept === q.concept,
      )
      .map((e) => ({
        libraryId: e.item.libraryId,
        itemId: e.item.itemId,
        name: e.name.itemName,
        libraryName: e.name.libraryName,
        issues: [
          ...(e.item.kind !== q.kind ? ['kind'] : []),
          ...(e.item.system !== q.system ? ['system'] : []),
          ...(e.item.basis !== row.physical.basis ? ['basis'] : []),
          ...(e.item.unit !== row.physical.unit ? ['unit'] : []),
        ],
        eligible: false as const,
      }));
    const eligible = candidates.filter((c) => c.eligible);
    const state =
      row.state === 'measurement-held'
        ? 'measurement-held'
        : eligible.length === 0
          ? 'no-verified-match'
          : eligible.length === 1
            ? 'unique-compatible'
            : 'multiple-compatible';
    return {
      requirement: q,
      physical: row.physical,
      description: d.description,
      signature: sig,
      candidates,
      nearMatches,
      state,
      recommended: state === 'unique-compatible' ? eligible[0].item : null,
      newItemDraft:
        state === 'no-verified-match'
          ? {
              name: [d.description, q.system, q.kind, row.physical.unit].join(' — '),
              concept: q.concept,
              system: q.system,
              kind: q.kind,
              basis: row.physical.basis,
              unit: row.physical.unit,
              attributes: d.attributes,
              sourceEvidence: q.sourceEvidence,
              ruleReviewRequired: true as const,
              createAuthorized: false as const,
            }
          : null,
      question:
        state === 'measurement-held'
          ? 'Resolve the physical measurement first.'
          : state === 'no-verified-match'
            ? 'Review the specification or suggest a new library component.'
            : state === 'multiple-compatible'
              ? 'Choose among compatible products or services.'
              : null,
    };
  });
  const result = {
    scope: review.scope,
    measurementHead: head,
    catalogFingerprint: p.fingerprint,
    catalogHash: review.catalogHash,
    requirementsHash: review.requirementsHash,
    excludedNative: p.excluded,
    rows,
    pricingAuthorized: false as const,
    writeAuthorized: false as const,
    quantityApproved: false as const,
  };
  return detached({ ...result, fingerprint: digest(result) });
}
/** A reviewed choice is rechecked against a fresh match result, then the native
 * B363A binding. Bundles with shared geometry atoms cannot silently double-count. */
export function reviewRankedChoices(
  scope: JobScope,
  ledger: PhysicalLedger,
  head: string,
  p: Projection,
  details: MatchDetail[],
  requirements: Requirement[],
  matchFingerprint: string,
  choices: ReviewSelection['choices'],
  approved: ApprovedAlias[] = [],
) {
  const match = rankLibraryMatches(scope, ledger, head, p, details, requirements, approved);
  ensure(match.fingerprint === matchFingerprint, 'stale matching review');
  const selection: ReviewSelection = {
    measurementHead: head,
    catalogHash: match.catalogHash,
    requirementsHash: match.requirementsHash,
    choices,
  };
  const occupied = new Map<string, string>();
  const coverage: { part: string; features: string[]; bundled: boolean; requirementId: string }[] =
    [];
  for (const c of choices) {
    const row = match.rows.find((r) => r.requirement.id === c.requirementId);
    ensure(row && row.state !== 'measurement-held', 'held requirement');
    const candidate = row.candidates.find(
      (x) =>
        key(x.item) === key(c) &&
        x.item.itemRevision === c.itemRevision &&
        x.item.libraryRevision === c.libraryRevision,
    );
    ensure(candidate?.eligible, 'incompatible choice');
    const entry = p.entries.find((e) => key(e.item) === key(c))!;
    ensure(entry.inclusions !== null, 'unknown bundle coverage');
    const included = [
      { kind: row.requirement.kind, concept: row.requirement.concept },
      ...entry.inclusions,
    ];
    unique(included, inclusionKey, 'self-inclusive bundle');
    for (const [index, part] of included.entries()) {
      const features = row.physical.features.length
        ? row.physical.features
        : ['row:' + row.physical.id];
      const partKey = inclusionKey(part);
      const domains = new Set(features.map((f) => f.split(':')[0]));
      for (const prior of coverage.filter((x) => x.part === partKey)) {
        if (index > 0 || prior.bundled) {
          const oldDomains = new Set(prior.features.map((f) => f.split(':')[0]));
          ensure(
            domains.size === 1 &&
              oldDomains.size === 1 &&
              [...domains][0] === [...oldDomains][0] &&
              !domains.has('row'),
            'bundle coverage cannot be compared across quantity scopes',
          );
        }
      }
      for (const feature of features) {
        const k = JSON.stringify([part.kind, part.concept, feature]);
        ensure(!occupied.has(k), 'bundled component overlaps another selection');
        occupied.set(k, c.requirementId);
      }
      coverage.push({
        part: partKey,
        features,
        bundled: index > 0,
        requirementId: c.requirementId,
      });
    }
  }
  return reviewLibraryBindings(scope, ledger, head, p.catalog, requirements, selection);
}

/** The trusted server must implement these callbacks using fresh authenticated
 * access, the existing readAssistantLibraryCatalog/readWorkflowEpoch functions,
 * and separately reviewed metadata. No client-supplied packet may enter here.
 * Epoch checks bracket the complete retrieval; native rows are never silently
 * truncated. An epoch is a change detector, not an authorization credential. */
export async function readMatchingProjection(
  scope: JobScope,
  host: {
    assertAuthorized: (s: JobScope) => Promise<void>;
    readEpoch: (s: JobScope) => Promise<number>;
    readNative: (s: JobScope) => Promise<LibraryCatalogItem[]>;
    readReviewedMetadata: (
      s: JobScope,
      rows: readonly LibraryCatalogItem[],
    ) => Promise<ReviewedItem[]>;
  },
) {
  const s = parseScope(scope);
  await host.assertAuthorized(s);
  const before = integer(await host.readEpoch(s), 'native epoch', 1);
  const rows = detached(await host.readNative(s));
  ensure(rows.length <= 1000, 'native inventory');
  const meta = await host.readReviewedMetadata(s, detached(rows));
  await host.assertAuthorized(s);
  ensure(
    integer(await host.readEpoch(s), 'native epoch', 1) === before,
    'native catalogue changed during read',
  );
  return projectNativeCatalog(s, { scope: s, epoch: String(before), complete: true, rows }, meta);
}
