/** Naming readiness advisory, not a semantic matcher or catalog migration.
 * Names/aliases improve discoverability; structured fields remain authoritative. */
import { ensure, id, text, unique, record } from '../contracts/validation';
export type NameRecord = {
  libraryId: string;
  itemId: string;
  libraryName: string;
  itemName: string;
  aliases: string[];
  trade: string;
  system: string;
  concept: string;
  profile: string | null;
  specification: string | null;
  unit: string;
  kind: 'product' | 'labour' | 'service';
};
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const generic = new Set([
  'item',
  'product',
  'material',
  'service',
  'labour',
  'labor',
  'roofing',
  'roof',
  'misc',
  'standard',
  'default',
  'other',
  'general',
  'library',
  'new library',
  'new item',
]);
export function auditLibraryNames(items: NameRecord[]) {
  ensure(Array.isArray(items) && items.length <= 1000, 'naming inventory');
  unique(
    items,
    (x) => JSON.stringify([id(x.libraryId, 'library'), id(x.itemId, 'item')]),
    'item IDs',
  );
  const names = new Map<string, Set<string>>(),
    libraries = new Map<string, string>();
  for (const i of items) {
    record(i, 'name record', [
      'libraryId',
      'itemId',
      'libraryName',
      'itemName',
      'aliases',
      'trade',
      'system',
      'concept',
      'profile',
      'specification',
      'unit',
      'kind',
    ]);
    for (const v of [i.libraryName, i.itemName, i.trade, i.system, i.concept, i.unit])
      text(v, 'metadata', 200);
    ensure(['product', 'labour', 'service'].includes(i.kind), 'item kind');
    for (const v of [i.profile, i.specification]) if (v !== null) text(v, 'detail', 200);
    ensure(Array.isArray(i.aliases) && i.aliases.length <= 20, 'aliases');
    const key = JSON.stringify([i.libraryId, i.itemId]);
    const lib = normalize(i.libraryName);
    ensure(
      !libraries.has(i.libraryId) || libraries.get(i.libraryId) === lib,
      'inconsistent library name',
    );
    libraries.set(i.libraryId, lib);
    for (const n of [i.itemName, ...i.aliases]) {
      const label = normalize(text(n, 'name or alias', 200));
      ensure(label.length > 0, 'empty normalized label');
      const set = names.get(label) ?? new Set();
      set.add(key);
      names.set(label, set);
    }
  }
  return items.map((i) => {
    const issues: string[] = [];
    if (generic.has(normalize(i.libraryName)) || normalize(i.libraryName).length < 3)
      issues.push('generic-library-name');
    if (generic.has(normalize(i.itemName)) || normalize(i.itemName).length < 3)
      issues.push('generic-item-name');
    if ([i.itemName, ...i.aliases].some((n) => (names.get(normalize(n))?.size ?? 0) > 1))
      issues.push('shared-name-or-alias');
    if (i.kind === 'product' && i.system === 'longrun' && !i.profile)
      issues.push('profile-missing');
    if (i.kind === 'product' && !i.specification) issues.push('specification-missing');
    return {
      libraryId: i.libraryId,
      itemId: i.itemId,
      issues,
      suggestedName: [
        i.trade,
        i.system,
        i.concept,
        i.profile,
        i.specification,
        i.kind === 'product' ? null : i.kind,
        i.unit,
      ]
        .filter(Boolean)
        .join(' — '),
      automaticMatchAuthorized: false as const,
    };
  });
}
