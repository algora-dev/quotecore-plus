'use client';
import { useEffect, useRef, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import { CollapsibleSection } from './CollapsibleSection';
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
  const measuredReqs = current
    ? current.requirements.filter(
        (r) => r.quantity && r.quantity.value !== null && r.quantity.value > 0,
      )
    : [];
  const unmeasuredReqs = current
    ? current.requirements.filter(
        (r) => !r.quantity || r.quantity.value === null || r.quantity.value <= 0,
      )
    : [];
  const quickSetScope = (row: RequirementRow, nextApp: 'applicable' | 'excluded') => {
    if (!current) return;
    const defaultReason =
      nextApp === 'applicable'
        ? 'Confirmed from extracted plan measurements'
        : 'Excluded from this quote scope';
    run(
      nextApp === 'applicable' ? `Including ${row.label}…` : `Excluding ${row.label}…`,
      async () => {
        setReview(
          await save(source, {
            requirement: row.id,
            applicability: nextApp,
            reason: row.decision?.reason || defaultReason,
            fingerprint: current.roof.inputFingerprint,
            approved: true,
          }),
        );
        setEdit(null);
      },
    );
  };
  return (
    <section className="qc-owner-card" aria-label="Roof scope and pricing">
      <div className="qc-owner-line">
        <div>
          <h2>3. Scope, pricing &amp; Job Space</h2>
          <p>
            Confirm which measured items to include, match them to your pricing library, and open
            your draft directly in Job Space.
          </p>
        </div>
        <div className="qc-owner-actions">
          {sources.length > 1 && (
            <select
              aria-label="Measurement source"
              className="qc-owner-input"
              style={{ width: 'auto' }}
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
          )}
          <QcButton disabled={busy} onClick={load}>
            {current ? 'Refresh' : 'Load scope & pricing'}
          </QcButton>
        </div>
      </div>
      {current && (
        <>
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

          <h3>Measured roof items ({measuredReqs.length})</h3>
          {measuredReqs.length === 0 ? (
            <p>No measured items detected yet—check your plan scale or measurements above.</p>
          ) : (
            <div className="qc-owner-table">
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Measured quantity</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {measuredReqs.map((r) => (
                    <tr key={r.id} id={`qc-requirement-${r.id}`}>
                      <td>
                        <strong>{r.label}</strong>
                        {inspectFeatures && source === 'pdf' && r.quantity?.features.length ? (
                          <div>
                            <a
                              href="#qc-3d-measurement"
                              className="underline"
                              onClick={() => inspectFeatures(r.quantity!.features)}
                            >
                              Highlight in 3D
                            </a>
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <strong>
                          {fmt(r.quantity!.value)}{' '}
                          {r.quantity!.unit === 'm2' ? 'm²' : r.quantity!.unit}
                        </strong>
                      </td>
                      <td>
                        <span
                          className="qc-intel-pill"
                          data-tone={
                            r.applicability === 'applicable'
                              ? 'success'
                              : r.applicability === 'excluded'
                                ? 'neutral'
                                : 'warning'
                          }
                        >
                          {r.applicability === 'applicable'
                            ? 'Included'
                            : r.applicability === 'excluded'
                              ? 'Excluded'
                              : 'Confirm'}
                        </span>
                      </td>
                      <td>
                        <div className="qc-owner-actions">
                          {r.applicability !== 'applicable' && (
                            <QcButton
                              variant="primary"
                              size="sm"
                              disabled={busy}
                              onClick={() => quickSetScope(r, 'applicable')}
                            >
                              Include
                            </QcButton>
                          )}
                          {r.applicability !== 'excluded' && (
                            <QcButton
                              size="sm"
                              disabled={busy}
                              onClick={() => quickSetScope(r, 'excluded')}
                            >
                              Exclude
                            </QcButton>
                          )}
                          <QcButton
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              setEdit(r);
                              setApplicability(r.applicability);
                              setReason(r.decision?.reason ?? '');
                            }}
                          >
                            Note
                          </QcButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {unmeasuredReqs.length > 0 && (
            <CollapsibleSection
              title={`Other roof items not measured on this plan (${unmeasuredReqs.length})`}
              subtitle="Optional — you can add or adjust these directly in Job Space later"
              badge="Optional"
            >
              <div className="qc-owner-table">
                <table>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Note</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unmeasuredReqs.map((r) => (
                      <tr key={r.id} id={`qc-requirement-${r.id}`}>
                        <td>
                          <strong>{r.label}</strong>
                        </td>
                        <td>
                          <small>{r.decision?.reason ?? r.reason}</small>
                        </td>
                        <td>
                          <QcButton
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              setEdit(r);
                              setApplicability(r.applicability);
                              setReason(r.decision?.reason ?? '');
                            }}
                          >
                            Add note
                          </QcButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CollapsibleSection>
          )}

          <CollapsibleSection
            title="Technical measurement evidence & export"
            subtitle="Raw geometry breakdown, library preview, scope log, and CSV/XLSX export"
            badge="Details"
          >
            {exportFor?.(source)}
            <div className="qc-owner-actions">
              <QcButton
                disabled={busy}
                onClick={() =>
                  run('Reading existing company component library…', async () =>
                    setMatches(await libraries()),
                  )
                }
              >
                Preview library name matches
              </QcButton>
            </div>
            {matches && (
              <div>
                {matches.map((m) => (
                  <p key={m.label}>
                    <strong>{m.label}:</strong>{' '}
                    {m.items.map((i) => `${i.name} (${i.library})`).join(' · ') || 'No name match'}
                  </p>
                ))}
              </div>
            )}
            <p>
              <small>
                Source: {current.roof.locator} · SHA-256: {current.roof.sourceHash} · Tolerance:{' '}
                {current.roof.repeatabilityTolerance}%
              </small>
            </p>
            {current.roof.findings.map((f, i) => (
              <p key={i}>• {f}</p>
            ))}
            {current.roof.faces.map((f) => (
              <p key={f.id}>
                {f.id}: {fmt(f.projected)} m² projected · {fmt(f.gross)} m² gross · {fmt(f.pitch)}°
              </p>
            ))}
            {current.roof.edges.map((e) => (
              <p key={e.id}>
                {e.id} · {e.kind} · {fmt(e.projected)} m projected · {fmt(e.physical)} m physical
              </p>
            ))}
            {!!state.roofScopeHistory?.length && (
              <details>
                <summary>Scope decision log ({state.roofScopeHistory.length})</summary>
                {[...state.roofScopeHistory].reverse().map((d, i) => (
                  <p key={i}>
                    {d.requirement} · {d.applicability} · {d.reason} ·{' '}
                    {new Date(d.at).toLocaleString()}
                  </p>
                ))}
              </details>
            )}
          </CollapsibleSection>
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
              source === 'scan' ||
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
