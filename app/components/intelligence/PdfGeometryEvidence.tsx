'use client';
import { useMemo, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import {
  selectedPdf,
  compareRegistered,
  pdfCandidates,
  type XY,
  type PdfSelection,
} from '@/app/lib/intelligence/structured-geometry/pdf-evidence';
import { suggestRegions } from '@/app/lib/intelligence/structured-geometry/roof-recognition';
import { PdfPlaneReview, NativeScanComparison, NativeReviewNotes } from './RoofEvidence';
import type {
  ModelOffcutInput,
  trialPdfOffcuts,
} from '@/app/lib/intelligence/structured-geometry/offcuts';
import type { PlaneEvidence } from '@/app/lib/intelligence/structured-geometry/reconstruct';
import type { State } from '@/app/lib/intelligence/owner-pilot/core';
import type { GeometryDocument } from '@/app/lib/intelligence/structured-geometry/core';
const fmt = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 3 });
const paint = (rgb: number[]) => `rgb(${rgb.map((v) => Math.round(v * 255)).join(',')})`;
function Registration({ model, state }: { model: GeometryDocument; state: State }) {
  const p = state.pdfEvidence!.document,
    s = state.pdfEvidence!.selection!;
  const [pdf, setPdf] = useState<XY[]>([]),
    [cad, setCad] = useState<XY[]>([]),
    [same, setSame] = useState(false),
    [result, setResult] = useState<ReturnType<typeof compareRegistered> | null>(null),
    [error, setError] = useState('');
  const vertices = model.faces.flatMap((f) => f.outer),
    minX = Math.min(...vertices.map((v) => v[0])),
    maxX = Math.max(...vertices.map((v) => v[0])),
    minY = Math.min(...vertices.map((v) => v[1])),
    maxY = Math.max(...vertices.map((v) => v[1])),
    pad = Math.max(maxX - minX, maxY - minY) * 0.06 || 1;
  const pick = (
    e: React.MouseEvent<SVGSVGElement>,
    put: React.Dispatch<React.SetStateAction<XY[]>>,
  ) => {
    const t = e.currentTarget.getScreenCTM();
    if (!t) return;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(t.inverse());
    put((old) => (old.length === 2 ? [[q.x, -q.y]] : [...old, [q.x, -q.y]]));
    setResult(null);
    setError('');
  };
  return (
    <details>
      <summary>Compare matching roof faces with the model</summary>
      <p>
        Choose the same two well-separated points, in the same order, on the PDF paths and on the
        model. The system rotates/translates the PDF using the saved scale; it does not stretch it
        to match.
      </p>
      <div className="qc-owner-grid">
        <div>
          <strong>PDF control points ({pdf.length}/2)</strong>
          <svg
            role="img"
            aria-label="PDF control point selection"
            className="qc-owner-plan"
            viewBox={`0 ${-p.height} ${p.width} ${p.height}`}
            onClick={(e) => pick(e, setPdf)}
          >
            <g transform="scale(1,-1)">
              {pdfCandidates(p)
                .filter((v) => s.ids.includes(v.id))
                .map((v) => (
                  <polygon
                    key={v.id}
                    points={v.ring.map((q) => q.join(',')).join(' ')}
                    fill="#ffdbc4"
                    stroke="#a34c22"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              {pdf.map((v, i) => (
                <circle key={i} cx={v[0]} cy={v[1]} r={p.width / 150} fill="#15803d" />
              ))}
            </g>
          </svg>
        </div>
        <div>
          <strong>Model control points ({cad.length}/2)</strong>
          <svg
            role="img"
            aria-label="Model control point selection"
            className="qc-owner-plan"
            viewBox={`${minX - pad} ${-maxY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`}
            onClick={(e) => pick(e, setCad)}
          >
            <g transform="scale(1,-1)">
              {model.faces.map((f) => (
                <polygon
                  key={f.id}
                  points={f.outer.map((q) => `${q[0]},${q[1]}`).join(' ')}
                  fill="#ffdbc4"
                  stroke="#a34c22"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {cad.map((v, i) => (
                <circle key={i} cx={v[0]} cy={v[1]} r={pad / 8} fill="#15803d" />
              ))}
            </g>
          </svg>
        </div>
      </div>
      <label className="qc-owner-check">
        <input
          type="checkbox"
          checked={same}
          onChange={(e) => {
            setSame(e.target.checked);
            setResult(null);
          }}
        />{' '}
        I checked the same drawing revision, roof-face boundary and orientation (not a drainage
        catchment or structural layer).
      </label>
      <div className="qc-owner-actions">
        <QcButton
          onClick={() => {
            setPdf([]);
            setCad([]);
            setResult(null);
            setError('');
          }}
        >
          Clear control points
        </QcButton>
        <QcButton
          disabled={!same || pdf.length !== 2 || cad.length !== 2}
          onClick={() => {
            try {
              setResult(
                compareRegistered(
                  model,
                  p,
                  s,
                  { pdf: pdf as [XY, XY], model: cad as [XY, XY] },
                  state.policy,
                  same,
                ),
              );
              setError('');
            } catch (e) {
              setResult(null);
              setError(e instanceof Error ? e.message : 'Comparison held');
            }
          }}
        >
          Compare faces
        </QcButton>
      </div>
      {error && (
        <p role="alert" className="qc-owner-warning">
          {error}
        </p>
      )}
      {result && (
        <>
          <p>
            Control span: PDF {fmt(result.controlSpan.pdfMetres)} m · model{' '}
            {fmt(result.controlSpan.modelMetres)} m. Candidate correspondence only.
          </p>
          <div className="qc-owner-table">
            <table>
              <thead>
                <tr>
                  <th>Model face</th>
                  <th>PDF path</th>
                  <th>Overlap (IoU)</th>
                  <th>Area difference</th>
                </tr>
              </thead>
              <tbody>
                {result.matches.map((m) => (
                  <tr key={m.face}>
                    <td>{m.face}</td>
                    <td>{m.path ?? 'Unmatched / ambiguous'}</td>
                    <td>{m.iou === null ? '—' : `${fmt(m.iou * 100)}%`}</td>
                    <td>
                      {m.areaComparison
                        ? `${fmt(m.areaComparison.percent ?? 0)}% · ${m.areaComparison.within ? 'within tolerance' : 'investigate'}`
                        : 'Not assessed'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Unmatched PDF paths: {result.unmatchedPaths.join(', ') || 'None'}. No absolute accuracy
            established.
          </p>
        </>
      )}
    </details>
  );
}
export function PdfGeometryEvidence({
  state,
  enabled,
  busy,
  extract,
  save,
  preview,
  savePlanes,
  calculate,
  saveReview,
  loadLibraries,
  teach,
}: {
  state: State;
  enabled: boolean;
  busy: boolean;
  extract: () => void;
  save: (s: PdfSelection) => void;
  preview: string;
  savePlanes: (planes: PlaneEvidence[]) => void;
  calculate: (input: ModelOffcutInput) => Promise<ReturnType<typeof trialPdfOffcuts>>;
  saveReview: (note: string) => void;
  loadLibraries: () => Promise<
    { label: string; items: { name: string; library: string; type: string }[] }[]
  >;
  teach: (note: string) => void;
}) {
  const p = state.pdfEvidence?.document,
    prior = state.pdfEvidence?.selection;
  const paths = p ? pdfCandidates(p) : [];
  const [ids, setIds] = useState(prior?.ids ?? []),
    [scale, setScale] = useState(prior ? String(prior.denominator) : ''),
    [reference, setReference] = useState(prior?.reference ?? ''),
    [dirty, setDirty] = useState(false),
    [showAll, setShowAll] = useState(false);
  const selection = prior && !dirty && p ? selectedPdf(p, prior) : null;
  const suggestions = useMemo(() => {
    try {
      return p
        ? [
            ...suggestRegions(p),
            ...(p.topology?.cells.length ? suggestRegions({ ...p, paths: p.topology.cells }) : []),
          ]
        : [];
    } catch {
      return [];
    }
  }, [p]);
  const m = state.structured?.document;
  const toggle = (id: string) => {
    setDirty(true);
    setIds((old) =>
      old.includes(id) ? old.filter((v) => v !== id) : old.length < 40 ? [...old, id] : old,
    );
  };
  return (
    <section className="qc-owner-card">
      <h2>Native PDF geometry (optional)</h2>
      <p>
        Inspect original vector paths on selected page {state.pdfNativePage ?? state.plan?.page}. No
        OpenAI requests. Paths may be annotations, drainage catchments, hidden layers or unrelated
        drawing features; select only what you have checked.
      </p>
      <QcButton disabled={busy || !enabled || state.pdfNativePage !== undefined} onClick={extract}>
        {p ? 'Refresh original paths' : 'Find native drawing boundaries'}
      </QcButton>
      {!enabled && <p>Native worker is not enabled; the existing PDF scan remains available.</p>}
      {p && (
        <>
          <p>
            {paths.length} displayed of {p.candidateCount} candidate paths
            {p.truncated ? ' (bounded selection)' : ''}. Forms, curved/compound paths and rendered
            visibility are not fully interpreted.
          </p>
          {paths.length > 0 && (
            <>
              <svg
                role="img"
                aria-label="Original PDF path candidates"
                className="qc-owner-plan"
                viewBox={`0 ${-p.height} ${p.width} ${p.height}`}
                style={{ cursor: 'default' }}
              >
                {preview && p.page === state.plan?.page && (
                  <image
                    href={preview}
                    x={0}
                    y={-p.height}
                    width={p.width}
                    height={p.height}
                    preserveAspectRatio="none"
                    opacity=".6"
                  />
                )}
                <g transform="scale(1,-1)">
                  {paths
                    .filter((v, i) => showAll || i < 12 || ids.includes(v.id))
                    .slice()
                    .reverse()
                    .map((v) => (
                      <polygon
                        key={v.id}
                        points={v.ring.map((q) => q.join(',')).join(' ')}
                        fill={ids.includes(v.id) ? '#ff973f' : paint(v.rgb)}
                        fillOpacity={ids.includes(v.id) ? 0.45 : 0.08}
                        stroke={ids.includes(v.id) ? '#b45309' : '#64748b'}
                        strokeWidth={ids.includes(v.id) ? 2 : 1}
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                </g>
              </svg>
              <details>
                <summary>Suggested groups of drawing regions</summary>
                <p>
                  Native grouping uses matching endpoints (ignoring numerical rounding noise) or
                  common paint. It does not identify roof-cover semantics. Inspect the overlay
                  before selecting a group. All extracted paths remain available.
                </p>
                {!suggestions.length && (
                  <p>No bounded suggestions available. Inspect the original paths below.</p>
                )}
                {suggestions.map((g, i) => (
                  <div key={g.ids.join(',')} className="qc-owner-line">
                    <div>
                      <strong>
                        Group {i + 1} · {g.ids.length} region(s) · {g.basis}
                      </strong>
                      <p>{g.warnings.join(' · ')}</p>
                    </div>
                    <QcButton
                      disabled={busy || g.overlapPoints2 > Math.max(1e-6, g.unionPoints2 * 1e-8)}
                      onClick={() => {
                        setIds(g.ids);
                        setDirty(true);
                      }}
                    >
                      Inspect group
                    </QcButton>
                  </div>
                ))}
              </details>
              <p>
                The optional image is for visual orientation only; the native coordinates come from
                the original PDF, not the image.
              </p>
              <div className="qc-owner-table">
                <table>
                  <thead>
                    <tr>
                      <th>Include</th>
                      <th>Source path</th>
                      <th>PDF area (pt²)</th>
                      <th>Appearance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paths
                      .filter((v, i) => showAll || i < 12 || ids.includes(v.id))
                      .map((v) => (
                        <tr key={v.id}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${v.id}`}
                              disabled={busy}
                              checked={ids.includes(v.id)}
                              onChange={() => toggle(v.id)}
                            />
                          </td>
                          <td>
                            <span
                              style={{
                                display: 'inline-block',
                                width: 12,
                                height: 12,
                                border: '1px solid #888',
                                background: paint(v.rgb),
                                marginRight: 6,
                              }}
                            />
                            {v.id} · {v.paint}
                          </td>
                          <td>{fmt(v.areaPoints2)}</td>
                          <td>{v.appearanceUnresolved ? 'Review required' : 'Candidate'}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              {paths.length > 12 && (
                <QcButton variant="ghost" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? 'Show largest paths' : 'Show all extracted paths'}
                </QcButton>
              )}
              <div className="qc-owner-grid">
                <label>
                  Confirmed printed scale (1 : N)
                  <input
                    className="qc-owner-input"
                    type="number"
                    min="1"
                    max="100000"
                    step="any"
                    value={scale}
                    onChange={(e) => {
                      setScale(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
                <label>
                  Source scale / boundary reference
                  <input
                    className="qc-owner-input"
                    value={reference}
                    maxLength={500}
                    onChange={(e) => {
                      setReference(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
              </div>
              <QcButton
                disabled={busy || !ids.length || !scale || !reference.trim()}
                onClick={() => save({ ids, denominator: Number(scale), reference })}
              >
                Save selected boundary evidence
              </QcButton>
              {selection && (
                <>
                  <p>
                    <strong>
                      Selected projected area:{' '}
                      {selection.projected === null
                        ? 'Held — overlapping paths'
                        : `${fmt(selection.projected)} m² (conditional)`}
                    </strong>
                  </p>
                  <p>
                    Union: {fmt(selection.unionProjected)} m² · overlap{' '}
                    {fmt(selection.overlapProjected)} m². No pitch, cover scope or absolute scale
                    verification is implied.
                  </p>
                  <PdfPlaneReview
                    state={state}
                    busy={busy}
                    save={savePlanes}
                    calculate={calculate}
                  />
                  {p.page === state.plan?.page && <NativeScanComparison state={state} />}
                  <NativeReviewNotes
                    state={state}
                    busy={busy}
                    save={saveReview}
                    loadLibraries={loadLibraries}
                    teach={teach}
                  />
                  {m?.faces.length && !m.basis && (
                    <Registration
                      key={`${p.sourceHash}:${prior?.ids.join(',')}:${prior?.denominator}:${m.sourceHash}`}
                      model={m}
                      state={state}
                    />
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
