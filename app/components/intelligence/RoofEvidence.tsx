'use client';
import { useMemo, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import { PlanarReconstruction } from './GeometryInspection';
import {
  investigate,
  compareNativeScan,
  pdfPlanar,
  pdfPlaneKey,
  pdfMaterial,
  compareRevisions,
  type Dossier,
} from '@/app/lib/intelligence/structured-geometry/roof-recognition';
import type { PlaneEvidence } from '@/app/lib/intelligence/structured-geometry/reconstruct';
import type {
  trialPdfOffcuts,
  ModelOffcutInput,
} from '@/app/lib/intelligence/structured-geometry/offcuts';
import type { State } from '@/app/lib/intelligence/owner-pilot/core';
const fmt = (n: number | null | undefined) =>
  n == null ? 'Not assessed' : n.toLocaleString(undefined, { maximumFractionDigits: 3 });
export function DocumentEvidence({
  dossier,
  enabled,
  busy,
  extract,
  page,
}: {
  dossier?: Dossier;
  enabled: boolean;
  busy: boolean;
  extract: () => void;
  page?: number;
}) {
  const [show, setShow] = useState('pitch');
  const info = dossier ? investigate(dossier, page && page <= dossier.pageCount ? page : 1) : null;
  return (
    <section className="qc-owner-card">
      <h2>Review the drawing set</h2>
      <p>
        Find original roof-plan, pitch, elevation, scale and component references across the PDF
        before using AI. No paid processing.
      </p>
      <QcButton disabled={busy || !enabled} onClick={extract}>
        {dossier ? 'Refresh drawing evidence' : 'Find roofing evidence'}
      </QcButton>
      {!enabled && <p>Native worker is not enabled. PDF scan is still available.</p>}
      {dossier && info && (
        <>
          <p>
            {dossier.pages.length} of {dossier.pageCount} pages inspected.{' '}
            {info.incomplete
              ? 'Some pages or excerpts are incomplete; review the original.'
              : 'Text extracted; visual scope still requires review.'}
          </p>
          <div className="qc-owner-grid">
            <div>
              <strong>Roof-plan references</strong>
              <p>{info.roofPages.join(', ') || 'None found'}</p>
              {info.pageSuggestions.length > 0 && (
                <p>
                  Suggested starting page: {info.pageSuggestions[0].page} (text relevance only).
                </p>
              )}
            </div>
            <div>
              <strong>Elevation / section references</strong>
              <p>{info.elevationPages.join(', ') || 'None found'}</p>
            </div>
            <div>
              <strong>Printed roof pitch candidates</strong>
              <p>
                {info.distinct.length ? info.distinct.map((x) => `${x}°`).join(', ') : 'Not found'}
              </p>
            </div>
            <div>
              <strong>Drainage references</strong>
              <p>{info.drainagePages.join(', ') || 'None found'}</p>
            </div>
          </div>
          {info.selectedDrainage && page && (
            <p className="qc-owner-warning">
              Page {page} mentions drainage. Check that selected boundaries represent roof covering
              rather than catchments.
            </p>
          )}
          {info.distinct.length > 1 && (
            <p className="qc-owner-warning">
              Different pitches found; confirm each face separately.
            </p>
          )}
          <details>
            <summary>Original text references and investigation checklist</summary>
            <label>
              Evidence type
              <select
                className="qc-owner-input"
                value={show}
                onChange={(e) => setShow(e.target.value)}
              >
                {[
                  'pitch',
                  'roof-plan',
                  'elevation',
                  'scale',
                  'covering',
                  'components',
                  'drainage',
                  'revision',
                ].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            {dossier.pages.flatMap((p) =>
              p.hits
                .filter((h) => h.kind === show)
                .map((h, i) => (
                  <p key={`${p.page}:${h.line}:${i}`}>
                    <strong>
                      Page {p.page} · text line {h.line}
                    </strong>{' '}
                    — {h.excerpt}
                  </p>
                )),
            )}
            {!dossier.pages.some((p) => p.hits.some((h) => h.kind === show)) && (
              <p>No retained excerpts of this type. Not proof of absence.</p>
            )}
            <h3>Check before accepting quantities</h3>
            <ul>
              {info.tasks.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <p>
              Uninspected or partial pages:{' '}
              {dossier.pages
                .filter((p) => p.status !== 'text')
                .map((p) => `${p.page} (${p.status})`)
                .join(', ') || 'None in inspected set'}
              {dossier.truncated ? ' · remaining pages beyond worker limit not inspected' : ''}.
            </p>
          </details>
        </>
      )}
    </section>
  );
}
export function PdfPlaneReview({
  state,
  busy,
  save,
  calculate,
}: {
  state: State;
  busy: boolean;
  save: (p: PlaneEvidence[]) => void;
  calculate: (input: ModelOffcutInput) => Promise<ReturnType<typeof trialPdfOffcuts>>;
}) {
  const p = state.pdfEvidence!,
    selection = p.selection!;
  const [waste, setWaste] = useState(String(state.waste)),
    [dirty, setDirty] = useState(false);
  const doc = useMemo(() => {
    try {
      return pdfPlanar(p.document, selection);
    } catch {
      return null;
    }
  }, [p.document, selection]);
  if (!doc)
    return (
      <p className="qc-owner-warning">
        Reconstruction held: selected boundaries overlap or exceed supported geometry limits.
      </p>
    );
  const key = pdfPlaneKey(p.document, selection);
  const result =
    p.reconstruction && !dirty ? pdfMaterial(p.document, selection, p.reconstruction, 0) : null;
  const allowance =
    result &&
    waste.trim() &&
    Number.isFinite(Number(waste)) &&
    Number(waste) >= 0 &&
    Number(waste) <= 100
      ? pdfMaterial(p.document, selection, p.reconstruction!, Number(waste)).material
      : null;
  const pitchEvidence =
    state.dossier?.sourceHash === p.document.sourceHash
      ? state.dossier.pages.flatMap((page) =>
          page.hits.flatMap((h) =>
            h.degrees.map((pitch) => ({
              pitch,
              reference: `PDF page ${page.page}, text line ${h.line}: ${h.excerpt}`,
            })),
          ),
        )
      : [];
  return (
    <>
      <PlanarReconstruction
        model={{ document: doc, selectedLayer: key, reconstruction: p.reconstruction }}
        busy={busy}
        save={save}
        onDirty={() => setDirty(true)}
        pitchEvidence={pitchEvidence}
      />
      {dirty && <p>Save the changed plane evidence to recalculate quantities.</p>}
      {result && (
        <div>
          <h3>Reconstructed roof quantities</h3>
          <div className="qc-owner-table">
            <table>
              <thead>
                <tr>
                  <th>Face</th>
                  <th>Pitch</th>
                  <th>Projected m²</th>
                  <th>Sloping m²</th>
                </tr>
              </thead>
              <tbody>
                {result.metrics.faces.map((f) => (
                  <tr key={f.id}>
                    <td>{f.id}</td>
                    <td>{fmt(f.pitch)}°</td>
                    <td>{fmt(f.grossPlan)}</td>
                    <td>{fmt(f.grossSurface)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary>Candidate edge lengths</summary>
            {Array.from(new Set(result.metrics.edges.map((e) => e.kind))).map((k) => (
              <p key={k}>
                {k}:{' '}
                {fmt(
                  result.metrics.edges
                    .filter((e) => e.kind === k)
                    .reduce((n, e) => n + e.physical, 0),
                )}{' '}
                m
              </p>
            ))}
            <p>
              Separate unresolved elevations, uncertain edge categories and scope must be
              investigated. Eaves do not automatically mean gutters.
            </p>
          </details>
          <h3>Native material allowance (conditional)</h3>
          <p>
            Selected reconstructed surface: {fmt(result.conditionalSurface)} m². {result.selected}{' '}
            of {doc.faces.length} selected boundaries have plane evidence.
          </p>
          <label>
            Material allowance (%)
            <input
              type="number"
              className="qc-owner-input"
              min="0"
              max="100"
              step="any"
              value={waste}
              onChange={(e) => setWaste(e.target.value)}
            />
          </label>
          <p>
            With allowance: {fmt(allowance?.withAllowance)} m². This is not an order quantity;
            openings and coverage scope must be reviewed.
          </p>
          {!result.material && (
            <p className="qc-owner-warning">
              Material allowance held until every selected boundary has consistent plane evidence.
            </p>
          )}
          {result.material && <PdfOffcuts busy={busy} calculate={calculate} />}
        </div>
      )}
    </>
  );
}
function PdfOffcuts({
  busy,
  calculate,
}: {
  busy: boolean;
  calculate: (input: ModelOffcutInput) => Promise<ReturnType<typeof trialPdfOffcuts>>;
}) {
  const [profile, setProfile] = useState({
      coverMm: '',
      maxLengthMm: '',
      incrementMm: '1',
      sideLapMm: '0',
      endAllowanceMm: '0',
      cutGapMm: '5',
    }),
    [reuse, setReuse] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [working, setWorking] = useState(false),
    [error, setError] = useState(''),
    [result, setResult] = useState<ReturnType<typeof trialPdfOffcuts> | null>(null);
  const reset = () => {
    setConfirmed(false);
    setResult(null);
    setError('');
  };
  const labels = {
    coverMm: 'Effective cover (mm)',
    maxLengthMm: 'Maximum sheet length (mm)',
    incrementMm: 'Length increment (mm)',
    sideLapMm: 'Symmetric side allowance (mm)',
    endAllowanceMm: 'End allowance (mm)',
    cutGapMm: 'Cut gap (mm)',
  };
  return (
    <details>
      <summary>Compare native offcuts methods</summary>
      <p>
        Use the saved reconstructed planes and a real supplier profile. No model or calibration
        record is fabricated; this calculation remains conditional.
      </p>
      <div className="qc-owner-grid">
        {(Object.keys(profile) as (keyof typeof profile)[]).map((k) => (
          <label key={k}>
            {labels[k]}
            <input
              className="qc-owner-input"
              type="number"
              min="0"
              step="any"
              disabled={working || busy}
              value={profile[k]}
              onChange={(e) => {
                setProfile((v) => ({ ...v, [k]: e.target.value }));
                reset();
              }}
            />
          </label>
        ))}
      </div>
      <label className="qc-owner-check">
        <input
          type="checkbox"
          checked={reuse}
          disabled={working || busy}
          onChange={(e) => {
            setReuse(e.target.checked);
            reset();
          }}
        />{' '}
        Product permits end-for-end reuse
      </label>
      <label className="qc-owner-check">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={working || busy}
          onChange={(e) => {
            setConfirmed(e.target.checked);
            setResult(null);
          }}
        />{' '}
        I reviewed the roof-cover boundaries, scale, plane evidence and supplier assumptions.
      </label>
      <QcButton
        disabled={
          working ||
          busy ||
          !confirmed ||
          Object.values(profile).some(
            (v) => !v.trim() || !Number.isFinite(Number(v)) || Number(v) < 0,
          ) ||
          Number(profile.coverMm) <= 0 ||
          Number(profile.maxLengthMm) <= 0 ||
          Number(profile.incrementMm) <= 0
        }
        onClick={() => {
          setWorking(true);
          setError('');
          setResult(null);
          void calculate({
            coverMm: Number(profile.coverMm),
            maxLengthMm: Number(profile.maxLengthMm),
            incrementMm: Number(profile.incrementMm),
            sideLapMm: Number(profile.sideLapMm),
            endAllowanceMm: Number(profile.endAllowanceMm),
            cutGapMm: Number(profile.cutGapMm),
            confirmed: true,
            allowEndForEnd: reuse,
          })
            .then(setResult)
            .catch((e) => setError(e instanceof Error ? e.message : 'Calculation held'))
            .finally(() => setWorking(false));
        }}
      >
        {working ? 'Calculating…' : 'Compare material layouts'}
      </QcButton>
      {error && (
        <p role="alert" className="qc-owner-warning">
          {error}
        </p>
      )}
      {result?.rows.map((r) => (
        <div key={r.mode}>
          <strong>{r.mode}</strong>
          {r.held ? (
            <p>{r.held.join(' · ')}</p>
          ) : (
            <p>
              Supplied cover {fmt(r.suppliedCover)} m² · {fmt(r.lineal)} lineal m · {r.sheets}{' '}
              sheets
            </p>
          )}
        </div>
      ))}
    </details>
  );
}
type LibraryMatches = { label: string; items: { name: string; library: string; type: string }[] }[];
export function NativeReviewNotes({
  state,
  busy,
  save,
  loadLibraries,
  teach,
}: {
  state: State;
  busy: boolean;
  save: (note: string) => void;
  loadLibraries: () => Promise<LibraryMatches>;
  teach: (note: string) => void;
}) {
  const [note, setNote] = useState(state.pdfEvidence?.review?.note ?? ''),
    [matches, setMatches] = useState<LibraryMatches | null>(null),
    [error, setError] = useState(''),
    [working, setWorking] = useState(false);
  return (
    <details>
      <summary>Review requirements and record corrections</summary>
      <p>Read-only library name suggestions are not quantities or approved product selections.</p>
      <QcButton
        disabled={busy || working}
        onClick={() => {
          setWorking(true);
          setError('');
          void loadLibraries()
            .then(setMatches)
            .catch((e) => setError(e instanceof Error ? e.message : 'Library unavailable'))
            .finally(() => setWorking(false));
        }}
      >
        Find candidate library items
      </QcButton>
      {error && (
        <p role="alert" className="qc-owner-warning">
          {error}
        </p>
      )}
      {matches?.map((m) => (
        <div key={m.label}>
          <strong>{m.label}</strong>
          {m.items.length ? (
            m.items.map((i, k) => (
              <p key={k}>
                {i.name} · {i.library} · {i.type}
              </p>
            ))
          ) : (
            <p>No simple match — investigate missing requirement.</p>
          )}
        </div>
      ))}
      <label>
        Review notes / corrections
        <textarea
          className="qc-owner-input"
          rows={3}
          maxLength={4000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="qc-owner-actions">
        <QcButton disabled={busy || !note.trim()} onClick={() => save(note)}>
          Save native review notes
        </QcButton>
        <QcButton disabled={busy || !note.trim()} onClick={() => teach(note)}>
          Teach from correction
        </QcButton>
      </div>
      {state.pdfEvidence?.review && (
        <p>Notes saved for this selection. Not measurement or commercial approval.</p>
      )}
    </details>
  );
}
export function NativeScanComparison({ state }: { state: State }) {
  const [confirmed, setConfirmed] = useState(false),
    [result, setResult] = useState<ReturnType<typeof compareNativeScan>[] | null>(null),
    [error, setError] = useState('');
  const p = state.pdfEvidence,
    plan = state.plan,
    cal = state.calibration;
  const scans = state.attempts.flatMap((a) => (a.state === 'completed' && a.scan ? [a.scan] : []));
  if (!p?.selection || !plan || !cal || !scans.length) return null;
  return (
    <details>
      <summary>Compare native boundaries with AI interpretations</summary>
      <p>
        Compare the original vector geometry with each retained AI candidate. Both come from the
        same PDF, so this is corroboration, not independent source accuracy.
      </p>
      <label className="qc-owner-check">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => {
            setConfirmed(e.target.checked);
            setResult(null);
            setError('');
          }}
        />{' '}
        I checked the full-page image orientation, exact same drawing and roof-cover boundary scope.
      </label>
      <QcButton
        disabled={!confirmed}
        onClick={() => {
          try {
            setResult(
              scans.map((s) =>
                compareNativeScan(p.document, p.selection!, plan, s, cal, state.policy, true),
              ),
            );
            setError('');
          } catch (e) {
            setResult(null);
            setError(e instanceof Error ? e.message : 'Comparison held');
          }
        }}
      >
        Compare retained evidence
      </QcButton>
      {error && (
        <p role="alert" className="qc-owner-warning">
          {error}
        </p>
      )}
      {result?.map((r, i) => (
        <div key={r.requestId}>
          <h3>Interpretation {i + 1}</h3>
          <p>
            Scale difference: {fmt(r.scaleCheck.percent)}% · matching tolerance{' '}
            {state.policy.limitPercent}%.
          </p>
          <div className="qc-owner-table">
            <table>
              <thead>
                <tr>
                  <th>Native boundary</th>
                  <th>AI face</th>
                  <th>Overlap (IoU)</th>
                  <th>Area difference</th>
                </tr>
              </thead>
              <tbody>
                {r.matches.map((m) => (
                  <tr key={m.path}>
                    <td>{m.path}</td>
                    <td>{m.face ?? 'Unmatched / ambiguous'}</td>
                    <td>{m.iou === null ? '—' : `${fmt(m.iou * 100)}%`}</td>
                    <td>
                      {m.comparison
                        ? `${fmt(m.comparison.percent)}% · ${m.comparison.within ? 'within tolerance' : 'investigate'}`
                        : 'Not assessed'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Unmatched AI faces: {r.unmatchedScanFaces.join(', ') || 'None'}. Review mismatches on
            original drawings; no automatic geometry replacement.
          </p>
        </div>
      ))}
    </details>
  );
}
type RevisionResult = ReturnType<typeof compareRevisions>;
export function RevisionComparison({
  job,
  choices,
  busy,
  compare,
}: {
  job: { id: string; state: State };
  choices: { id: string; state: State }[];
  busy: boolean;
  compare: (id: string) => Promise<RevisionResult>;
}) {
  const [prior, setPrior] = useState(''),
    [same, setSame] = useState(false),
    [result, setResult] = useState<RevisionResult | null>(null),
    [error, setError] = useState(''),
    [working, setWorking] = useState(false);
  const after = job.state.structured?.document;
  if (!after || after.basis || !after.faces.length) return null;
  const available = choices.filter(
    (j) =>
      j.id !== job.id &&
      j.state.structured?.document?.format === after.format &&
      j.state.structured.document.sourceHash !== after.sourceHash &&
      !j.state.structured.document.basis &&
      j.state.structured.document.faces.length,
  );
  return (
    <section className="qc-owner-card">
      <h2>Compare model revisions</h2>
      <p>
        Compare distinct saved models from the same project in the same world coordinate frame.
        Unmatched faces are investigation candidates, not confirmed additions or removals.
      </p>
      {!available.length ? (
        <p>No earlier compatible model in your saved jobs.</p>
      ) : (
        <>
          <label>
            Earlier model
            <select
              className="qc-owner-input"
              value={prior}
              disabled={working || busy}
              onChange={(e) => {
                setPrior(e.target.value);
                setSame(false);
                setResult(null);
              }}
            >
              <option value="">Select an earlier job</option>
              {available.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.state.title} · {j.state.structured!.source.name}
                </option>
              ))}
            </select>
          </label>
          <label className="qc-owner-check">
            <input
              type="checkbox"
              checked={same}
              disabled={working || busy}
              onChange={(e) => {
                setSame(e.target.checked);
                setResult(null);
              }}
            />{' '}
            I confirmed the same project, scope, world axes and datum.
          </label>
          <QcButton
            disabled={busy || working || !same || !prior}
            onClick={() => {
              setResult(null);
              setError('');
              setWorking(true);
              void compare(prior)
                .then(setResult)
                .catch((e) => setError(e instanceof Error ? e.message : 'Comparison held'))
                .finally(() => setWorking(false));
            }}
          >
            {working ? 'Comparing…' : 'Compare revisions'}
          </QcButton>
        </>
      )}
      {error && (
        <p role="alert" className="qc-owner-warning">
          {error}
        </p>
      )}
      {result && (
        <>
          <div className="qc-owner-table">
            <table>
              <thead>
                <tr>
                  <th>Earlier face</th>
                  <th>Current face</th>
                  <th>State</th>
                  <th>Elevation difference (m)</th>
                </tr>
              </thead>
              <tbody>
                {result.matches.map((m) => (
                  <tr key={m.before}>
                    <td>{m.before}</td>
                    <td>{m.after ?? 'Unmatched'}</td>
                    <td>
                      {m.status}
                      {'surface' in m && m.surface ? ` · area ${fmt(m.surface.percent)}%` : ''}
                    </td>
                    <td>{'elevationDelta' in m ? fmt(m.elevationDelta) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Unmatched current faces: {result.unmatchedAfter.join(', ') || 'None'}. Geometry only;
            check specifications and product changes separately.
          </p>
        </>
      )}
    </section>
  );
}
