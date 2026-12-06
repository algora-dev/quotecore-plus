'use client';
import { clientSupportError } from './client-support';
import { useMemo, useState } from 'react';
import { GeometryInspection, PlanarReconstruction } from './GeometryInspection';
import { QcButton } from '../ui/v2/QcButton';
import { createClient } from '@/app/lib/supabase/client';
import type { trialModelOffcuts } from '@/app/lib/intelligence/structured-geometry/offcuts';
import type { State } from '@/app/lib/intelligence/owner-pilot/core';
import {
  analyse,
  MAX_MODEL,
  type ModelFormat,
  type materialCandidate,
  type comparePdf,
} from '@/app/lib/intelligence/structured-geometry/core';
type Row = { id: string; revision: number; state: State; updated_at: string };
type Pending = { format: ModelFormat; name: string; size: number; hash: string };
const input = 'qc-owner-input',
  fmt = (n: number | null | undefined) =>
    n == null ? 'Not established' : n.toLocaleString(undefined, { maximumFractionDigits: 3 });
async function call(body: Record<string, unknown>) {
  const res = await fetch('/api/intelligence-owner', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => null);
  const ref = res.headers.get('X-QC-Support-Ref');
  if (!res.ok || !data || data.error)
    throw Error((data?.error ?? 'Model operation unavailable') + (ref ? ` (Support: ${ref})` : ''));
  return data;
}
export function StructuredGeometry({
  row,
  enabled,
  ifcEnabled,
  busy,
  run,
  refresh,
}: {
  row: Row;
  enabled: boolean;
  ifcEnabled: boolean;
  busy: boolean;
  run: (label: string, fn: () => Promise<void>) => void;
  refresh: () => Promise<unknown>;
}) {
  const m = row.state.structured,
    d = m?.document;
  const [layer, setLayer] = useState(m?.selectedLayer ?? ''),
    [waste, setWaste] = useState('0'),
    [same, setSame] = useState(false),
    [note, setNote] = useState(m?.note ?? ''),
    [selected, setSelected] = useState<string | null>(null),
    [calc, setCalc] = useState<{
      material: ReturnType<typeof materialCandidate>;
      comparison: ReturnType<typeof comparePdf>;
      revision: number;
    } | null>(null),
    [pending, setPending] = useState<Pending | null>(() => {
      try {
        return JSON.parse(sessionStorage.getItem('qc-geometry:' + row.id) ?? 'null');
      } catch {
        return null;
      }
    });
  const r = useMemo(() => (d ? analyse(d) : null), [d]);
  const [product, setProduct] = useState({
      coverMm: '',
      maxLengthMm: '',
      incrementMm: '1',
      sideLapMm: '0',
      endAllowanceMm: '0',
      cutGapMm: '5',
    }),
    [reuse, setReuse] = useState(false),
    [confirm, setConfirm] = useState(false),
    [layouts, setLayouts] = useState<{
      revision: number;
      result: ReturnType<typeof trialModelOffcuts>;
    } | null>(null);
  const [tolerance, setTolerance] = useState(String(row.state.policy.limitPercent)),
    [reason, setReason] = useState(row.state.policy.reason ?? '');
  const vertices = d?.faces.flatMap((f) => f.outer) ?? [];
  const minX = vertices.length ? Math.min(...vertices.map((p) => p[0])) : 0,
    maxX = vertices.length ? Math.max(...vertices.map((p) => p[0])) : 1,
    minY = vertices.length ? Math.min(...vertices.map((p) => p[1])) : 0,
    maxY = vertices.length ? Math.max(...vertices.map((p) => p[1])) : 1;
  const pad = Math.max(maxX - minX, maxY - minY) * 0.07 || 1;
  async function act(action: string, extra: Record<string, unknown> = {}) {
    return call({ action, id: row.id, revision: row.revision, ...extra });
  }
  async function register(p: Pending) {
    await act('model-register', p);
    setPending(null);
    try {
      sessionStorage.removeItem('qc-geometry:' + row.id);
    } catch {}
    await refresh();
  }
  async function upload(f: File) {
    const ext = f.name.split('.').at(-1)?.toLowerCase();
    if (ext !== 'ifc' && ext !== 'dxf') throw Error('Select an IFC or DXF file');
    if (ext === 'ifc' && !ifcEnabled)
      throw Error('IFC is awaiting kernel qualification in this environment');
    if (!f.size || f.size > MAX_MODEL) throw Error('File must be 20 MB or smaller');
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer())),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('');
    const p: Pending = { format: ext, name: f.name, size: f.size, hash };
    setPending(p);
    try {
      sessionStorage.setItem('qc-geometry:' + row.id, JSON.stringify(p));
    } catch {}
    const u = await act('model-mint', p);
    const { error } = await createClient()
      .storage.from(u.bucket)
      .uploadToSignedUrl(u.path, u.token, f, { contentType: 'application/octet-stream' });
    if (error)
      throw await clientSupportError(
        'client-upload',
        'Upload not confirmed. Retry registration or select the same file.',
      );
    await register(p);
  }
  const color = (kind: string) =>
    (
      ({
        ridge: '#d97706',
        hip: '#0d9488',
        valley: '#2563eb',
        'opening-boundary': '#9333ea',
        'eave-candidate': '#059669',
        'rake-candidate': '#64748b',
        'high-edge-candidate': '#a16207',
      }) as Record<string, string>
    )[kind] ?? '#be185d';
  return (
    <section className="qc-owner-card">
      <div>
        <h2>BIM / CAD model (optional)</h2>
        <p>
          Use an IFC building model or DXF drawing with 3D roof faces or straight 2D linework.
          Native extraction does not call OpenAI. You may also upload a PDF for comparison.
        </p>
      </div>
      {enabled && !ifcEnabled && (
        <p>IFC is awaiting kernel qualification. DXF extraction is available for testing.</p>
      )}
      {!enabled && (
        <p className="qc-owner-warning">
          Native model processor is not enabled in this environment. PDF testing remains available.
        </p>
      )}
      {!m ? (
        <>
          <label className="qc-owner-upload">
            Upload {ifcEnabled ? 'IFC or DXF' : 'DXF'} (up to 20 MB)
            <input
              type="file"
              accept={ifcEnabled ? '.ifc,.dxf' : '.dxf'}
              disabled={busy || !enabled}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) run('Uploading private model…', () => upload(f));
              }}
            />
          </label>
          {pending && (
            <QcButton
              disabled={busy}
              onClick={() => run('Registering retained model…', () => register(pending))}
            >
              Retry registration
            </QcButton>
          )}
        </>
      ) : (
        <>
          <p>
            <strong>{m.source.name}</strong> · Original retained ·{' '}
            {(m.source.bytes / 1048576).toFixed(1)} MB
          </p>
          {m.source.format === 'dxf' && d && (
            <label>
              Roof surface layer
              <select
                className={input}
                value={layer}
                onChange={(e) => {
                  setLayer(e.target.value);
                  setCalc(null);
                }}
              >
                <option value="">Inspect available layers</option>
                {Object.entries(d.layers).map(([k, n]) => (
                  <option key={k} value={k}>
                    {k} ({n} entities)
                  </option>
                ))}
              </select>
            </label>
          )}
          <QcButton
            variant="primary"
            disabled={busy || !enabled || (m.source.format === 'ifc' && !ifcEnabled)}
            onClick={() =>
              run('Extracting native geometry…', async () => {
                await act('model-extract', { layer: m.source.format === 'dxf' ? layer : '' });
                setCalc(null);
                setSame(false);
                setSelected(null);
                setConfirm(false);
                setLayouts(null);
                setNote('');
                await refresh();
              })
            }
          >
            {m.source.format === 'dxf' && !d
              ? 'Inspect model layers'
              : d
                ? 'Extract / refresh roof surfaces'
                : 'Extract roof surfaces'}
          </QcButton>
        </>
      )}
      {d && r && (
        <>
          <p>
            {d.engine} · {d.units} · {r.faces.length}{' '}
            {d.basis === 'planar-linework'
              ? 'planar cells (pitch unknown)'
              : 'extracted roof surfaces'}
            . Source evidence retained; not verified scope.
          </p>
          {vertices.length > 0 && (
            <>
              <svg
                role="img"
                aria-label="Model roof plan; colors show candidate edge classification"
                className="qc-owner-plan"
                style={{ cursor: 'default' }}
                viewBox={`${minX - pad} ${-maxY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`}
              >
                <g transform="scale(1,-1)">
                  {d.faces.map((f) => (
                    <path
                      key={f.id}
                      fillRule="evenodd"
                      d={[f.outer, ...f.holes]
                        .map((r) => 'M' + r.map((p) => `${p[0]},${p[1]}`).join(' L') + ' Z')
                        .join(' ')}
                      fill={selected === f.id ? '#ffb787' : '#f6ddc9'}
                      stroke="#8d5a3a"
                      strokeWidth="1"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                  {r.edges.map((e, i) => (
                    <line
                      key={i}
                      x1={e.a[0]}
                      y1={e.a[1]}
                      x2={e.b[0]}
                      y2={e.b[1]}
                      stroke={color(e.kind)}
                      strokeWidth="2.5"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </g>
              </svg>
              <div className="qc-owner-actions">
                {[
                  'ridge',
                  'hip',
                  'valley',
                  'eave-candidate',
                  'high-edge-candidate',
                  'rake-candidate',
                  'opening-boundary',
                  'uncertain',
                ].map((k) => (
                  <span key={k} style={{ color: color(k), fontSize: 12 }}>
                    ● {k}
                  </span>
                ))}
              </div>
              <div className="qc-owner-grid">
                <div>
                  <small>Gross sloping surface</small>
                  <h2>{fmt(r.totals?.grossSurface)} m²</h2>
                </div>
                <div>
                  <small>Modelled net surface</small>
                  <h2>{fmt(r.totals?.netSurface)} m²</h2>
                </div>
                <div>
                  <small>Modelled openings</small>
                  <h2>{fmt(r.totals?.openingSurface)} m²</h2>
                </div>
              </div>
              <div className="qc-owner-table">
                <table>
                  <thead>
                    <tr>
                      <th>Face</th>
                      <th>Pitch</th>
                      <th>Gross plan m²</th>
                      <th>Gross surface m²</th>
                      <th>Net surface m²</th>
                      <th>Downhill (° from +X)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.faces.map((f) => (
                      <tr key={f.id}>
                        <td>
                          <button
                            type="button"
                            onClick={() => setSelected(f.id)}
                            aria-pressed={selected === f.id}
                          >
                            {f.id}
                          </button>
                        </td>
                        <td>{d.basis === 'planar-linework' ? 'Unknown' : `${fmt(f.pitch)}°`}</td>
                        <td>{fmt(f.grossPlan)}</td>
                        <td>{d.basis === 'planar-linework' ? '—' : fmt(f.grossSurface)}</td>
                        <td>{d.basis === 'planar-linework' ? '—' : fmt(f.netSurface)}</td>
                        <td>{d.basis === 'planar-linework' ? '—' : fmt(f.downhill)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {selected && (
                <details open>
                  <summary>Selected face source references</summary>
                  <p>{d.faces.find((f) => f.id === selected)?.sourceRefs.join(' · ')}</p>
                </details>
              )}
              <div className="qc-owner-table">
                <table>
                  <thead>
                    <tr>
                      <th>Edge category</th>
                      <th>Segments</th>
                      <th>Projected m</th>
                      <th>Physical m</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from(new Set(r.edges.map((e) => e.kind))).map((k) => {
                      const es = r.edges.filter((e) => e.kind === k);
                      return (
                        <tr key={k}>
                          <td>{k}</td>
                          <td>{es.length}</td>
                          <td>{fmt(es.reduce((s, e) => s + e.projected, 0))}</td>
                          <td>{fmt(es.reduce((s, e) => s + e.physical, 0))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {d.basis === 'planar-linework' ? (
            <PlanarReconstruction
              key={`${row.revision}:${m?.selectedLayer}`}
              model={m!}
              busy={busy}
              save={(planes) =>
                run('Saving reconstruction evidence…', async () => {
                  await act('model-reconstruct', { planes });
                  await refresh();
                })
              }
            />
          ) : (
            <GeometryInspection document={d} selected={selected} onSelect={setSelected} />
          )}
          {r.issues.length > 0 && (
            <div className="qc-owner-warning">
              <strong>Review required</strong>
              {r.issues.map((i, k) => (
                <p key={k}>{i}</p>
              ))}
            </div>
          )}
          {d.elementEvidence?.length ? (
            <details>
              <summary>IFC declared materials and quantities</summary>
              <p>
                Occurrence properties as supplied in the model, in original units. They are not
                computed measurements and are not automatically used for estimating.
              </p>
              {d.elementEvidence.map((e) => (
                <div key={e.ref}>
                  <strong>{e.name || e.ref}</strong>
                  <p>
                    {e.predefinedType} ·{' '}
                    {e.materials.join(', ') || 'No occurrence materials declared'}
                  </p>
                  {e.quantities.map((q) => (
                    <p key={`${q.set}:${q.propertyId}`}>
                      {q.set} / {q.name}: {q.rawValue} · {q.unit}
                    </p>
                  ))}
                </div>
              ))}
            </details>
          ) : null}
          <details>
            <summary>Model inventory and source evidence</summary>
            <p>SHA-256: {d.sourceHash}</p>
            {Object.entries(d.inventory).map(([k, n]) => (
              <p key={k}>
                {k}: {n}
              </p>
            ))}
          </details>
          {r.totals && (
            <>
              <details>
                <summary>Comparison tolerance (currently {row.state.policy.limitPercent}%)</summary>
                <div className="qc-owner-grid">
                  <label>
                    Tolerance (%)
                    <input
                      className={input}
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={tolerance}
                      onChange={(e) => setTolerance(e.target.value)}
                    />
                  </label>
                  <label>
                    Reason if above 1%
                    <input
                      className={input}
                      value={reason}
                      maxLength={500}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                </div>
                <QcButton
                  disabled={busy || tolerance.trim() === ''}
                  onClick={() =>
                    run('Saving comparison tolerance…', async () => {
                      await act('settings', {
                        policy: {
                          limitPercent: Number(tolerance),
                          ...(reason.trim() ? { reason } : {}),
                        },
                        waste: row.state.waste,
                      });
                      setCalc(null);
                      await refresh();
                    })
                  }
                >
                  Save tolerance
                </QcButton>
              </details>
              <label>
                Illustrative material allowance (%)
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  className={input}
                  value={waste}
                  onChange={(e) => {
                    setWaste(e.target.value);
                    setCalc(null);
                  }}
                />
              </label>
              {row.state.calibration && (
                <label className="qc-owner-check">
                  <input
                    type="checkbox"
                    checked={same}
                    onChange={(e) => {
                      setSame(e.target.checked);
                      setCalc(null);
                    }}
                  />{' '}
                  I checked the PDF and model represent the same revision, gross measurement
                  boundary and scope.
                </label>
              )}
              <QcButton
                disabled={busy || waste.trim() === '' || !Number.isFinite(Number(waste))}
                onClick={() =>
                  run('Calculating native quantities…', async () => {
                    const x = await act('model-quantities', {
                      waste: Number(waste),
                      sameScope: same,
                    });
                    setCalc({
                      material: x.geometryMaterial,
                      comparison: x.geometryComparison,
                      revision: row.revision,
                    });
                  })
                }
              >
                Calculate / compare quantities
              </QcButton>
              {calc?.revision === row.revision && (
                <>
                  <p>
                    Conditional material area: {fmt(calc.material?.withAllowance)} m². Not an order
                    quantity.
                  </p>
                  {calc.comparison?.map((c) => (
                    <p key={c.label}>
                      {c.label}: model {fmt(c.model)} m² · PDF {fmt(c.pdf)} m² ·{' '}
                      {c.comparison
                        ? `${fmt(c.comparison.percent)}% difference (${c.comparison.within ? 'within tolerance' : 'investigate'})`
                        : 'not assessed'}
                    </p>
                  ))}
                </>
              )}
            </>
          )}
          {r.totals && (
            <details>
              <summary>Compare native roofing sheet layouts</summary>
              <p>
                Review the model faces, exact downhill directions and product assumptions. The
                existing per-lane and bank-first engines use the model's physical geometry directly.
                Openings, unresolved edges and unsupported slopes are held.
              </p>
              <div className="qc-owner-grid">
                {(Object.keys(product) as (keyof typeof product)[]).map((k, i) => (
                  <label key={k}>
                    {
                      [
                        'Effective cover (mm)',
                        'Maximum sheet length (mm)',
                        'Length increment (mm)',
                        'Symmetric side allowance (mm)',
                        'End allowance (mm)',
                        'Cut gap (mm)',
                      ][i]
                    }
                    <input
                      className={input}
                      type="number"
                      min="0"
                      step="any"
                      value={product[k]}
                      onChange={(e) => {
                        setProduct((p) => ({ ...p, [k]: e.target.value }));
                        setConfirm(false);
                        setLayouts(null);
                      }}
                    />
                  </label>
                ))}
              </div>
              <label className="qc-owner-check">
                <input
                  type="checkbox"
                  checked={reuse}
                  onChange={(e) => {
                    setReuse(e.target.checked);
                    setConfirm(false);
                    setLayouts(null);
                  }}
                />{' '}
                Product permits end-for-end reuse
              </label>
              <label className="qc-owner-check">
                <input
                  type="checkbox"
                  checked={confirm}
                  onChange={(e) => setConfirm(e.target.checked)}
                />{' '}
                I reviewed model geometry, slopes, flow directions and product assumptions.
              </label>
              <QcButton
                disabled={
                  busy ||
                  !confirm ||
                  Object.values(product).some((v) => v.trim() === '' || !Number.isFinite(Number(v)))
                }
                onClick={() =>
                  run('Calculating native model sheet layouts…', async () => {
                    const x = await act('model-offcuts', {
                      input: {
                        ...Object.fromEntries(
                          Object.entries(product).map(([k, v]) => [k, Number(v)]),
                        ),
                        allowEndForEnd: reuse,
                        confirmed: true,
                      },
                    });
                    setLayouts({ revision: row.revision, result: x.offcuts });
                  })
                }
              >
                Compare native layouts
              </QcButton>
              {layouts?.revision === row.revision &&
                layouts.result.rows.map((x) => (
                  <p key={x.mode}>
                    {x.mode}:{' '}
                    {x.held
                      ? x.held.join(' · ')
                      : `${fmt(x.suppliedCover)} m² supplied cover · ${fmt(x.lineal)} lineal m · ${x.sheets} sheets`}
                  </p>
                ))}
            </details>
          )}
          {r.faces.length > 0 && (
            <>
              <label>
                Review notes
                <textarea
                  className={input}
                  rows={3}
                  maxLength={4000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <QcButton
                disabled={busy || !note.trim()}
                onClick={() =>
                  run('Saving model review…', async () => {
                    await act('model-review', { note });
                    await refresh();
                  })
                }
              >
                Save model review notes
              </QcButton>
              {m?.reviewedAt && <p>Notes saved. Candidate measurements remain unapproved.</p>}
            </>
          )}
        </>
      )}
    </section>
  );
}
