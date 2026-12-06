'use client';
import { LedgerRoofRequirements } from './LedgerRoofRequirements';
import type { reviewLedgerRoof } from '../../lib/intelligence/roofing/ledger-review';
import { useId, useRef, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import { QcSurface, QcNotice } from '../ui/v2/QcSurface';
import { QcInput, QcField } from '../ui/v2/QcField';
import type { NativeReviewRequest } from '../../lib/intelligence/quantities/native-mount';
import type { ReviewSettings } from '../../lib/intelligence/quantities/review-settings';
import type { RescanInvestigation } from '../../lib/intelligence/quantities/rescan-investigation';
import type {
  UnifiedReviewResult,
  LibraryDecision,
} from '../../lib/intelligence/quantities/unified-review';
import type { RescanReport } from '../../lib/intelligence/quantities/rescan-evidence';
type NativeReviewResult = UnifiedReviewResult & {
  repeatability?: RescanReport;
  investigation?: RescanInvestigation;
  settings?: ReviewSettings;
  standardRoofing?: ReturnType<typeof reviewLedgerRoof>;
};
import type { ItemChoice } from '../../lib/intelligence/quantities/multi-library-review';
const fmt = (v: number | null | undefined, u: string) =>
  v == null
    ? 'Not established'
    : `${v.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${u}`;
const key = (i: { libraryId: string; itemId: string }) => JSON.stringify([i.libraryId, i.itemId]);
/** Read-only review UI. The host callback must execute runUnifiedReview with
 * fresh authenticated inputs; no raw snapshots, rules or scope from the UI.
 * Key the component by job identity. Remount on host navigation. */
export function UnifiedQuantityReview({
  initial,
  request,
  originalDrawing,
}: {
  initial: NativeReviewResult;
  request: (choices: NativeReviewRequest) => Promise<NativeReviewResult>;
  originalDrawing?: {
    url: string;
    rasterSha256: string;
    revision: string;
    viewId: string;
    width: number;
    height: number;
  };
}) {
  const [result, setResult] = useState(initial),
    [choices, setChoices] = useState<Record<string, string>>({}),
    [methods, setMethods] = useState<Record<string, string>>({}),
    [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [stale, setStale] = useState(false),
    [decision, setDecision] = useState<LibraryDecision | null>(null);
  const inFlight = useRef(false),
    toleranceId = useId(),
    reasonId = useId();
  const [tolerance, setTolerance] = useState(String(initial.repeatability?.limitPercent ?? 1)),
    [reason, setReason] = useState(initial.repeatability?.policy.reason ?? '');
  const rescan = result.repeatability,
    limit = Number(tolerance),
    policyValid =
      tolerance.trim() !== '' &&
      Number.isFinite(limit) &&
      limit >= 0 &&
      limit <= 100 &&
      reason.length <= 500 &&
      !/[\u0000-\u001f\u007f]/.test(reason) &&
      (limit <= 1 || reason.trim() !== ''),
    policyDirty =
      !!rescan &&
      (limit !== rescan.limitPercent ||
        tolerance.trim() === '' ||
        reason.trim() !== (rescan.policy.reason ?? ''));
  const rescanHeld =
    !!rescan &&
    (rescan.state !== 'within-tolerance' || !rescan.artifactBytesVerified || policyDirty);
  const v = result.view,
    g = v.measurement.geometry,
    points = g.footprints.flatMap((f) => f.points),
    minX = Math.min(0, ...points.map((p) => p.x)),
    minY = Math.min(0, ...points.map((p) => p.y)),
    maxX = Math.max(1, ...points.map((p) => p.x)),
    maxY = Math.max(1, ...points.map((p) => p.y)),
    pad = Math.max(maxX - minX, maxY - minY) * 0.06;
  const poly = (p: { x: number; y: number }[]) => p.map((x) => `${x.x},${x.y}`).join(' ');
  const verified =
    originalDrawing &&
    originalDrawing.rasterSha256 === g.rasterSha256 &&
    originalDrawing.revision === g.revision &&
    originalDrawing.viewId === g.planViewId &&
    originalDrawing.width === g.sourceWidth &&
    originalDrawing.height === g.sourceHeight;
  const submit = async (r: NativeReviewRequest, next: LibraryDecision | null, inherit = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError('');
    try {
      const fresh = await request(
        rescan && !inherit
          ? {
              ...r,
              ...(r.rescanPolicy
                ? { rescanPolicy: r.rescanPolicy }
                : result.settings && result.settings.source !== 'session'
                  ? {}
                  : { rescanPolicy: rescan.policy }),
            }
          : r,
      );
      setResult(fresh);
      if (fresh.repeatability) {
        setTolerance(String(fresh.repeatability.limitPercent));
        setReason(fresh.repeatability.policy.reason ?? '');
      }
      setDecision(next);
      setStale(false);
      if (!r.library) {
        setChoices({});
        setMethods({});
      }
    } catch {
      setError(
        'Review is unavailable or inputs changed. Refresh the evidence before continuing. Nothing was approved.',
      );
      setStale(true);
      setDecision(null);
      setMethods({});
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };
  const library = () => {
    if (rescanHeld) return;
    const selected: ItemChoice[] = v.matching.rows.flatMap((row) => {
      const c = row.candidates.find(
        (c) => c.eligible && key(c.item) === choices[row.requirement.id],
      );
      return c
        ? [
            {
              requirementId: row.requirement.id,
              libraryId: c.item.libraryId,
              itemId: c.item.itemId,
              libraryRevision: c.item.libraryRevision,
              itemRevision: c.item.itemRevision,
            },
          ]
        : [];
    });
    const d = { context: v.context, choices: selected };
    setMethods({});
    void submit({ library: d }, d);
  };
  const selectMethods = () => {
    if (rescanHeld || !decision || !result.scenarios) return;
    void submit(
      {
        library: decision,
        method: {
          scenarioFingerprint: result.scenarios.reviewFingerprint,
          choices: Object.entries(methods)
            .filter(([, id]) => id)
            .map(([requirementId, methodId]) => ({ requirementId, methodId })),
        },
      },
      decision,
    );
  };
  if (stale)
    return (
      <section className="space-y-4 text-sm" aria-label="Unavailable Intelligence review">
        <QcNotice tone="danger" role="alert">
          {error}
        </QcNotice>
        <p>
          Previous review details are hidden until current access and evidence are checked again.
        </p>
        <QcButton variant="secondary" pending={pending} onClick={() => void submit({}, null)}>
          Refresh review
        </QcButton>
      </section>
    );
  return (
    <section className="space-y-4 text-sm" aria-label="Unified Intelligence quantity review">
      <QcNotice tone="warning">
        Review only. Geometry, product rules and scope are not independently accepted. No purchase,
        pricing or write authority.
      </QcNotice>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Intelligence review</h2>
          <p>
            Measurement revision {v.measurement.revision} · {g.state} · {g.scaleStatus}
          </p>
        </div>
        <QcButton variant="secondary" pending={pending} onClick={() => void submit({}, null)}>
          Refresh review
        </QcButton>
      </div>
      {rescan && (
        <QcSurface className="p-4 space-y-3">
          <h3 className="font-semibold">
            Rescan repeatability — active tolerance {rescan.limitPercent}%
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <QcField
              label="Rescan tolerance (%)"
              htmlFor={toleranceId}
              help="Recommended 1%; editable from 0 to 100 for this review."
            >
              <QcInput
                id={toleranceId}
                type="number"
                min={0}
                max={100}
                step="any"
                value={tolerance}
                disabled={pending}
                onChange={(e) => {
                  setTolerance(e.target.value);
                  setDecision(null);
                  setMethods({});
                  setChoices({});
                }}
              />
            </QcField>
            <QcField
              label="Reason for tolerance change"
              htmlFor={reasonId}
              help="Required above 1%. This does not approve quantities."
            >
              <QcInput
                id={reasonId}
                type="text"
                maxLength={500}
                value={reason}
                disabled={pending}
                onChange={(e) => {
                  setReason(e.target.value);
                  setDecision(null);
                  setMethods({});
                  setChoices({});
                }}
              />
            </QcField>
          </div>
          <div className="flex flex-wrap gap-2">
            <QcButton
              variant="primary"
              pending={pending}
              disabled={!policyValid || !policyDirty}
              onClick={() =>
                void submit(
                  {
                    rescanPolicy: {
                      limitPercent: limit,
                      ...(reason.trim() ? { reason: reason.trim() } : {}),
                    },
                  },
                  null,
                )
              }
            >
              Apply tolerance and recheck
            </QcButton>
            <QcButton
              variant="secondary"
              pending={pending}
              disabled={rescan.limitPercent === 1 && !rescan.policy.reason && !policyDirty}
              onClick={() => void submit({ rescanPolicy: { limitPercent: 1 } }, null)}
            >
              Reset to 1%
            </QcButton>
            {result.settings && (
              <QcButton
                variant="secondary"
                pending={pending}
                onClick={() => void submit({}, null, true)}
              >
                Use inherited setting
              </QcButton>
            )}
          </div>
          {policyDirty && (
            <p role="status">
              Apply the edited setting before selecting calculation alternatives. Previous
              selections are cleared.
            </p>
          )}
          <p>
            Recommended 1% result: {rescan.defaultState}. Active setting: {rescan.limitPercent}%
            {rescan.policy.reason ? ` — ${rescan.policy.reason}` : ''}.{' '}
            {result.settings
              ? `Origin: ${result.settings.source}; inherited: ${result.settings.inheritedFrom} (${result.settings.inheritedPolicy.limitPercent}%). Session edits are not saved.`
              : 'Session review only; no saved company preference.'}
          </p>
          <QcNotice tone="warning">
            {rescan.state !== 'within-tolerance' || !rescan.artifactBytesVerified
              ? 'Held: comparable scan evidence within the active tolerance and retained evidence files are required.'
              : 'Within the active numerical tolerance; retained artifact bytes verified. Scan independence, native source equivalence and accuracy still require verification.'}
          </QcNotice>
          {rescan.limitPercent > 1 && (
            <QcNotice tone="warning">
              A relaxed tolerance is not the recommended 1% standard and does not waive any
              missing-feature, exact-count or source check.
            </QcNotice>
          )}
          <p>
            {rescan.scanCount} recorded scans · {rescan.comparisons} comparisons · counts must match
            exactly.
          </p>
          {(rescan.findings.length > 0 || rescan.defaultOnlyFindings.length > 0) && (
            <details open>
              <summary>Discrepancies to investigate</summary>
              {[...rescan.findings, ...rescan.defaultOnlyFindings].map((f, i) => (
                <p key={i}>
                  {f.feature} · {f.code} · {f.firstScan} / {f.secondScan}:{' '}
                  {fmt(f.first, f.unit ?? '')} vs {fmt(f.second, f.unit ?? '')}
                  {f.differencePercent === null ? '' : ` (${f.differencePercent.toPrecision(6)}%)`}
                </p>
              ))}
              {rescan.omittedFindings + rescan.omittedDefaultFindings > 0 && (
                <p>
                  {rescan.omittedFindings + rescan.omittedDefaultFindings} additional findings not
                  displayed.
                </p>
              )}
            </details>
          )}
          {result.investigation && (
            <details open>
              <summary>Targeted investigation plan ({result.investigation.tasks.length})</summary>
              <p>
                Source-linked recommendations only; no scan has been dispatched or measurement
                corrected.
              </p>
              {result.investigation.tasks.map((t) => (
                <div className="border-t py-2" key={`${t.kind}:${t.feature}`}>
                  <strong>{t.feature}</strong> · {t.blocking ? 'Requires verification' : 'Advisory'}
                  <p>{t.instruction}</p>
                  {t.targets.map((x) => (
                    <p key={JSON.stringify(x)}>
                      {x.sourceId} · {x.locator}
                    </p>
                  ))}
                </div>
              ))}
              {result.investigation.omittedTasks > 0 && (
                <p>{result.investigation.omittedTasks} additional tasks; inspect full evidence.</p>
              )}
            </details>
          )}
        </QcSurface>
      )}
      {error && (
        <QcNotice tone="danger" role="alert">
          {error}
        </QcNotice>
      )}
      <QcSurface className="p-4 space-y-3">
        <h3 className="font-semibold">1. Physical measurements</h3>
        <div className="grid gap-2 sm:grid-cols-3">
          {v.measurement.rows
            .filter((x) => ['roof:projection', 'roof:gross', 'roof:net'].includes(x.id))
            .map((x) => (
              <div key={x.id} className="rounded-lg border p-3">
                <p>{x.basis}</p>
                <p className="text-lg font-semibold">{fmt(x.value, x.unit)}</p>
                <p>{x.state}</p>
              </div>
            ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <figure>
            <figcaption>Original evidence — associated boundaries</figcaption>
            {verified ? (
              <svg
                role="img"
                aria-label="Original drawing and source boundaries"
                viewBox={`0 0 ${g.sourceWidth} ${g.sourceHeight}`}
                className="w-full"
              >
                <image href={originalDrawing!.url} width={g.sourceWidth} height={g.sourceHeight} />
                {g.faces.map((f) => (
                  <polygon
                    key={f.id}
                    points={poly(f.sourcePoints)}
                    fill="none"
                    stroke="#ea580c"
                    strokeWidth="2"
                  />
                ))}
              </svg>
            ) : (
              <p>Verified original raster not supplied.</p>
            )}
          </figure>
          <figure>
            <figcaption>Reconstructed geometry (metres, equal axes)</figcaption>
            <svg
              role="img"
              aria-label="Reconstructed roof"
              viewBox={`${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`}
              className="w-full max-h-80"
            >
              {g.footprints.map((f) => (
                <polygon
                  key={f.id}
                  points={poly(f.points)}
                  fill="#f1f5f9"
                  stroke="#64748b"
                  strokeWidth={pad * 0.04}
                />
              ))}
              {g.faces.map((f) => (
                <polygon
                  key={f.id}
                  points={poly(f.points)}
                  fill="#ffedd5"
                  stroke="#c2410c"
                  strokeWidth={pad * 0.04}
                >
                  <title>
                    {f.id}: {fmt(f.grossM2, 'm²')} · pitch {f.pitchDeg}°
                  </title>
                </polygon>
              ))}
              {g.openings.map((f) => (
                <polygon
                  key={f.id}
                  points={poly(f.points)}
                  fill="white"
                  stroke="#0369a1"
                  strokeWidth={pad * 0.04}
                />
              ))}
            </svg>
          </figure>
        </div>
        <details>
          <summary>Sources, dimensions, scan readings and findings</summary>
          <ul className="space-y-1">
            {v.measurement.sources.map((s) => (
              <li key={s.id}>
                {s.id} · {s.kind} · page {s.pageIndex + 1} · {s.revision}
              </li>
            ))}
            {v.measurement.dimensions.map((d) => (
              <li key={d.id}>
                {d.text} · {d.cite.sourceId} · {d.cite.locator}
              </li>
            ))}
            {v.measurement.rawReadings.map((r) => (
              <li key={r.id}>
                {r.original} · {r.locator} · calibration {r.calibrationRef ?? 'unverified'}
              </li>
            ))}
            {g.findings.map((f, i) => (
              <li key={i}>
                {f.code}: {f.ids.join(', ')}
              </li>
            ))}
          </ul>
        </details>
      </QcSurface>
      {result.standardRoofing && <LedgerRoofRequirements review={result.standardRoofing} />}
      <QcSurface className="p-4 space-y-3">
        <h3 className="font-semibold">2. Library readiness</h3>
        {v.readiness.setupQuestions.map((q) => (
          <p key={q}>{q}</p>
        ))}
        {v.readiness.jobTypes.map((j) => (
          <details key={j.jobType} open>
            <summary>{j.name}</summary>
            {j.requirements.map((r) => (
              <div key={r.requirement.id} className="border-t py-2">
                <strong>{r.requirement.description}</strong> · {r.state}
                {r.suggestion && (
                  <p>
                    {r.suggestion.question} Suggested: {r.suggestion.name}
                  </p>
                )}
              </div>
            ))}
          </details>
        ))}
        {v.readiness.itemAdvice
          .filter((a) => a.questions.length)
          .map((a) => (
            <details key={key(a)}>
              <summary>
                {a.libraryId} / {a.itemId}
              </summary>
              <p>Suggested: {a.suggestedName}</p>
              {a.questions.map((q) => (
                <p key={q}>{q}</p>
              ))}
            </details>
          ))}
      </QcSurface>
      <QcSurface className="p-4 space-y-3">
        <h3 className="font-semibold">3. Products and services across libraries</h3>
        {v.matching.rows.map((r) => (
          <div className="border-t pt-3" key={r.requirement.id}>
            <label className="block font-medium" htmlFor={`library-${r.requirement.id}`}>
              {r.description} — {fmt(r.physical.value, r.physical.unit)}
            </label>
            <p>
              {r.state} {r.question}
            </p>
            <select
              id={`library-${r.requirement.id}`}
              className="w-full max-w-full rounded-lg border p-2"
              disabled={pending || stale || rescanHeld || r.state === 'measurement-held'}
              value={choices[r.requirement.id] ?? ''}
              onChange={(e) => {
                setChoices({ ...choices, [r.requirement.id]: e.target.value });
                setDecision(null);
                setMethods({});
              }}
            >
              <option value="">Leave unassigned</option>
              {r.candidates
                .filter((c) => c.eligible)
                .map((c) => (
                  <option key={key(c.item)} value={key(c.item)}>
                    {c.libraryName} · {c.name}
                  </option>
                ))}
            </select>
            {r.candidates
              .filter((c) => !c.eligible)
              .map((c) => (
                <p key={key(c.item)}>
                  Held: {c.name} — {c.issues.join(', ')}
                </p>
              ))}
            {r.nearMatches.map((c) => (
              <p key={key(c)}>
                Near match: {c.name} — {c.issues.join(', ')}
              </p>
            ))}
            {r.newItemDraft && (
              <p>Draft suggestion: {r.newItemDraft.name}. Rule review required.</p>
            )}
            <details>
              <summary>Source evidence</summary>
              {r.requirement.sourceEvidence.map((e, i) => (
                <p key={i}>
                  {e.sourceId} · {e.locator} · {e.raw}
                </p>
              ))}
            </details>
          </div>
        ))}
        {v.matching.excludedNative.length > 0 && (
          <details>
            <summary>Excluded catalogue items ({v.matching.excludedNative.length})</summary>
            {v.matching.excludedNative.map((e) => (
              <p key={key(e)}>
                {e.libraryId}/{e.itemId}: {e.reason}
              </p>
            ))}
          </details>
        )}
        <QcButton
          variant="primary"
          disabled={stale || rescanHeld}
          pending={pending}
          onClick={library}
        >
          Calculate selected alternatives
        </QcButton>
      </QcSurface>
      {!policyDirty && decision && result.scenarios && (
        <QcSurface className="p-4 space-y-3">
          <h3 className="font-semibold">4. Material calculation alternatives</h3>
          {result.scenarios.rows.map((r) => (
            <fieldset key={r.requirementId} className="border-t pt-3">
              <legend className="font-medium">
                {r.requirementId} · {r.libraryId ?? 'Unassigned'}
              </legend>
              {r.reason && <p>{r.reason}</p>}
              {'advisory' in r && r.advisory && <p>{r.advisory}</p>}
              {r.alternatives.map((a) => (
                <div key={a.methodId} className="py-2">
                  <label className="flex items-start gap-2">
                    <input
                      type="radio"
                      name={`method-${r.requirementId}`}
                      checked={methods[r.requirementId] === a.methodId}
                      disabled={pending || stale || a.state !== 'conditional'}
                      onChange={() => {
                        setMethods({ ...methods, [r.requirementId]: a.methodId });
                        setResult({
                          ...result,
                          selected: null,
                          allSuppliedRequirementsSelected: false,
                        });
                      }}
                    />
                    <span>
                      {a.methodId} · {a.state} · purchase {fmt(a.purchase, a.purchaseUnit)} ·
                      physical {fmt(a.physicalValue, a.physicalUnit)}
                    </span>
                  </label>
                  {a.reason && <p>{a.reason}</p>}
                  {a.warnings.map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                  {a.native && <p>Native purchased length {fmt(a.native.purchasedLinealM, 'm')}</p>}
                </div>
              ))}
            </fieldset>
          ))}
          <QcButton
            variant="primary"
            disabled={stale || rescanHeld}
            pending={pending}
            onClick={selectMethods}
          >
            Review selected methods
          </QcButton>
          {result.selected && (
            <div role="status">
              <p>
                {result.selected.selected.length} methods returned for review.{' '}
                {result.allSuppliedRequirementsSelected
                  ? 'All supplied requirements selected; completeness not proven.'
                  : 'Some requirements remain unselected.'}
              </p>
              {result.selected.selected.map((s) => (
                <p key={s.requirementId}>
                  {s.requirementId} · {s.method.methodId}:{' '}
                  {fmt(s.method.purchase, s.method.purchaseUnit)}
                </p>
              ))}
            </div>
          )}
        </QcSurface>
      )}
    </section>
  );
}
