'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { QcButton } from '../ui/v2/QcButton';
import type { GeometryDocument, EdgeKind } from '@/app/lib/intelligence/structured-geometry/core';
import { analyse } from '@/app/lib/intelligence/structured-geometry/core';
const edgeColors: Record<EdgeKind, number> = {
  ridge: 0xdc2626,
  hip: 0xd97706,
  valley: 0x9333ea,
  'eave-candidate': 0x15803d,
  'rake-candidate': 0x2563eb,
  'high-edge-candidate': 0x64748b,
  'slope-break': 0xb45309,
  'coplanar-seam': 0x94a3b8,
  'opening-boundary': 0x0f766e,
  uncertain: 0x475569,
};
const names: Record<EdgeKind, string> = {
  ridge: 'Ridge',
  hip: 'Hip',
  valley: 'Valley',
  'eave-candidate': 'Eave / spouting candidate',
  'rake-candidate': 'Barge / rake candidate',
  'high-edge-candidate': 'High edge — review',
  'slope-break': 'Pitch transition — review',
  'coplanar-seam': 'Coplanar seam',
  'opening-boundary': 'Opening boundary',
  uncertain: 'Unclassified edge',
};
const requirement: Partial<Record<EdgeKind, string>> = {
  ridge: 'ridge',
  hip: 'hip',
  valley: 'valley',
  'eave-candidate': 'gutter',
  'rake-candidate': 'barge',
};
const fmt = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 3 });
export function RoofMeshViewer({
  document: d,
  held,
  reference,
  focusFeatures = [],
  linked = false,
}: {
  document: GeometryDocument;
  held: boolean;
  reference: (id: string) => string;
  focusFeatures?: string[];
  linked?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null),
    reset = useRef<() => void>(() => {}),
    paint = useRef<(mode: string, keys: string[]) => void>(() => {}),
    modeRef = useRef('coverage'),
    [selected, setSelected] = useState(''),
    [mode, setMode] = useState('coverage'),
    [error, setError] = useState('');
  const metrics = useMemo(() => analyse(d), [d]);
  const focusKey = focusFeatures.join('|');
  const [focusActive, setFocusActive] = useState(true);
  useEffect(() => {
    setSelected('');
    setFocusActive(true);
  }, [d]);
  useEffect(() => {
    setFocusActive(true);
    setSelected('');
    if (focusFeatures.some((id) => /^edge-\d+$/.test(id))) setMode('components');
  }, [focusKey]);
  const selectedKeys = selected
    ? [selected]
    : focusActive
      ? focusFeatures.map((id) => (/^edge-\d+$/.test(id) ? id : `face:${id}`))
      : [];
  const selectedKey = selectedKeys.join('|');
  useEffect(() => {
    const mount = el.current;
    if (!mount || !d.faces.length) return;
    let renderer: THREE.WebGLRenderer | undefined,
      controls: OrbitControls | undefined,
      observer: ResizeObserver | undefined;
    const scene = new THREE.Scene(),
      disposables: { dispose: () => void }[] = [];
    let raf = 0;
    let cleanup = () => {};
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setClearColor(0xf8fafc);
      mount.appendChild(renderer.domElement);
      renderer.domElement.setAttribute(
        'aria-label',
        'Interactive roof surface and components; accessible face and edge tables below',
      );
      const lost = (e: Event) => {
        e.preventDefault();
        setError('WebGL context lost. Use the tables below.');
        cancelAnimationFrame(raf);
      };
      renderer.domElement.addEventListener('webglcontextlost', lost);
      cleanup = () => renderer?.domElement.removeEventListener('webglcontextlost', lost);
      const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1e8);
      camera.up.set(0, 0, 1);
      const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
      const bbox = new THREE.Box3();
      const origin = d.faces[0].outer[0];
      const local = (v: number[]) => [v[0] - origin[0], v[1] - origin[1], v[2] - origin[2]];
      // Triangulate canonical plane rings including qualified openings; no mesh-derived measurements.
      for (const f of d.faces) {
        const rings = [f.outer, ...f.holes],
          xy = rings.map((r) => r.map((v) => new THREE.Vector2(v[0], v[1]))),
          points = rings.flat();
        const triangles = THREE.ShapeUtils.triangulateShape(xy[0], xy.slice(1));
        if (!triangles.length) throw Error('Face triangulation unavailable');
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(local), 3));
        g.setIndex(triangles.flat());
        g.computeVertexNormals();
        const m = new THREE.MeshStandardMaterial({
          color: held ? 0xfbbf24 : 0x86b99c,
          side: THREE.DoubleSide,
          roughness: 0.85,
        });
        const mesh = new THREE.Mesh(g, m);
        mesh.userData.face = f.id;
        scene.add(mesh);
        meshes.push(mesh);
        bbox.expandByObject(mesh);
        disposables.push(g, m);
      }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          metrics.edges.flatMap((e) => [...local(e.a), ...local(e.b)]),
          3,
        ),
      );
      const ca = new Float32Array(metrics.edges.length * 6);
      const attr = new THREE.BufferAttribute(ca, 3);
      lg.setAttribute('color', attr);
      const lm = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: true });
      const lines = new THREE.LineSegments(lg, lm);
      scene.add(lines);
      disposables.push(lg, lm);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x64748b, 2));
      const light = new THREE.DirectionalLight(0xffffff, 2);
      light.position.set(1, 2, 3);
      scene.add(light);
      const center = bbox.getCenter(new THREE.Vector3()),
        span = Math.max(bbox.getSize(new THREE.Vector3()).length(), 0.1);
      controls = new OrbitControls(camera, renderer.domElement);
      controls.target.copy(center);
      controls.enableDamping = true;
      controls.minDistance = span * 0.1;
      controls.maxDistance = span * 15;
      camera.near = span * 0.001;
      camera.far = span * 40;
      reset.current = () => {
        camera.position.copy(center).add(new THREE.Vector3(span, span, span * 0.8));
        controls!.target.copy(center);
        camera.updateProjectionMatrix();
        controls!.update();
      };
      reset.current();
      paint.current = (mode, keys) => {
        modeRef.current = mode;
        const set = new Set(keys);
        meshes.forEach((m) =>
          m.material.color.set(
            set.has(`face:${m.userData.face}`)
              ? 0x38bdf8
              : mode === 'components'
                ? 0xcbd5e1
                : held
                  ? 0xfbbf24
                  : 0x86b99c,
          ),
        );
        metrics.edges.forEach((e, i) => {
          const color = new THREE.Color(
            set.has(`edge-${i + 1}`)
              ? 0x0ea5e9
              : mode === 'components'
                ? edgeColors[e.kind]
                : 0x334155,
          );
          attr.setXYZ(i * 2, color.r, color.g, color.b);
          attr.setXYZ(i * 2 + 1, color.r, color.g, color.b);
        });
        attr.needsUpdate = true;
      };
      paint.current(modeRef.current, []);
      const ray = new THREE.Raycaster();
      ray.params.Line = { threshold: span * 0.006 };
      let start = [0, 0];
      const down = (e: PointerEvent) => {
        start = [e.clientX, e.clientY];
      };
      const up = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 6) return;
        const b = renderer!.domElement.getBoundingClientRect();
        ray.setFromCamera(
          new THREE.Vector2(
            ((e.clientX - b.left) / b.width) * 2 - 1,
            1 - ((e.clientY - b.top) / b.height) * 2,
          ),
          camera,
        );
        const face = ray.intersectObjects(meshes)[0],
          edge = modeRef.current === 'components' ? ray.intersectObject(lines)[0] : undefined;
        const key =
          edge?.index !== undefined && (!face || edge.distance <= face.distance + span * 0.006)
            ? `edge-${Math.floor(edge.index / 2) + 1}`
            : face
              ? `face:${String(face.object.userData.face)}`
              : '';
        if (key) {
          setSelected(key);
          setFocusActive(false);
        }
      };
      renderer.domElement.addEventListener('pointerdown', down);
      renderer.domElement.addEventListener('pointerup', up);
      const prior = cleanup;
      cleanup = () => {
        prior();
        renderer?.domElement.removeEventListener('pointerdown', down);
        renderer?.domElement.removeEventListener('pointerup', up);
      };
      observer = new ResizeObserver(() => {
        const w = Math.max(1, mount.clientWidth),
          h = Math.max(1, mount.clientHeight);
        renderer!.setSize(w, h);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      });
      observer.observe(mount);
      const render = () => {
        raf = requestAnimationFrame(render);
        controls!.update();
        renderer!.render(scene, camera);
      };
      render();
      setError('');
    } catch {
      setError('3D graphics unavailable. Use the measurement tables below.');
    }
    return () => {
      cancelAnimationFrame(raf);
      cleanup();
      observer?.disconnect();
      controls?.dispose();
      disposables.forEach((v) => v.dispose());
      renderer?.dispose();
      renderer?.domElement.remove();
      reset.current = () => {};
      paint.current = () => {};
    };
  }, [d, held, metrics]);
  useEffect(() => {
    paint.current(mode, selectedKeys);
  }, [mode, selectedKey, d, held]);
  const select = (key: string) => {
    setSelected(key);
    setFocusActive(false);
  };
  const edgeIndex = selected.startsWith('edge-') ? Number(selected.slice(5)) - 1 : -1;
  const chosenEdge = metrics.edges[edgeIndex];
  return (
    <div>
      <p className={held ? 'qc-owner-warning' : ''}>
        {held
          ? 'Candidate / partial scope — commercial quantities held as applicable.'
          : 'Reconstructed candidate measurement basis. Scope and purchasing decisions remain separate.'}
      </p>
      <div className="qc-owner-actions">
        <QcButton
          variant={mode === 'coverage' ? 'primary' : 'ghost'}
          onClick={() => setMode('coverage')}
        >
          Coverage
        </QcButton>
        <QcButton
          variant={mode === 'components' ? 'primary' : 'ghost'}
          onClick={() => setMode('components')}
        >
          Roof components
        </QcButton>
        <QcButton onClick={() => reset.current()} disabled={!!error}>
          Reset view
        </QcButton>
        {focusFeatures.length > 0 && (
          <QcButton
            onClick={() => {
              setSelected('');
              setFocusActive(true);
            }}
          >
            Show selected requirement
          </QcButton>
        )}
      </div>
      <div
        ref={el}
        style={{ height: 340, width: '100%', overflow: 'hidden', touchAction: 'none' }}
        aria-hidden={!!error}
      />
      {error && <p role="alert">{error}</p>}
      <p>
        Drag to orbit, pinch or scroll to zoom. Select a face or component in the model or
        accessible tables. Blue = selected evidence.
      </p>
      {mode === 'components' && (
        <div className="qc-owner-actions">
          {Object.entries(names)
            .filter(([k]) => metrics.edges.some((e) => e.kind === k))
            .map(([k, v]) => (
              <span key={k}>
                <span
                  style={{
                    display: 'inline-block',
                    width: 12,
                    height: 12,
                    background: `#${edgeColors[k as EdgeKind].toString(16).padStart(6, '0')}`,
                    marginRight: 4,
                  }}
                />
                {v}
              </span>
            ))}
        </div>
      )}
      {linked && selected.startsWith('face:') && (
        <p>
          <a href="#qc-requirement-covering" className="underline">
            Review roof covering for selected face
          </a>
        </p>
      )}
      {chosenEdge && (
        <p>
          <strong>
            {selected}: {names[chosenEdge.kind]}
          </strong>{' '}
          · {fmt(chosenEdge.projected)} m projected · {fmt(chosenEdge.physical)} m physical · Faces{' '}
          {chosenEdge.faces.join(', ')}
          {linked && requirement[chosenEdge.kind] && (
            <>
              {' '}
              ·{' '}
              <a href={`#qc-requirement-${requirement[chosenEdge.kind]}`} className="underline">
                Review linked roofing requirement
              </a>
            </>
          )}
        </p>
      )}
      <div className="qc-owner-table">
        <table>
          <thead>
            <tr>
              <th>Face</th>
              <th>Pitch</th>
              <th>Projected m²</th>
              <th>Gross sloping m²</th>
              <th>Net m²</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {metrics.faces.map((f) => (
              <tr key={f.id}>
                <td>
                  <QcButton
                    variant={selectedKeys.includes(`face:${f.id}`) ? 'primary' : 'ghost'}
                    onClick={() => select(`face:${f.id}`)}
                  >
                    {f.id}
                  </QcButton>
                </td>
                <td>{fmt(f.pitch)}°</td>
                <td>{fmt(f.grossPlan)}</td>
                <td>{fmt(f.grossSurface)}</td>
                <td>{d.basis === 'inferred-planes' ? 'Not established' : fmt(f.netSurface)}</td>
                <td>{reference(f.id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details open={mode === 'components'}>
        <summary>Physical roof components ({metrics.edges.length})</summary>
        <p>
          Native geometric classifications are candidates. Eaves do not automatically include
          spouting, and barge/flashings need scope confirmation.
        </p>
        <div className="qc-owner-table">
          <table>
            <thead>
              <tr>
                <th>Component</th>
                <th>Type</th>
                <th>Projected m</th>
                <th>Physical m</th>
                <th>Faces / requirements</th>
              </tr>
            </thead>
            <tbody>
              {metrics.edges.map((e, i) => {
                const id = `edge-${i + 1}`,
                  req = requirement[e.kind];
                return (
                  <tr key={id}>
                    <td>
                      <QcButton
                        variant={selectedKeys.includes(id) ? 'primary' : 'ghost'}
                        onClick={() => {
                          setMode('components');
                          select(id);
                        }}
                      >
                        {id}
                      </QcButton>
                    </td>
                    <td>{names[e.kind]}</td>
                    <td>{fmt(e.projected)}</td>
                    <td>{fmt(e.physical)}</td>
                    <td>
                      {e.faces.join(', ')}
                      {linked && req && (
                        <>
                          {' '}
                          ·{' '}
                          <a className="underline" href={`#qc-requirement-${req}`}>
                            Requirement
                          </a>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
