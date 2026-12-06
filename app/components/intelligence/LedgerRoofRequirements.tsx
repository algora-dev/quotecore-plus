'use client';
import { QcSurface } from '../ui/v2/QcSurface';
import type { reviewLedgerRoof } from '../../lib/intelligence/roofing/ledger-review';
const fmt = (v: number | null, u: string) =>
  v === null
    ? 'Not established'
    : `${v.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${u === 'm2' ? 'm²' : u}`;
/** Same functional requirements as the owner job review. Advisory only; no
 * cross-job import, scope save, price selection or independent approval here. */
export function LedgerRoofRequirements({
  review,
}: {
  review: ReturnType<typeof reviewLedgerRoof>;
}) {
  const { roof, requirements, manualReadings } = review;
  return (
    <QcSurface className="p-4 space-y-3">
      <h3 className="font-semibold">Roofing scope checklist</h3>
      <p>
        Common roofing requirements · v{review.requirementsVersion} · measurement revision{' '}
        {review.ledgerRevision}
      </p>
      <p>
        {requirements.filter((r) => r.quantity === null).length} of {requirements.length}{' '}
        requirements have no established physical basis. All scope decisions remain unconfirmed in
        this quote review. The native library review below uses its existing supplied requirements;
        this checklist does not add or price items.
      </p>
      <details>
        <summary>Review all {requirements.length} roofing requirements</summary>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                <th className="p-2">Requirement</th>
                <th className="p-2">Candidate physical basis</th>
              </tr>
            </thead>
            <tbody>
              {requirements.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="p-2 align-top">
                    <strong>{r.label}</strong>
                    <p>{r.detail}</p>
                  </td>
                  <td className="p-2 align-top">
                    {r.quantity ? fmt(r.quantity.value, r.quantity.unit) : 'Not established'}
                    <p>{r.reason}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <details>
        <summary>Source evidence and manual observations ({manualReadings.length})</summary>
        <p>
          {roof.locator} · {roof.frame}
        </p>
        <p>
          Measurement head: <span className="break-all">{review.ledgerHead}</span>
        </p>
        {review.sourceDocuments.map((s) => (
          <p key={s.id}>
            {s.id} · {s.kind} · page {s.pageIndex + 1} · revision {s.revision} ·{' '}
            <span className="break-all">{s.documentHash}</span>
          </p>
        ))}
        <p>
          Scope evidence: {review.scopeCitation.sourceId} · {review.scopeCitation.locator} ·{' '}
          {review.scopeCitation.raw}
        </p>
        {manualReadings.map((r) => (
          <p key={r.id}>
            {r.original} · {r.value === null ? 'Not established' : fmt(r.value, r.unit)} · {r.basis}{' '}
            · {r.sourceId}: {r.locator} · calibration {r.calibrationRef ?? 'not supplied'}
          </p>
        ))}
        {roof.findings.map((f, i) => (
          <p key={i}>{f}</p>
        ))}
      </details>
    </QcSurface>
  );
}
