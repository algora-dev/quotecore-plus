'use client';
import { useEffect, useRef, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import { RoofCostReview, type CostCommand } from './RoofCostReview';
import type { CanonicalRoof, RoofSource } from '@/app/lib/intelligence/roofing/canonical-review';
import type { RequirementRow } from '@/app/lib/intelligence/roofing/requirements';
import type { State } from '@/app/lib/intelligence/owner-pilot/core';
type Review = {
  roof: CanonicalRoof;
  requirements: RequirementRow[];
  requirementsVersion: number;
  reviewRevision: number;
  costReviewEnabled?: boolean;
  handoffEnabled?: boolean;
};
type Match = { label: string; items: { name: string; library: string; type: string }[] };
type Props = {
  inspectFeatures?: (features: string[]) => void;
  exportFor?: (source: RoofSource) => import('react').ReactNode;
  workspaceSlug: string;
  costCommand: (
    source: RoofSource,
    action: string,
    fields: Record<string, unknown>,
  ) => ReturnType<CostCommand>;
  state: State;
  revision: number;
  busy: boolean;
  read: (source: RoofSource) => Promise<Review>;
  save: (source: RoofSource, decision: Record<string, unknown>) => Promise<Review>;
  libraries: () => Promise<Match[]>;
  run: (label: string, work: () => Promise<void>) => unknown;
};
const labels: Record<RoofSource, string> = {
  pdf: 'Native PDF paths',
  model: 'CAD / BIM model',
  scan: 'Calibrated AI scan',
};
const fmt = (x: number | null) =>
  x === null ? 'Not established' : x.toLocaleString(undefined, { maximumFractionDigits: 3 });
export function RoofRequirementsReview({
  workspaceSlug,
  state,
  revision,
  busy,
  read,
  save,
  libraries,
  run,
  costCommand,
  exportFor,
  inspectFeatures,
}: Props) {
  const sources: RoofSource[] = [];
  if (
    state.pdfEvidence?.selection &&
    state.pdfEvidence.document.sourceHash === state.source?.hash &&
    state.pdfEvidence.document.page === (state.pdfNativePage ?? state.plan?.page)
  )
    sources.push('pdf');
  if (
    state.structured?.document &&
    state.structured.document.sourceHash === state.structured.source.hash &&
    state.structured.document.format === state.structured.source.format
  )
    sources.push('model');
  if (
    state.calibration &&
    state.source &&
    state.plan &&
    state.attempts.some(
      (a) =>
        a.state === 'completed' &&
        a.scan?.sourceHash === state.source?.hash &&
        a.scan?.imageHash === state.plan?.hash,
    )
  )
    sources.push('scan');
  const [selected, setSelected] = useState<RoofSource | null>(null),
    [review, setReview] = useState<Review | null>(null),
    [matches, setMatches] = useState<Match[] | null>(null),
    [edit, setEdit] = useState<RequirementRow | null>(null),
    [applicability, setApplicability] = useState<'applicable' | 'excluded' | 'unknown'>('unknown'),
    [reason, setReason] = useState('');
  const heldPdf =
    !!state.pdfEvidence &&
    !state.pdfEvidence.selection &&
    (!!state.pdfEvidence.planReview ||
      state.pdfNativePage !== undefined ||
      (state.scanRouting?.status === 'native-review' &&
        state.scanRouting.sourceHash === state.source?.hash));
  const source =
    selected && sources.includes(selected) ? selected : heldPdf ? undefined : sources[0];
  const attempted = useRef('');
  useEffect(() => {
    const key = `${source}:${revision}`;
    if (
      !source ||
      busy ||
      attempted.current === key ||
      (review?.roof.source === source && review.reviewRevision === revision)
    )
      return;
    attempted.current = key;
    run('Preparing roofing requirements…', async () => {
      setReview(await read(source));
      setEdit(null);
    });
  }, [source, revision, busy, review, read, run]);
  if (!source)
    return (
      <section className="qc-owner-card">
        <h2>Roofing requirements</h2>
        {heldPdf ? (
          <>
            <p className="qc-owner-warning">
              Current 3D measurement review is held. No alternate source is selected automatically.
            </p>
            {sources.length > 0 && (
              <label>
                Explicitly choose another measurement source
                <select
                  className="qc-owner-input"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setSelected(e.target.value as RoofSource);
                  }}
                >
                  <option value="">Choose a separate source</option>
                  {sources.map((s) => (
                    <option key={s} value={s}>
                      {labels[s]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        ) : (
          <p>
            Select and measure a native PDF boundary, extract a model or calibrate a scan to start a
            common requirements review.
          </p>
        )}
      </section>
    );
  const load = () =>
    run('Preparing roofing requirements…', async () => {
      setReview(await read(source));
      setEdit(null);
    });
  const current =
    review?.roof.source === source && review.reviewRevision === revision ? review : null;
  return (
    <section className="qc-owner-card" aria-label="Roofing requirements review">
      {current && exportFor?.(source)}
      <div>
        <h2>Roofing requirements</h2>
        <p>
          Review the complete roofing scope against one measurement source. Nothing is priced,
          ordered or approved automatically.
        </p>
      </div>
      <label>
        Measurement source
        <select
          className="qc-owner-input"
          value={source}
          disabled={busy}
          onChange={(e) => {
            setSelected(e.target.value as RoofSource);
            setReview(null);
            setEdit(null);
            setMatches(null);
          }}
        >
          {sources.map((s) => (
            <option key={s} value={s}>
              {labels[s]}
            </option>
          ))}
        </select>
      </label>
      <QcButton variant="primary" disabled={busy} onClick={load}>
        {current ? 'Refresh requirements' : 'Prepare requirements'}
      </QcButton>
      {current && (
        <>
          <p>
            Source: {current.roof.locator} · Job revision {revision} · Requirements v
            {current.requirementsVersion}
          </p>
          <div className="qc-owner-grid">
            {current.roof.quantities.map((q) => (
              <div key={q.basis}>
                <small>
                  {q.basis === 'projected-area'
                    ? 'Projected area'
                    : q.basis === 'gross-surface'
                      ? 'Gross sloping area'
                      : 'Modelled net area'}
                </small>
                <h3>
                  {fmt(q.value)} {q.value !== null ? 'm²' : ''}
                </h3>
              </div>
            ))}
          </div>
          <p>
            {current.requirements.filter((r) => r.applicability === 'unknown').length} of{' '}
            {current.requirements.length} scope decisions not established. All displayed
            measurements remain candidates.
          </p>
          <details>
            <summary>Measurement evidence and unresolved findings</summary>
            <p>Original SHA-256: {current.roof.sourceHash}</p>
            <p>
              {current.roof.frame} · Repeatability tolerance {current.roof.repeatabilityTolerance}%
              (not proof of accuracy)
            </p>
            {current.roof.findings.map((f, i) => (
              <p key={i}>{f}</p>
            ))}
            {current.roof.faces.map((f) => (
              <p key={f.id}>
                {f.id}: {fmt(f.projected)} m² projected · {fmt(f.gross)} m² gross · {fmt(f.pitch)}°
                · {f.sourceRefs.join(' · ')}
              </p>
            ))}
            {current.roof.edges.map((e) => (
              <p key={e.id}>
                {e.id} · {e.kind} · {fmt(e.projected)} m projected · {fmt(e.physical)} m physical ·{' '}
                {e.faces.join(', ')}
              </p>
            ))}
          </details>
          {!!state.roofScopeHistory?.length && (
            <details>
              <summary>Job scope decision history ({state.roofScopeHistory.length})</summary>
              <p>Decisions for other or changed measurement inputs do not apply to this review.</p>
              {[...state.roofScopeHistory].reverse().map((d, i) => (
                <p key={i}>
                  {d.requirement} · {d.applicability} · {d.reason} · {d.at} · revision{' '}
                  {d.jobRevision} ·{' '}
                  {d.fingerprint === current.roof.inputFingerprint
                    ? 'Current measurement input'
                    : 'Other or superseded input'}
                </p>
              ))}
            </details>
          )}
          <div className="qc-owner-actions">
            <QcButton
              disabled={busy}
              onClick={() =>
                run('Reading existing company component library…', async () =>
                  setMatches(await libraries()),
                )
              }
            >
              Find possible library items
            </QcButton>
          </div>
          {matches && (
            <p>
              Up to six name matches per concept; suggestions are not exhaustive. Confirm product,
              unit, rate, effective date and quantity basis before pricing.
            </p>
          )}
          <div className="qc-owner-table">
            <table>
              <thead>
                <tr>
                  <th>Requirement</th>
                  <th>Physical basis</th>
                  <th>Scope</th>
                </tr>
              </thead>
              <tbody>
                {current.requirements.map((r) => (
                  <tr key={r.id} id={`qc-requirement-${r.id}`}>
                    <td>
                      <strong>{r.label}</strong>
                      <p>{r.detail}</p>
                      {matches && (
                        <p>
                          {matches
                            .find((m) => m.label === r.label)
                            ?.items.map((i) => `${i.name} (${i.library}, ${i.type})`)
                            .join(' · ') || 'No name match'}
                        </p>
                      )}
                    </td>
                    <td>
                      {r.quantity
                        ? `${fmt(r.quantity.value)} ${r.quantity.unit === 'm2' ? 'm²' : r.quantity.unit} · ${r.quantity.basis}`
                        : 'Not established'}
                      <p>{r.reason}</p>
                      {inspectFeatures && source === 'pdf' && r.quantity?.features.length ? (
                        <a
                          href="#qc-3d-measurement"
                          className="underline"
                          onClick={() => inspectFeatures(r.quantity!.features)}
                        >
                          Inspect measured features in 3D
                        </a>
                      ) : null}
                    </td>
                    <td>
                      {r.applicability === 'applicable'
                        ? 'Included in scope'
                        : r.applicability === 'excluded'
                          ? 'Excluded'
                          : 'Review scope'}
                      {r.decision && <p>{r.decision.reason}</p>}
                      <QcButton
                        disabled={busy}
                        onClick={() => {
                          setEdit(r);
                          setApplicability(r.applicability);
                          setReason(r.decision?.reason ?? '');
                        }}
                      >
                        Review
                      </QcButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {edit && (
            <section className="qc-owner-card">
              <h3>Review {edit.label}</h3>
              <label>
                Applicability
                <select
                  className="qc-owner-input"
                  value={applicability}
                  disabled={busy}
                  onChange={(e) => setApplicability(e.target.value as typeof applicability)}
                >
                  <option value="unknown">Not established</option>
                  <option value="applicable">Included in job scope</option>
                  <option value="excluded">Excluded from job scope</option>
                </select>
              </label>
              <label>
                Reason or source reference
                <textarea
                  className="qc-owner-input"
                  rows={3}
                  maxLength={500}
                  value={reason}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <p>
                This saves an explicit job-only scope decision against these measurements. It does
                not approve quantities or teach a company rule.
              </p>
              <div className="qc-owner-actions">
                <QcButton
                  variant="primary"
                  disabled={busy || !reason.trim()}
                  onClick={() =>
                    run('Saving and verifying job scope…', async () => {
                      setReview(
                        await save(source, {
                          requirement: edit.id,
                          applicability,
                          reason,
                          fingerprint: current.roof.inputFingerprint,
                          approved: true,
                        }),
                      );
                      setEdit(null);
                    })
                  }
                >
                  Confirm and save scope
                </QcButton>
                <QcButton disabled={busy} onClick={() => setEdit(null)}>
                  Cancel
                </QcButton>
              </div>
            </section>
          )}
          {current.costReviewEnabled &&
            (source === 'pdf' ||
              (source === 'model' && state.structured?.source.format === 'dxf')) && (
              <RoofCostReview
                workspaceSlug={workspaceSlug}
                handoffEnabled={current.handoffEnabled}
                key={source + ':' + revision}
                revision={revision}
                sourceFingerprint={current.roof.inputFingerprint}
                busy={busy}
                run={run}
                saved={state.roofCostReview}
                history={state.roofCostReviewHistory}
                command={(action, fields) => costCommand(source, action, fields)}
              />
            )}
        </>
      )}
    </section>
  );
}
