'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import { RoofMeshViewer } from './RoofMeshViewer';
import { renderNativePlanPreview } from './native-plan-preview';
import type { State } from '@/app/lib/intelligence/owner-pilot/core';
import { pdfCandidates } from '@/app/lib/intelligence/structured-geometry/pdf-evidence';
import {
  planDefaults,
  planSuggestions,
  referencePages,
  groupDefaults,
  reviewRoofPlan,
  type LevelInput,
  type PageCheck,
  type PlanReviewInput,
} from '@/app/lib/intelligence/structured-geometry/roof-plan-review';
import { analyse } from '@/app/lib/intelligence/structured-geometry/core';
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 });
const colors = [
  '#ea580c',
  '#2563eb',
  '#0f766e',
  '#7c3aed',
  '#be123c',
  '#a16207',
  '#475569',
  '#0369a1',
];
type LevelDraft = Omit<LevelInput, 'pitch' | 'height'> & { pitch: string; height: string };
type Draft = Omit<PlanReviewInput, 'denominator' | 'control' | 'levels'> & {
  denominator: string;
  control: { face: string; edge: string; metres: string };
  levels: LevelDraft[];
};
const emptyLevel = (i: number, pitch: string): LevelDraft => ({
  ids: [],
  pitch,
  height: '',
  label: `Roof ${i}`,
  reference: '',
  eaveHints: [],
  pitchOverrides: [],
});
const requiredNumber = (s: string) => {
  if (!s.trim())
    throw Error(
      'Provide the control dimension, scale, pitch and common eave level for each roof group.',
    );
  return Number(s);
};
export function PlanMeasurementReview({
  state,
  busy,
  save,
  open,
  focusFeatures = [],
  originalOverlay = false,
}: {
  state: State;
  busy: boolean;
  save: (input: PlanReviewInput) => void;
  open: () => Promise<string>;
  focusFeatures?: string[];
  originalOverlay?: boolean;
}) {
  const p = state.pdfEvidence!.document,
    d = state.dossier!,
    receipt = state.pdfEvidence!.planReview;
  const candidates = useMemo(() => pdfCandidates(p), [p]),
    suggestions = useMemo(() => planSuggestions(p), [p]),
    defaults = useMemo(() => planDefaults(d, p.page), [d, p.page]),
    references = useMemo(() => referencePages(d, p.page), [d, p.page]);
  const [draft, setDraft] = useState<Draft>(() => {
    if (receipt) {
      const v = receipt.input;
      return {
        ...v,
        denominator: String(v.denominator),
        control: {
          face: v.control.face,
          edge: String(v.control.edge),
          metres: String(v.control.metres),
        },
        levels: v.levels.map((l) => ({ ...l, pitch: String(l.pitch), height: String(l.height) })),
      };
    }
    const first = suggestions[0],
      second = suggestions[1],
      unique =
        first &&
        new Set(suggestions.map((s) => s.sourceGroup)).size === 1 &&
        (!second || (first.basis === 'shared-edge' && first.score > second.score));
    const ids = unique ? first.ids : [];
    return {
      denominator: defaults.denominator === null ? '' : String(defaults.denominator),
      reference: '',
      control: { face: ids[0] ?? '', edge: '0', metres: '' },
      levels: [
        {
          ...emptyLevel(1, defaults.pitch === null ? '' : String(defaults.pitch)),
          ids,
          height: String(groupDefaults(d, 'Roof 1').height ?? 0),
          reference:
            defaults.pitch === null
              ? ''
              : `Master roof plan page ${p.page}, printed pitch; common relative eave datum`,
        },
      ],
      datum:
        groupDefaults(d, 'Roof 1').height === null
          ? 'Common relative eave = 0 m (single level only)'
          : '',
      checks: [],
      scopeConfirmed: false,
    };
  });
  const [active, setActive] = useState(0),
    [showPaths, setShowPaths] = useState(false),
    [visible, setVisible] = useState('all'),
    [dirty, setDirty] = useState(!receipt),
    [refPage, setRefPage] = useState(p.page),
    [url, setUrl] = useState(''),
    [openError, setOpenError] = useState(''),
    [opening, setOpening] = useState(false),
    [showOtherPages, setShowOtherPages] = useState(false),
    [axis, setAxis] = useState<'x' | 'y'>('x');
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  const [background, setBackground] = useState(''),
    [backgroundError, setBackgroundError] = useState(''),
    [showBackground, setShowBackground] = useState(true);
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (!originalOverlay) return;
    const controller = new AbortController();
    let objectUrl = '';
    const timer = setTimeout(() => {
      setBackgroundError('Original preview timed out. Compare the retained drawing separately.');
      controller.abort();
    }, 60000);
    setBackground('');
    setBackgroundError('');
    void (async () => {
      try {
        const blob = await renderNativePlanPreview(await openRef.current(), p, controller.signal);
        if (!controller.signal.aborted) {
          objectUrl = URL.createObjectURL(blob);
          setBackground(objectUrl);
        }
      } catch {
        if (!controller.signal.aborted)
          setBackgroundError(
            'Original overlay unavailable. Open the retained page and compare the extracted lines separately.',
          );
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [p, originalOverlay]);

  const patch = (fn: (v: Draft) => Draft) => {
    setDraft((v) => ({ ...fn(v), scopeConfirmed: false }));
    setDirty(true);
  };
  const groupPatch = (i: number, part: Partial<LevelDraft>) =>
    patch((v) => ({ ...v, levels: v.levels.map((l, j) => (i === j ? { ...l, ...part } : l)) }));
  const group = draft.levels[active] ?? draft.levels[0],
    selectedIds = new Set(draft.levels.flatMap((l) => l.ids)),
    controlPath = candidates.find((c) => c.id === draft.control.face),
    controlEdge = controlPath?.ring[Number(draft.control.edge)],
    controlEnd = controlPath?.ring[(Number(draft.control.edge) + 1) % controlPath.ring.length],
    controlSpan =
      controlEdge && controlEnd
        ? Math.hypot(controlEdge[0] - controlEnd[0], controlEdge[1] - controlEnd[1])
        : 0;
  const result = useMemo(() => {
    try {
      const input = {
        ...draft,
        denominator: requiredNumber(draft.denominator),
        control: {
          face: draft.control.face,
          edge: requiredNumber(draft.control.edge),
          metres: requiredNumber(draft.control.metres),
        },
        levels: draft.levels.map((l) => ({
          ...l,
          pitch: requiredNumber(l.pitch),
          height: requiredNumber(l.height),
        })),
      };
      return { review: reviewRoofPlan(p, d, input), error: '' };
    } catch (e) {
      return { review: null, error: e instanceof Error ? e.message : 'Review held' };
    }
  }, [p, d, draft]);
  const review = result.review;
  const model = useMemo(() => {
    if (!review) return null;
    if (visible === 'all') return review.document;
    const g = review.groups.find((g) => g.id === visible);
    return g?.result?.document ?? null;
  }, [review, visible]);
  const lineRefs = new Set(
    candidates.filter((c) => selectedIds.has(c.id)).flatMap((c) => c.sourceSegments ?? []),
  );
  function toggle(id: string) {
    if (!group.ids.includes(id) && draft.levels.some((l, i) => i !== active && l.ids.includes(id)))
      return;
    groupPatch(active, {
      ids: group.ids.includes(id) ? group.ids.filter((x) => x !== id) : [...group.ids, id],
      eaveHints: group.eaveHints?.filter((h) => h.face !== id),
      pitchOverrides: group.pitchOverrides?.filter((h) => h.face !== id),
    });
  }
  async function showPage(page: number) {
    setRefPage(page);
    if (url || opening) return;
    setOpening(true);
    setOpenError('');
    try {
      const link = await open();
      const r = await fetch(link, { cache: 'no-store', signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw Error('Original unavailable');
      const b = await r.blob();
      if (b.size > 20 * 1024 * 1024) throw Error('Native PDF limit');
      setUrl(URL.createObjectURL(new Blob([b], { type: 'application/pdf' })));
    } catch {
      setOpenError('Could not open retained original PDF. Use drawing intake to open it.');
    } finally {
      setOpening(false);
    }
  }
  function setCheck(page: number, status: PageCheck['status'] | '', note?: string) {
    patch((v) => {
      const old = v.checks.find((c) => c.page === page);
      return {
        ...v,
        checks: [
          ...v.checks.filter((c) => c.page !== page),
          ...(status
            ? [
                {
                  page,
                  status,
                  note:
                    note ??
                    old?.note ??
                    (status === 'agrees'
                      ? 'Compared actual drawing with model and checked roof levels, overhangs and omissions.'
                      : ''),
                },
              ]
            : []),
        ],
      };
    });
  }
  useEffect(() => {
    if (focusFeatures.length) setVisible('all');
  }, [focusFeatures.join('|')]);
  const matchingReview = !!receipt && !dirty && review?.eligible && !!state.pdfEvidence?.selection;
  return (
    <section id="qc-3d-measurement" className="qc-owner-card">
      <h2>3D Measurement Review</h2>
      <p>
        Master roof plan page {p.page} fixes the XY measurements. Native linework proposes connected
        roof cells; common eaves, pitch and shared edges determine the initial 3D planes. Confirm
        the drawing scope and only supply exceptions. This is a candidate measurement check, not a
        customer quote.
      </p>
      <p>
        {p.topology?.segmentCount ?? 0} original straight line segments ·{' '}
        {p.topology?.cells.length ?? 0} connected cells · {p.paths.length} original closed paths.{' '}
        {p.topology?.held
          ? 'Some linework is held; inspect omissions before relying on totals.'
          : 'No automatic gap repair or coordinate fitting.'}
      </p>
      {p.topology?.issues
        .filter((s) => !s.startsWith('Planar linework candidates'))
        .map((s) => (
          <p key={s} className="qc-owner-warning">
            {s}
          </p>
        ))}
      <h3 id="qc-native-plan">1. Check outline and internal lines</h3>
      {originalOverlay && (
        <>
          <p>
            {background
              ? `Original PDF page ${p.page} — same coordinate frame; drawing is for review only.`
              : backgroundError || 'Original background loading; extracted lines remain visible.'}
          </p>
          <label className="qc-owner-check">
            <input
              type="checkbox"
              checked={showBackground}
              onChange={(e) => setShowBackground(e.target.checked)}
            />{' '}
            Show original drawing under measured roof
          </label>
        </>
      )}
      <p>
        Solid selected cells are proposed roof faces; grey lines remain original source evidence.
        Unselected geometry may be annotation or unmeasured roof — do not assume it is irrelevant.
      </p>
      <div className="qc-owner-actions">
        {draft.levels.map((l, i) => (
          <QcButton
            key={i}
            variant={active === i ? 'primary' : 'ghost'}
            onClick={() => setActive(i)}
          >
            {l.label || `Roof ${i + 1}`}
          </QcButton>
        ))}
        <QcButton
          disabled={busy || draft.levels.length >= 8}
          onClick={() => {
            patch((v) => ({
              ...v,
              levels: [...v.levels, emptyLevel(v.levels.length + 1, draft.levels[0].pitch)],
              datum: '',
            }));
            setActive(draft.levels.length);
          }}
        >
          Add drawn roof level
        </QcButton>
        {draft.levels.length > 1 && (
          <QcButton
            disabled={busy}
            onClick={() => {
              patch((v) => ({ ...v, levels: v.levels.filter((_, i) => i !== active) }));
              setActive(0);
            }}
          >
            Remove active level
          </QcButton>
        )}
      </div>
      <svg
        role="img"
        aria-label="Master plan linework, selected face cells and calibration span"
        viewBox={`0 ${-p.height} ${p.width} ${p.height}`}
        className="qc-owner-plan"
        style={{ cursor: 'default', maxHeight: 520 }}
      >
        {originalOverlay && showBackground && background && (
          <image
            href={background}
            x={0}
            y={-p.height}
            width={p.width}
            height={p.height}
            preserveAspectRatio="none"
            opacity={0.85}
          />
        )}
        <g transform="scale(1,-1)">
          {(p.topology?.lines ?? []).map((l) => (
            <line
              key={l.ref}
              x1={l.a[0]}
              y1={l.a[1]}
              x2={l.b[0]}
              y2={l.b[1]}
              stroke={lineRefs.has(l.ref) ? '#64748b' : '#a8a29e'}
              strokeWidth={lineRefs.has(l.ref) ? 1 : 0.65}
              strokeDasharray={l.style === 'dashed' ? '5 3' : undefined}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {candidates
            .filter((c) => selectedIds.has(c.id) || showPaths || c.sourceSegments)
            .map((c) => {
              const i = draft.levels.findIndex((l) => l.ids.includes(c.id));
              return (
                <polygon
                  key={c.id}
                  points={c.ring.map((v) => v.join(',')).join(' ')}
                  fill={i < 0 ? '#e2e8f0' : colors[i]}
                  fillOpacity={i < 0 ? 0.05 : 0.25}
                  stroke={i < 0 ? '#94a3b8' : colors[i]}
                  strokeWidth={i < 0 ? 0.7 : 1.5}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          {review?.groups.flatMap((g, i) =>
            analyse(g.plan)
              .edges.filter((e) => e.faces.length === 1)
              .map((e, j) => {
                const k = 72 / (review.input.denominator * 0.0254);
                return (
                  <line
                    key={`${i}:${j}`}
                    x1={e.a[0] * k}
                    y1={e.a[1] * k}
                    x2={e.b[0] * k}
                    y2={e.b[1] * k}
                    stroke={colors[i]}
                    strokeWidth={3}
                    vectorEffect="non-scaling-stroke"
                  />
                );
              }),
          )}
          {controlEdge && controlEnd && (
            <line
              x1={controlEdge[0]}
              y1={controlEdge[1]}
              x2={controlEnd[0]}
              y2={controlEnd[1]}
              stroke="#0f172a"
              strokeWidth={4}
              strokeDasharray="6 3"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </g>
      </svg>
      <details open={!selectedIds.size}>
        <summary>Correct proposed roof cells ({selectedIds.size} selected)</summary>
        <p>
          Choose a connected group, or individual source cells. Assign any independently drawn
          overlapping roof to its own level, not as another face of the upper roof.
        </p>
        {suggestions.map((s, i) => (
          <div key={s.ids.join(',')} className="qc-owner-line">
            <span>
              Group {i + 1}: {s.ids.length} cells · {s.basis} · {s.sourceGroup} lines ·{' '}
              {fmt(s.unionPoints2)} pt²
            </span>
            <QcButton
              disabled={
                busy ||
                s.ids.some((id) => draft.levels.some((l, j) => j !== active && l.ids.includes(id)))
              }
              onClick={() => groupPatch(active, { ids: s.ids, eaveHints: [], pitchOverrides: [] })}
            >
              Use group
            </QcButton>
          </div>
        ))}
        <label className="qc-owner-check">
          <input
            type="checkbox"
            checked={showPaths}
            onChange={(e) => setShowPaths(e.target.checked)}
          />{' '}
          Include original closed paths as alternatives (may overlap cells)
        </label>
        <div className="qc-owner-table">
          <table>
            <thead>
              <tr>
                <th>Face</th>
                <th>Drawing area (pt²)</th>
                <th>Group</th>
              </tr>
            </thead>
            <tbody>
              {candidates
                .filter(
                  (c) =>
                    showPaths ||
                    c.sourceSegments ||
                    !p.topology?.cells.length ||
                    selectedIds.has(c.id),
                )
                .map((c) => (
                  <tr key={c.id}>
                    <td>
                      <label>
                        <input
                          type="checkbox"
                          disabled={
                            busy ||
                            draft.levels.some((l, i) => i !== active && l.ids.includes(c.id))
                          }
                          checked={group.ids.includes(c.id)}
                          onChange={() => toggle(c.id)}
                        />{' '}
                        {c.id}
                        {c.sourceGroup && c.sourceGroup !== 'all'
                          ? ` (${c.sourceGroup} lines)`
                          : null}
                      </label>
                    </td>
                    <td>{fmt(c.areaPoints2)}</td>
                    <td>
                      {draft.levels.find((l) => l.ids.includes(c.id))?.label ?? 'Not assigned'}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
      {p.topology?.cells.some((c) => c.sourceGroup === 'solid') &&
        p.topology.cells.some((c) => c.sourceGroup === 'dashed') &&
        draft.levels.length === 1 && (
          <label>
            Alternative stroke groups: roof level or annotation review
            <textarea
              className="qc-owner-input"
              maxLength={300}
              rows={2}
              value={draft.styleReview ?? ''}
              onChange={(e) => patch((v) => ({ ...v, styleReview: e.target.value }))}
              placeholder="Describe why the other drawn group is not a separate roof, or add its roof level above"
            />
          </label>
        )}
      {p.topology?.unclosed && (
        <label>
          Unclosed linework review (only if original lines are not additional roof scope)
          <textarea
            className="qc-owner-input"
            maxLength={300}
            rows={2}
            value={draft.unclosedReview ?? ''}
            onChange={(e) => patch((v) => ({ ...v, unclosedReview: e.target.value }))}
            placeholder="Identify the unclosed dimension / annotation / unrelated lines checked against the original drawing"
          />
        </label>
      )}
      <h3>2. Verify scale against a printed dimension</h3>
      <div className="qc-owner-grid">
        <label>
          Scale 1 : N
          <input
            className="qc-owner-input"
            type="number"
            min="1"
            max="100000"
            step="any"
            value={draft.denominator}
            onChange={(e) => patch((v) => ({ ...v, denominator: e.target.value }))}
          />
        </label>
        <label>
          Known-dimension face
          <select
            className="qc-owner-input"
            value={draft.control.face}
            onChange={(e) =>
              patch((v) => ({ ...v, control: { ...v.control, face: e.target.value, edge: '0' } }))
            }
          >
            <option value="">Choose face</option>
            {candidates
              .filter((c) => selectedIds.has(c.id))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id}
                </option>
              ))}
          </select>
        </label>
        <label>
          Printed dimension run
          <select
            className="qc-owner-input"
            value={draft.control.edge}
            onChange={(e) =>
              patch((v) => ({ ...v, control: { ...v.control, edge: e.target.value } }))
            }
          >
            {controlPath?.ring.map((a, i) => (
              <option key={i} value={i}>
                Side {i + 1}:{' '}
                {fmt(
                  Math.hypot(
                    a[0] - controlPath.ring[(i + 1) % controlPath.ring.length][0],
                    a[1] - controlPath.ring[(i + 1) % controlPath.ring.length][1],
                  ),
                )}{' '}
                pt
              </option>
            ))}
          </select>
        </label>
        <label>
          Printed length (metres)
          <input
            className="qc-owner-input"
            type="number"
            min=".01"
            step="any"
            value={draft.control.metres}
            onChange={(e) =>
              patch((v) => ({ ...v, control: { ...v.control, metres: e.target.value } }))
            }
          />
        </label>
        <label>
          Original scale / dimension reference
          <input
            className="qc-owner-input"
            maxLength={160}
            value={draft.reference}
            onChange={(e) => patch((v) => ({ ...v, reference: e.target.value }))}
            placeholder={`Page ${p.page}, dimension label or grid run`}
          />
        </label>
      </div>
      <p>
        Selected run at entered scale:{' '}
        {controlSpan && Number(draft.denominator) > 0
          ? `${fmt((controlSpan * Number(draft.denominator) * 0.0254) / 72)} m`
          : 'Not established'}
        . Tolerance: 0.5% or 1 mm, whichever is larger. Coordinates are never stretched to match
        another view.
      </p>
      <QcButton
        disabled={busy || !controlSpan || !(Number(draft.control.metres) > 0)}
        onClick={() =>
          patch((v) => ({
            ...v,
            denominator: String((Number(v.control.metres) * 72) / (controlSpan * 0.0254)),
          }))
        }
      >
        Calibrate scale from printed dimension
      </QcButton>
      <h3>3. Common roof relationships</h3>
      <p>
        Use one pitch and eave height for each connected roof group. Heights must share the same
        datum. A single group can use relative zero; separate levels need their actual relative
        separation, not a guessed 600 mm extension.
      </p>
      <label>
        Common height datum and orientation reference
        <input
          className="qc-owner-input"
          value={draft.datum}
          maxLength={160}
          onChange={(e) => patch((v) => ({ ...v, datum: e.target.value }))}
        />
      </label>
      {draft.levels.map((l, i) => (
        <div className="qc-owner-card" key={i}>
          <div className="qc-owner-grid">
            <label>
              Roof group label
              <input
                className="qc-owner-input"
                value={l.label}
                maxLength={60}
                onChange={(e) => groupPatch(i, { label: e.target.value })}
              />
            </label>
            <label>
              Common pitch (degrees)
              <input
                className="qc-owner-input"
                type="number"
                min=".01"
                max="75"
                step="any"
                value={l.pitch}
                onChange={(e) => groupPatch(i, { pitch: e.target.value })}
              />
            </label>
            <label>
              Common eave elevation (m)
              <input
                className="qc-owner-input"
                type="number"
                step="any"
                value={l.height}
                onChange={(e) => groupPatch(i, { height: e.target.value })}
              />
            </label>
            <label>
              Pitch / eave source reference
              <input
                className="qc-owner-input"
                maxLength={160}
                value={l.reference}
                onChange={(e) => groupPatch(i, { reference: e.target.value })}
              />
            </label>
          </div>
          <QcButton
            disabled={busy || !groupDefaults(d, l.label).pages.length}
            onClick={() => {
              const e = groupDefaults(d, l.label);
              groupPatch(i, {
                pitch: e.pitch === null ? l.pitch : String(e.pitch),
                height: e.height === null ? l.height : String(e.height),
                reference: `Explicit group / whole-roof evidence, pages ${e.pages.join(', ')}`,
              });
            }}
          >
            Use matching printed group evidence
          </QcButton>
          <p>
            {l.ids.length} selected faces.{' '}
            {review?.groups[i].result
              ? 'Native plane solution found.'
              : 'Only resolve exceptions if the automatic solution is ambiguous or held.'}
          </p>
          <details>
            <summary>Exceptions: known eave side or individual pitch</summary>
            {l.ids.map((id) => {
              const f = candidates.find((c) => c.id === id)!;
              return (
                <div key={id} className="qc-owner-grid">
                  <label>
                    {id} — known eave side
                    <select
                      className="qc-owner-input"
                      value={l.eaveHints?.find((x) => x.face === id)?.edge ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        groupPatch(i, {
                          eaveHints: [
                            ...(l.eaveHints ?? []).filter((x) => x.face !== id),
                            ...(val === '' ? [] : [{ face: id, edge: Number(val) }]),
                          ],
                        });
                      }}
                    >
                      <option value="">Automatic</option>
                      {f.ring.map((_, j) => (
                        <option key={j} value={j}>
                          Side {j + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {id} — different pitch
                    <input
                      className="qc-owner-input"
                      type="number"
                      min=".01"
                      max="75"
                      step="any"
                      placeholder="Common pitch"
                      value={l.pitchOverrides?.find((x) => x.face === id)?.pitch ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        groupPatch(i, {
                          pitchOverrides: [
                            ...(l.pitchOverrides ?? []).filter((x) => x.face !== id),
                            ...(val === '' ? [] : [{ face: id, pitch: Number(val) }]),
                          ],
                        });
                      }}
                    />
                  </label>
                </div>
              );
            })}
          </details>
        </div>
      ))}
      <h3>4. Check the other drawings against the model</h3>
      <p>
        Explicit printed whole-roof or group pitch/eave/ridge heights are compared automatically.
        Elevations, sections and perspective images still require visual corroboration unless their
        relationships are explicitly readable. A lower roof visible only in another view is an
        omission, not a measured polygon.
      </p>
      <QcButton disabled={busy || opening} onClick={() => void showPage(p.page)}>
        Open master plan beside review
      </QcButton>
      <label className="qc-owner-check">
        <input
          type="checkbox"
          checked={showOtherPages}
          onChange={(e) => setShowOtherPages(e.target.checked)}
        />{' '}
        Also inspect other drawing pages (unrecognised titles may contain roof details)
      </label>
      {(showOtherPages ? d.pages.filter((r) => r.page !== p.page) : references).map((r) => {
        const c = draft.checks.find((c) => c.page === r.page);
        return (
          <div className="qc-owner-line" key={r.page}>
            <div style={{ width: '100%' }}>
              <strong>
                Page {r.page} · {r.roles.join(', ') || r.status}
              </strong>
              <QcButton disabled={busy || opening} onClick={() => void showPage(r.page)}>
                View original
              </QcButton>
              <label>
                Comparison result
                <select
                  className="qc-owner-input"
                  value={c?.status ?? ''}
                  onChange={(e) => setCheck(r.page, e.target.value as PageCheck['status'] | '')}
                >
                  <option value="">Not reviewed</option>
                  <option value="agrees">Agrees — no additional roof identified</option>
                  <option value="missing">Missing roof / overhang / detail</option>
                  <option value="conflict">Conflicting height, pitch or arrangement</option>
                </select>
              </label>
              {c && (
                <label>
                  Evidence or discrepancy
                  <input
                    className="qc-owner-input"
                    value={c.note}
                    maxLength={200}
                    onChange={(e) => setCheck(r.page, c.status, e.target.value)}
                  />
                </label>
              )}
              <details>
                <summary>Original printed evidence</summary>
                {r.hits.map((h, i) => (
                  <p key={i}>
                    Line {h.line}: {h.excerpt}
                  </p>
                ))}
              </details>
            </div>
          </div>
        );
      })}
      {openError && <p role="alert">{openError}</p>}
      {url && (
        <div className="qc-owner-grid">
          <iframe
            title={`Original drawing page ${refPage}`}
            src={`${url}#page=${refPage}`}
            key={`${url}:${refPage}`}
            style={{ width: '100%', height: 440, border: 0 }}
          />
          {!!review?.document.faces.length && (
            <div>
              <label>
                Model elevation axis
                <select
                  className="qc-owner-input"
                  value={axis}
                  onChange={(e) => setAxis(e.target.value as 'x' | 'y')}
                >
                  <option value="x">Along plan X (front / rear)</option>
                  <option value="y">Along plan Y (left / right)</option>
                </select>
              </label>
              <Elevation document={review.document} axis={axis} />
              <p>
                Orthographic wireframe from canonical vertices; no automatic view registration or
                hidden-line removal. Compare corresponding drawing orientation and datum.
              </p>
            </div>
          )}
        </div>
      )}
      <h3 id="qc-native-3d">5. Measurement coverage and 3D verification</h3>
      {result.error && (
        <p className="qc-owner-warning" role="status">
          {result.error}
        </p>
      )}
      {review && (
        <>
          <p>
            <strong>
              {review.document.faces.length} of{' '}
              {review.groups.reduce((n, g) => n + g.plan.faces.length, 0)} selected faces
              reconstructed
            </strong>{' '}
            — only identified scope, not a guarantee every roof is found.{' '}
            {matchingReview
              ? 'Saved native candidate basis available in roofing review.'
              : 'Candidate preview; no commercial handoff from unsaved or held geometry.'}
          </p>
          {review.findings.map((f, i) => (
            <p className="qc-owner-warning" key={i}>
              {f}
            </p>
          ))}
          {review.literalChecks.map((c, i) => (
            <p key={i}>
              Page {c.page}, line {c.line} · {c.status} · {c.excerpt}
            </p>
          ))}
          <div className="qc-owner-table">
            <table>
              <thead>
                <tr>
                  <th>Roof group</th>
                  <th>Selected / built</th>
                  <th>Plan m²</th>
                  <th>Sloping m²</th>
                </tr>
              </thead>
              <tbody>
                {review.groups.map((g) => (
                  <tr key={g.id}>
                    <td>{g.label}</td>
                    <td>
                      {g.plan.faces.length} / {g.result?.selected ?? 0}
                    </td>
                    <td>{fmt(analyse(g.plan).faces.reduce((n, f) => n + f.grossPlan, 0))}</td>
                    <td>
                      {g.result?.conditionalSurface == null
                        ? 'Held'
                        : fmt(g.result.conditionalSurface)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {review.overlaps.length > 0 && (
            <div className="qc-owner-table">
              <table>
                <thead>
                  <tr>
                    <th>Overlapping roof faces</th>
                    <th>Plan overlap</th>
                    <th>Vertical clearance</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {review.overlaps.map((o, i) => (
                    <tr key={i}>
                      <td>
                        {o.a} / {o.b}
                      </td>
                      <td>{fmt(o.projected)} m²</td>
                      <td>{o.gap === null ? 'Not established' : `${fmt(o.gap)} m`}</td>
                      <td>
                        {o.state === 'separated'
                          ? 'Vertically separated candidate — concealed extent not assumed'
                          : o.state === 'conflict'
                            ? 'Intersecting or coincident — held'
                            : 'Height evidence missing — held'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <label>
            Inspect roof level
            <select
              className="qc-owner-input"
              value={visible}
              onChange={(e) => setVisible(e.target.value)}
            >
              <option value="all">All reconstructed roofs</option>
              {review.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>
          {model?.faces.length ? (
            <RoofMeshViewer
              document={model}
              held={!review.eligible || !matchingReview}
              reference={(id) =>
                model.faces.find((f) => f.id === id)?.sourceRefs.join(' · ') ?? 'Not established'
              }
              focusFeatures={matchingReview ? focusFeatures : []}
              linked={matchingReview && review.groups.length === 1}
            />
          ) : (
            <p className="qc-owner-warning">
              No supported planes to show for this selection. The master-plan overlay above retains
              the unbuilt geometry.
            </p>
          )}
        </>
      )}
      <label className="qc-owner-check">
        <input
          type="checkbox"
          checked={draft.scopeConfirmed}
          onChange={(e) => {
            setDraft((v) => ({ ...v, scopeConfirmed: e.target.checked }));
            setDirty(true);
          }}
        />{' '}
        I checked the selected master-plan outline and internal faces, printed calibration, common
        pitch/eave scopes and all relevant reference views, including lower roofs, overhangs and
        openings. Unresolved details remain held.
      </label>
      <QcButton
        variant="primary"
        disabled={busy || !review || !dirty}
        onClick={() => {
          if (review) save(review.input);
        }}
      >
        Save measurement review{review && !review.eligible ? ' (held candidate)' : ''}
      </QcButton>
      {matchingReview && (
        <p>
          <a href="#qc-roof-review" className="underline">
            Inspect the same native quantities and roofing requirements
          </a>
        </p>
      )}
      {receipt && dirty && (
        <p className="qc-owner-warning">
          Changes are not saved. The existing commercial review still belongs to the previous saved
          measurement revision; save before proceeding.
        </p>
      )}
    </section>
  );
}

function Elevation({
  document,
  axis,
}: {
  document: import('@/app/lib/intelligence/structured-geometry/core').GeometryDocument;
  axis: 'x' | 'y';
}) {
  const i = axis === 'x' ? 0 : 1;
  const vertices = document.faces.flatMap((f) => f.outer),
    min = Math.min(...vertices.map((v) => v[i])),
    max = Math.max(...vertices.map((v) => v[i])),
    lo = Math.min(...vertices.map((v) => v[2])),
    hi = Math.max(...vertices.map((v) => v[2])),
    pad = Math.max((max - min) * 0.08, 0.1);
  return (
    <>
      <svg
        className="qc-owner-plan"
        role="img"
        aria-label="Orthographic model elevation wireframe"
        viewBox={`${min - pad} ${-hi - pad} ${max - min + 2 * pad} ${hi - lo + 2 * pad}`}
        style={{ minHeight: 160 }}
      >
        {document.faces.map((f) => (
          <polygon
            key={f.id}
            points={f.outer.map((v) => `${v[i]},${-v[2]}`).join(' ')}
            fill="none"
            stroke="#b45309"
            vectorEffect="non-scaling-stroke"
            strokeWidth={1.5}
          />
        ))}
      </svg>
      <p>
        Model span {fmt(max - min)} m · height range {fmt(lo)} to {fmt(hi)} m in saved common datum.
      </p>
    </>
  );
}
