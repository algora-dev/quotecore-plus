'use client';
import { useEffect, useMemo, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import { RoofMeshViewer } from './RoofMeshViewer';
import type { State } from '@/app/lib/intelligence/owner-pilot/core';
import {
  investigate,
  pdfPlanar,
  pdfPlaneKey,
} from '@/app/lib/intelligence/structured-geometry/roof-recognition';
import {
  labels,
  literalCandidates,
  uniqueLiteral,
  type FaceAssociation,
} from '@/app/lib/intelligence/structured-geometry/dossier-reconstruction';
import { reconstruct } from '@/app/lib/intelligence/structured-geometry/reconstruct';
type Entry = {
  id: string;
  label: string;
  pitch: string;
  downhill: string;
  anchorVertex: string;
  height: string;
  pitchPage: string;
  heightPage: string;
  directionPage: string;
  referencePage: string;
  note: string;
  include: boolean;
};
export function DrawingSetPage({
  state,
  busy,
  select,
  open,
}: {
  state: State;
  busy: boolean;
  select: (page: number) => void;
  open: () => Promise<string>;
}) {
  const d = state.dossier!,
    [page, setPage] = useState(
      String(
        state.pdfNativePage ?? state.plan?.page ?? investigate(d, 1).pageSuggestions[0]?.page ?? 1,
      ),
    ),
    [reference, setReference] = useState(page),
    [confirmed, setConfirmed] = useState(false),
    [url, setUrl] = useState(''),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  async function show() {
    setLoading(true);
    setError('');
    try {
      const link = await open();
      const r = await fetch(link, { cache: 'no-store', signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw Error('Original unavailable');
      const b = await r.blob();
      if (b.size > 20 * 1024 * 1024) throw Error('Native drawing limit exceeded');
      setUrl(URL.createObjectURL(new Blob([b], { type: 'application/pdf' })));
    } catch {
      setError('Original page unavailable. Open the retained PDF from drawing intake.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="qc-owner-card">
      <h2>3D Measurement Review — master roof plan</h2>
      <p>
        The roof plan controls every horizontal coordinate. Confirm the correct plan; the next step
        proposes the outline, internal faces and pitch relationships. Elevations/sections provide
        height and pitch; architectural views are visual references only.
      </p>
      <label>
        Roof plan page
        <select
          className="qc-owner-input"
          value={page}
          onChange={(e) => {
            setPage(e.target.value);
            setConfirmed(false);
          }}
        >
          {d.pages.map((p) => (
            <option key={p.page} value={p.page}>
              Page {p.page} · {p.roles.join(', ') || p.status}
            </option>
          ))}
        </select>
      </label>
      <label className="qc-owner-check">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />{' '}
        I checked this is the roof plan, not drainage or perspective.
      </label>
      <QcButton disabled={busy || !confirmed} onClick={() => select(Number(page))}>
        Use roof plan page
      </QcButton>
      <label>
        Original reference page
        <select
          className="qc-owner-input"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        >
          {d.pages.map((p) => (
            <option key={p.page} value={p.page}>
              Page {p.page} · {p.roles.join(', ') || p.status}
            </option>
          ))}
        </select>
      </label>
      <QcButton disabled={busy || loading} onClick={() => void show()}>
        Open actual drawing pages
      </QcButton>
      {url && (
        <>
          <a
            className="underline"
            href={`${url}#page=${reference}`}
            target="_blank"
            rel="noreferrer"
          >
            Open reference page {reference} in new tab
          </a>
          <iframe
            key={`${url}:${reference}`}
            title={`Original PDF page ${reference}`}
            src={`${url}#page=${reference}`}
            style={{ width: '100%', height: 440, border: 0 }}
          />
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {d.truncated && (
        <p className="qc-owner-warning">
          Drawing inventory truncated; dossier reconstruction held.
        </p>
      )}
    </section>
  );
}
const initial = (id: string, a?: FaceAssociation): Entry => ({
  id,
  label: a?.label ?? '',
  pitch: a ? String(a.pitch) : '',
  downhill: a ? String(a.downhill) : '',
  anchorVertex: a ? String(a.anchorVertex) : '',
  height: a ? String(a.height) : '',
  pitchPage: a ? String(a.pitchPage) : '',
  heightPage: a ? String(a.heightPage) : '',
  directionPage: a ? String(a.directionPage) : '',
  referencePage: a?.referencePage ? String(a.referencePage) : '',
  note: a?.note ?? '',
  include: !!a,
});
export function DossierRoof3D({
  state,
  busy,
  save,
}: {
  state: State;
  busy: boolean;
  save: (association: unknown) => void;
}) {
  const p = state.pdfEvidence!,
    d = state.dossier!,
    selection = p.selection!,
    receipt = p.dossier3d;
  const doc = useMemo(() => {
    try {
      return pdfPlanar(p.document, selection);
    } catch {
      return null;
    }
  }, [p.document, selection]);
  const [entries, setEntries] = useState<Entry[]>(() =>
      selection.ids.map((id) =>
        initial(
          id,
          receipt?.assignments.find((a) => a.id === id),
        ),
      ),
    ),
    [datum, setDatum] = useState(receipt?.datum ?? ''),
    [confirmed, setConfirmed] = useState(false),
    [dirty, setDirty] = useState(false);
  const result = useMemo(() => {
    try {
      return doc && p.reconstruction
        ? reconstruct(doc, pdfPlaneKey(p.document, selection), p.reconstruction)
        : null;
    } catch {
      return null;
    }
  }, [doc, p.document, selection, p.reconstruction]);
  const update = (id: string, patch: Partial<Entry>) => {
    setEntries((old) => old.map((e) => (e.id === id ? { ...e, ...patch } : e)));
    setDirty(true);
    setConfirmed(false);
  };
  const choices = labels(d);
  const fill = (e: Entry, label: string) => {
    const c = literalCandidates(d, label),
      pitch = uniqueLiteral(c.pitch),
      height = uniqueLiteral(c.height),
      direction = uniqueLiteral(c.direction),
      anchor = uniqueLiteral(c.anchor);
    update(e.id, {
      label,
      pitch: pitch ? String(pitch.value) : '',
      pitchPage: pitch ? String(pitch.page) : '',
      height: height ? String(height.value) : '',
      heightPage: height ? String(height.page) : '',
      downhill: direction ? String(direction.value) : '',
      directionPage: direction ? String(direction.page) : '',
      anchorVertex: anchor ? String(anchor.value) : '',
    });
  };
  const active = entries.filter((e) => e.include);
  const ready =
    active.length &&
    active.every((e) =>
      [
        e.label,
        e.pitch,
        e.downhill,
        e.anchorVertex,
        e.height,
        e.pitchPage,
        e.heightPage,
        e.directionPage,
        e.note,
      ].every((v) => v.trim() !== ''),
    );
  if (!doc)
    return (
      <p className="qc-owner-warning">3D reconstruction held: overlapping or unsupported paths.</p>
    );
  const pageField = (
    e: Entry,
    k: 'pitchPage' | 'heightPage' | 'directionPage' | 'referencePage',
    label: string,
  ) => (
    <label>
      {label}
      <select
        className="qc-owner-input"
        value={e[k]}
        onChange={(v) => update(e.id, { [k]: v.target.value })}
      >
        <option value="">Select page</option>
        {d.pages.map((x) => (
          <option key={x.page} value={x.page}>
            Page {x.page} · {x.roles.join(', ') || x.status}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="qc-owner-card">
      <h2>View / reconstruct 3D roof</h2>
      <p>
        Assign drawing face or group labels to the saved paths. Unique printed pitch, elevation,
        downhill and vertex labels fill automatically. A group label may be reused only if the
        drawing explicitly covers those faces. The vertex list uses the roof-plan local XY frame,
        metres and +X direction. Confirm all source evidence.
      </p>
      <label>
        Common datum / axes reference
        <input
          className="qc-owner-input"
          maxLength={100}
          value={datum}
          onChange={(e) => {
            setDatum(e.target.value);
            setDirty(true);
            setConfirmed(false);
          }}
        />
      </label>
      {entries.map((e) => {
        const f = doc.faces.find((f) => f.id === e.id)!;
        const c = literalCandidates(d, e.label);
        return (
          <div key={e.id} className="qc-owner-line">
            <div style={{ width: '100%' }}>
              <label className="qc-owner-check">
                <input
                  type="checkbox"
                  checked={e.include}
                  onChange={(v) => update(e.id, { include: v.target.checked })}
                />
                {e.id}
              </label>
              {e.include && (
                <>
                  <div className="qc-owner-grid">
                    <label>
                      Printed face/group label
                      <input
                        className="qc-owner-input"
                        list={`face-labels-${e.id}`}
                        value={e.label}
                        maxLength={30}
                        onChange={(v) => fill(e, v.target.value)}
                      />
                      <datalist id={`face-labels-${e.id}`}>
                        {choices.map((l) => (
                          <option key={l} value={l} />
                        ))}
                      </datalist>
                    </label>
                    {(['pitch', 'downhill', 'height'] as const).map((k) => (
                      <label key={k}>
                        {k === 'pitch'
                          ? 'Pitch °'
                          : k === 'downhill'
                            ? 'Downhill ° from +X'
                            : 'Anchor elevation m'}
                        <input
                          className="qc-owner-input"
                          type="number"
                          step="any"
                          value={e[k]}
                          onChange={(v) => update(e.id, { [k]: v.target.value })}
                        />
                      </label>
                    ))}
                    <label>
                      Anchor vertex
                      <select
                        className="qc-owner-input"
                        value={e.anchorVertex}
                        onChange={(v) => update(e.id, { anchorVertex: v.target.value })}
                      >
                        <option value="">Select vertex</option>
                        {f.outer.map((v, i) => (
                          <option key={i} value={i}>
                            {i + 1}: {v[0].toFixed(3)}, {v[1].toFixed(3)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {pageField(e, 'pitchPage', 'Pitch evidence page')}
                    {pageField(e, 'heightPage', 'Elevation evidence page')}
                    {pageField(e, 'directionPage', 'Direction evidence page')}
                    {pageField(e, 'referencePage', 'Visual reference page (optional)')}
                    <label>
                      Face / anchor match and conflict resolution
                      <input
                        className="qc-owner-input"
                        maxLength={120}
                        value={e.note}
                        onChange={(v) => update(e.id, { note: v.target.value })}
                      />
                    </label>
                  </div>
                  <details>
                    <summary>Literal evidence and conflicts</summary>
                    {Object.entries(c).map(([k, rows]) => (
                      <div key={k}>
                        <strong>{k}</strong>
                        {rows.length ? (
                          rows.map((r, i) => (
                            <p key={i}>
                              Page {r.page}, line {r.line}: {r.excerpt}
                            </p>
                          ))
                        ) : (
                          <p>Not extracted; inspect original page.</p>
                        )}
                      </div>
                    ))}
                  </details>
                </>
              )}
            </div>
          </div>
        );
      })}
      <label className="qc-owner-check">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />{' '}
        I verified the printed scale, face/group associations, anchor vertices, slopes, downhill
        directions and common datum against the original pages.
      </label>
      <QcButton
        variant="primary"
        disabled={busy || !confirmed || !ready || !datum.trim()}
        onClick={() =>
          save({
            confirmed,
            datum,
            assignments: active.map((e) => ({
              id: e.id,
              label: e.label,
              pitch: Number(e.pitch),
              height: Number(e.height),
              downhill: Number(e.downhill),
              anchorVertex: Number(e.anchorVertex),
              pitchPage: Number(e.pitchPage),
              heightPage: Number(e.heightPage),
              directionPage: Number(e.directionPage),
              referencePage: e.referencePage ? Number(e.referencePage) : null,
              note: e.note,
            })),
          })
        }
      >
        Save and reconstruct roof
      </QcButton>
      {dirty && <p>Unsaved evidence changes. Model below is the previous saved result.</p>}
      {result && (
        <>
          <p>
            {result.selected} / {doc.faces.length} faces reconstructed;{' '}
            {result.conditionalSurface === null
              ? 'aggregate held'
              : `conditional selected sloping area ${result.conditionalSurface.toFixed(3)} m²`}
          </p>
          {result.gaps.map((g, i) => (
            <p className="qc-owner-warning" key={i}>
              Elevation gap {g.maxGap.toFixed(6)} m: {g.faces.join(' / ')}. No snapping.
            </p>
          ))}
          <RoofMeshViewer
            document={result.document}
            held={
              result.selected !== doc.faces.length ||
              result.conditionalSurface === null ||
              result.metrics.issues.includes('Non-manifold or ambiguous shared boundary')
            }
            reference={(id) =>
              p.reconstruction?.planes.find((x) => x.id === id)?.reference ?? 'Not established'
            }
          />
        </>
      )}
    </section>
  );
}
