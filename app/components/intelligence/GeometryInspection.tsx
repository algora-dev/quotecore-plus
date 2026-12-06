'use client';
import { useMemo, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import {
  projectInspection,
  reconstruct,
  type PlaneEvidence,
} from '@/app/lib/intelligence/structured-geometry/reconstruct';
import {
  analyse,
  type GeometryDocument,
  type StructuredState,
  type Vec,
} from '@/app/lib/intelligence/structured-geometry/core';
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 });
export function GeometryInspection({
  document: d,
  selected,
  onSelect,
}: {
  document: GeometryDocument;
  selected: string | null;
  onSelect: (s: string) => void;
}) {
  const [az, setAz] = useState(35),
    [el, setEl] = useState(40);
  const r = useMemo(() => analyse(d), [d]);
  const project = (v: Vec) => projectInspection(v, az, el);
  const faces = d.faces
    .map((f) => ({
      ...f,
      rings: [f.outer, ...f.holes].map((r) => r.map(project)),
      depth: f.outer.reduce((n, v) => n + project(v)[2], 0) / f.outer.length,
    }))
    .sort((a, b) => a.depth - b.depth);
  const all = faces.flatMap((f) => f.rings.flat());
  if (!all.length) return null;
  const minX = Math.min(...all.map((v) => v[0])),
    maxX = Math.max(...all.map((v) => v[0])),
    minY = Math.min(...all.map((v) => v[1])),
    maxY = Math.max(...all.map((v) => v[1])),
    pad = Math.max(maxX - minX, maxY - minY) * 0.08 || 1;
  return (
    <details>
      <summary>Inspect roof in 3D</summary>
      <p>
        Orthographic inspection of extracted or explicitly reconstructed surfaces. Not a full
        building model or hidden-surface renderer.
      </p>
      <div className="qc-owner-grid">
        <label>
          Rotation ({az}°)
          <input
            type="range"
            min="0"
            max="360"
            value={az}
            onChange={(e) => setAz(Number(e.target.value))}
          />
        </label>
        <label>
          Elevation ({el}°)
          <input
            type="range"
            min="15"
            max="90"
            value={el}
            onChange={(e) => setEl(Number(e.target.value))}
          />
        </label>
      </div>
      <svg
        role="img"
        aria-label="Rotatable roof surface projection"
        className="qc-owner-plan"
        viewBox={`${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`}
        style={{ cursor: 'default' }}
      >
        {faces.map((f) => (
          <path
            key={f.id}
            d={f.rings
              .map((r) => 'M' + r.map((v) => `${v[0]},${v[1]}`).join(' L') + ' Z')
              .join(' ')}
            fillRule="evenodd"
            fill={selected === f.id ? '#ffae7e' : '#f6ddc9'}
            stroke="#8d5a3a"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {r.edges
          .filter((e) => e.kind === 'ridge' || e.kind === 'hip' || e.kind === 'valley')
          .map((e, i) => {
            const a = project(e.a),
              b = project(e.b);
            return (
              <line
                key={i}
                x1={a[0]}
                y1={a[1]}
                x2={b[0]}
                y2={b[1]}
                stroke={
                  e.kind === 'ridge' ? '#d97706' : e.kind === 'valley' ? '#2563eb' : '#0d9488'
                }
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
      </svg>
      <div className="qc-owner-actions">
        {faces.map((f) => (
          <QcButton
            key={f.id}
            variant={selected === f.id ? 'primary' : 'ghost'}
            onClick={() => onSelect(f.id)}
          >
            {f.id}
          </QcButton>
        ))}
      </div>
    </details>
  );
}
type Entry = {
  include: boolean;
  pitch: string;
  downhill: string;
  anchorVertex: string;
  height: string;
  reference: string;
};
export function PlanarReconstruction({
  model,
  busy,
  save,
  onDirty,
  pitchEvidence,
}: {
  model: Pick<StructuredState, 'document' | 'selectedLayer' | 'reconstruction'>;
  busy: boolean;
  save: (planes: PlaneEvidence[]) => void;
  onDirty?: () => void;
  pitchEvidence?: { pitch: number; reference: string }[];
}) {
  const d = model.document!;
  const [selected, setSelected] = useState<string | null>(null);
  const [entries, setEntries] = useState<Record<string, Entry>>(() =>
    Object.fromEntries(
      d.faces.map((f) => {
        const p = model.reconstruction?.planes.find((p) => p.id === f.id);
        return [
          f.id,
          p
            ? {
                include: true,
                pitch: String(p.pitch),
                downhill: String(p.downhill),
                anchorVertex: String(p.anchorVertex),
                height: String(p.height),
                reference: p.reference,
              }
            : {
                include: false,
                pitch: '',
                downhill: '',
                anchorVertex: '0',
                height: '',
                reference: '',
              },
        ];
      }),
    ),
  );
  const change = (id: string, v: Partial<Entry>) =>
    setEntries((old) => ({ ...old, [id]: { ...old[id], ...v } }));
  const [dirty, setDirty] = useState(false);
  const update = (id: string, v: Partial<Entry>) => {
    setDirty(true);
    onDirty?.();
    change(id, v);
  };
  const saved =
    model.reconstruction && !dirty
      ? reconstruct(d, model.selectedLayer ?? '', model.reconstruction)
      : null;
  const chosen = d.faces.filter((f) => entries[f.id]?.include);
  const ready =
    chosen.length > 0 &&
    chosen.every(
      (f) =>
        !f.holes.length &&
        ['pitch', 'downhill', 'height', 'reference'].every(
          (k) => entries[f.id][k as keyof Entry] !== '',
        ),
    );
  return (
    <details>
      <summary>Reconstruct roof slope and elevations</summary>
      <p>
        Select only roof cells confirmed from the plans. Enter each pitch, direction and height from
        an identified source dimension or elevation. Unknown values must remain blank. These are
        inferred planes, not new scans.
      </p>
      {d.faces.map((f) => {
        const e = entries[f.id];
        return (
          <div key={f.id} className="qc-owner-line">
            <div>
              <label className="qc-owner-check">
                <input
                  type="checkbox"
                  disabled={busy || !!f.holes.length}
                  checked={e.include}
                  onChange={(v) => update(f.id, { include: v.target.checked })}
                />
                {f.id} {f.holes.length ? '· nested cycle (held)' : ''}
              </label>
              {e.include && (
                <div className="qc-owner-grid">
                  {!!pitchEvidence?.length && (
                    <label>
                      Printed pitch evidence
                      <select
                        className="qc-owner-input"
                        value=""
                        onChange={(v) => {
                          const e = pitchEvidence[Number(v.target.value)];
                          if (v.target.value !== '' && e)
                            update(f.id, { pitch: String(e.pitch), reference: e.reference });
                        }}
                      >
                        <option value="">Choose a reference for this face</option>
                        {pitchEvidence.map((v, i) => (
                          <option key={i} value={i}>
                            {v.pitch}° — {v.reference}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    Pitch (°)
                    <input
                      className="qc-owner-input"
                      type="number"
                      min="0"
                      max="75"
                      value={e.pitch}
                      onChange={(v) => update(f.id, { pitch: v.target.value })}
                    />
                  </label>
                  <label>
                    Downhill (degrees from +X)
                    <input
                      className="qc-owner-input"
                      type="number"
                      min="0"
                      max="360"
                      value={e.downhill}
                      onChange={(v) => update(f.id, { downhill: v.target.value })}
                    />
                  </label>
                  <label>
                    Anchor vertex (local X/Y metres)
                    <select
                      className="qc-owner-input"
                      value={e.anchorVertex}
                      onChange={(v) => update(f.id, { anchorVertex: v.target.value })}
                    >
                      {f.outer.map((p, i) => (
                        <option key={i} value={i}>
                          {i + 1}: {fmt(p[0])}, {fmt(p[1])}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Height at anchor (m, common datum)
                    <input
                      className="qc-owner-input"
                      type="number"
                      step="any"
                      value={e.height}
                      onChange={(v) => update(f.id, { height: v.target.value })}
                    />
                  </label>
                  <label>
                    Source reference
                    <input
                      className="qc-owner-input"
                      maxLength={500}
                      value={e.reference}
                      onChange={(v) => update(f.id, { reference: v.target.value })}
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        );
      })}
      <QcButton
        disabled={busy || !ready}
        onClick={() => {
          save(
            chosen.map((f) => ({
              id: f.id,
              pitch: Number(entries[f.id].pitch),
              downhill: Number(entries[f.id].downhill),
              anchorVertex: Number(entries[f.id].anchorVertex),
              height: Number(entries[f.id].height),
              reference: entries[f.id].reference,
            })),
          );
        }}
      >
        Save reconstruction evidence
      </QcButton>
      {saved && (
        <>
          <p>
            Selected surface only:{' '}
            {saved.conditionalSurface === null
              ? 'Held'
              : `${fmt(saved.conditionalSurface)} m² conditional`}{' '}
            · {saved.selected} of {d.faces.length} cells.
          </p>
          {saved.gaps.map((g, i) => (
            <p key={i} className="qc-owner-warning">
              Elevation disagreement at {g.faces.join(' / ')}: {fmt(g.maxGap)} m. No automatic
              snapping.
            </p>
          ))}
          <GeometryInspection
            document={saved.document}
            selected={selected}
            onSelect={setSelected}
          />
        </>
      )}
    </details>
  );
}
