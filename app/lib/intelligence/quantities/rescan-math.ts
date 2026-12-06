/** Browser-safe exact decimal repeatability math. No server evidence or crypto imports. */
import { ensure, record } from '../contracts/validation';
import type { QuantityRow } from './physical-ledger';
export const RESCAN_LIMIT_PERCENT = 1 as const;
export const RESCAN_MAX_PERCENT = 100 as const;
export type RescanPolicy = { limitPercent: number; reason?: string };
/** Review-only policy. Explicit rationale for relaxing the recommended target.
 * The policy cannot waive missing features, counts, provenance or approval. */
export function parseRescanPolicy(value: unknown = undefined): RescanPolicy {
  if (value === undefined) return { limitPercent: RESCAN_LIMIT_PERCENT };
  const r = record(value, 'rescan policy', ['limitPercent', 'reason']);
  ensure(
    typeof r.limitPercent === 'number' &&
      Number.isFinite(r.limitPercent) &&
      r.limitPercent >= 0 &&
      r.limitPercent <= RESCAN_MAX_PERCENT,
    'rescan tolerance 0–100 percent',
  );
  const limitPercent = r.limitPercent === 0 ? 0 : r.limitPercent;
  let reason: string | undefined;
  if (r.reason !== undefined) {
    ensure(
      typeof r.reason === 'string' &&
        r.reason.trim().length > 0 &&
        r.reason.length <= 500 &&
        !/[\u0000-\u001f\u007f]/.test(r.reason),
      'rescan policy reason',
    );
    reason = r.reason.trim();
  }
  ensure(
    limitPercent <= RESCAN_LIMIT_PERCENT || reason,
    'reason required above recommended 1 percent',
  );
  return { limitPercent, ...(reason ? { reason } : {}) };
}
// Decimal representation of the finite JS input, not rounded display values.
// Exact comparison avoids floating boundary errors, e.g. 1 vs 1.01.
function decimal(n: number) {
  const [m, e = '0'] = n.toString().split('e');
  const [whole, fraction = ''] = m.split('.');
  return { v: BigInt(whole + fraction), exp: Number(e) - fraction.length };
}
export function compareRescanValues(
  a: number,
  b: number,
  unit: QuantityRow['unit'] | 'px' | 'mm',
  limitPercent: number = RESCAN_LIMIT_PERCENT,
) {
  ensure(
    typeof limitPercent === 'number' &&
      Number.isFinite(limitPercent) &&
      limitPercent >= 0 &&
      limitPercent <= RESCAN_MAX_PERCENT,
    'rescan tolerance 0–100 percent',
  );
  ensure(Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b >= 0, 'rescan value');
  if (unit === 'each') ensure(Number.isSafeInteger(a) && Number.isSafeInteger(b), 'rescan count');
  if (a === b) return { within: true, percent: 0 };
  const lo = Math.min(a, b),
    hi = Math.max(a, b);
  if (lo === 0) return { within: false, percent: null };
  const x = decimal(lo),
    y = decimal(hi),
    e = Math.min(x.exp, y.exp),
    l = x.v * BigInt(10) ** BigInt(x.exp - e),
    h = y.v * BigInt(10) ** BigInt(y.exp - e);
  const percent = ((hi - lo) / lo) * 100;
  const t = decimal(limitPercent),
    n = t.exp >= 0 ? t.v * BigInt(10) ** BigInt(t.exp) : t.v,
    d = t.exp < 0 ? BigInt(10) ** BigInt(-t.exp) : BigInt(1);
  return {
    within: unit !== 'each' && (h - l) * BigInt(100) * d <= l * n,
    percent: Number.isFinite(percent) ? percent : null,
  };
}
