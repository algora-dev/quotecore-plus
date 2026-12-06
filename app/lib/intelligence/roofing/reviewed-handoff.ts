/** Frozen, read-only candidate transfer to the EXISTING native measurement
 * import review. Quantities are physical (actual), not waste-adjusted or packs.
 * No commercial write/price authority and no new estimator. */
import { ensure } from '../contracts/validation';
import { digest } from '../policy/approval';
import { isUuid } from '../../smart-assistant/v2/contracts';
import type { CostPreview } from './native-cost-review';
export function reviewedHandoff(p: CostPreview, quoteId: string) {
  ensure(
    isUuid(quoteId) &&
      p.lines.length > 0 &&
      p.commercialAuthorized === false &&
      p.quantityApproved === false,
    'candidate transfer only',
  );
  const key = digest({ namespace: 'qc.reviewed-roof-import.v1', company: p.company, quoteId });
  const id = `${key.slice(0, 8)}-${key.slice(8, 12)}-8${key.slice(13, 16)}-a${key.slice(17, 20)}-${key.slice(20, 32)}`;
  const sourceName = `Intelligence candidate ${p.fingerprint} ${p.jobId} ${p.jobRevision + 1} ${p.source}`;
  const lines = p.lines.map((l, i) => {
    const value = l.physical.value;
    ensure(
      typeof value === 'number' &&
        Number.isFinite(value) &&
        value > 0 &&
        ['m2', 'm'].includes(l.physical.unit) &&
        isUuid(l.componentId),
      'physical transfer quantity',
    );
    const unit = l.physical.unit === 'm2' ? 'm²' : 'm',
      kind = l.physical.unit === 'm2' ? ('area' as const) : ('lineal' as const);
    return {
      source_index: i + 1,
      source_excerpt: `Candidate ${p.sourceHash}; measurement ${p.sourceFingerprint}; ${l.requirement}; component ${l.componentRevision}; review ${p.fingerprint}`,
      status: 'candidate' as const,
      line_data: {
        label: l.name.slice(0, 180),
        unit,
        unitGuessed: false,
        kind,
        entries: [{ value }],
        matchedComponentId: l.componentId,
        matchedName: l.name.slice(0, 180),
        matchConfidence: 'high' as const,
        matchOrigin: 'user' as const,
        basisOverride: 'actual' as const,
        combineEntries: false,
        split: null,
        warnings: [
          'Conditional measurement, not verified takeoff. Check component, physical quantity, current native cost and missing scope before adding.',
        ],
      },
    };
  });
  return { id, sourceName, lines, unresolved: p.unresolved.length, complete: false as const };
}

/** A saved native import is only a pointer to the exact private review, not a price authority. */
export function parseReviewedHandoffName(name: unknown) {
  ensure(typeof name === 'string', 'native handoff receipt');
  const m =
    /^Intelligence candidate ([a-f0-9]{64}) ([a-f0-9-]{36}) ([1-9][0-9]{0,9}) (pdf|model)$/.exec(
      name,
    );
  ensure(
    m &&
      isUuid(m[2]) &&
      Number.isSafeInteger(Number(m[3])) &&
      Number(m[3]) > 1 &&
      Number(m[3]) <= 2147483647,
    'old or invalid Intelligence import; remove the uncommitted import and prepare it again',
  );
  return {
    fingerprint: m[1],
    jobId: m[2],
    revision: Number(m[3]),
    source: m[4] as 'pdf' | 'model',
  };
}
