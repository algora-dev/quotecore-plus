/** B3.9.1b: adapter from the existing server-owned PhysicalLedger. No new
 * geometry engine, manual reading promotion, purchase quantities or writes. */
import type { JobScope } from '../contracts/evidence';
import { currentPhysicalRevision, type PhysicalLedger } from '../quantities/physical-ledger';
import type { Citation } from '../../takeoff/dimensionGeometry';
import type { CanonicalRoof, RoofQuantity } from './canonical-review';
import { requirementReview, REQUIREMENTS_VERSION } from './requirements';
import { digest } from '../policy/approval';
import { parseRescanPolicy, type RescanPolicy } from '../quantities/rescan-math';
import { ensure } from '../contracts/validation';
const cite = (c: Citation) => `${c.sourceId}: ${c.locator}`;
export function reviewLedgerRoof(
  scope: JobScope,
  ledger: PhysicalLedger,
  head: string,
  rawPolicy?: RescanPolicy,
) {
  const policy = parseRescanPolicy(rawPolicy);
  const r = currentPhysicalRevision(ledger, scope, head),
    g = r.geometry;
  const source = r.binding.sources.find((s) => s.id === r.binding.planId);
  ensure(source, 'ledger plan source missing');
  const q = (
    id: string,
    basis: RoofQuantity['basis'],
    unit: RoofQuantity['unit'],
  ): RoofQuantity => {
    const row = r.rows.find((x) => x.id === id);
    ensure(row && row.unit === unit, 'ledger quantity row missing or wrong unit');
    return {
      basis,
      unit,
      value: row.state === 'candidate' ? row.value : null,
      features: [...row.features],
    };
  };
  const quantities = [
    q('roof:projection', 'projected-area', 'm2'),
    q('roof:gross', 'gross-surface', 'm2'),
    q('roof:net', 'modelled-net-surface', 'm2'),
    q('roof:opening-count', 'opening-count', 'each'),
  ];
  const faces =
    g.state === 'roof_candidate'
      ? g.faces.map((f) => {
          const input = r.input.faces.find((x) => x.id === f.id);
          ensure(input, 'ledger face source missing');
          return {
            id: 'face:' + f.id,
            sourceRefs: [
              ...new Set([
                cite(input.cite),
                cite(f.directionEvidence),
                ...f.pitchEvidence.map(cite),
              ]),
            ],
            projected: f.planM2,
            gross: f.grossM2,
            net: f.netM2,
            pitch: f.pitchDeg,
          };
        })
      : [];
  const edges =
    g.state === 'roof_candidate'
      ? g.edges.map((e) => ({
          id: 'edge:' + e.id,
          kind: e.kind,
          faces: e.faces.map((f) => 'face:' + f),
          projected: Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y),
          physical: e.lengthM,
        }))
      : [];
  const kinds = ['ridge', 'hip', 'valley'] as const;
  const edgeGroupHeld = kinds.filter(
    (kind) => r.rows.find((x) => x.id === `edges:${kind}:physical`)?.state !== 'candidate',
  );
  const edgeGroupQuantities: NonNullable<CanonicalRoof['edgeGroupQuantities']> = {};
  for (const kind of kinds)
    if (!edgeGroupHeld.includes(kind))
      edgeGroupQuantities[kind] = q(`edges:${kind}:physical`, 'physical-length', 'm');
  const findings = [
    'Existing dimension reconstruction; roof-cover semantics, complete job scope and independent accuracy remain unverified.',
    'Raw manual, OCR, vector and scan observations are retained separately. They do not override native quantities or establish independent accuracy.',
    'Perimeter edges are not automatically classified as barge, eave or drainage. Physical observations are not purchase quantities.',
    ...g.findings.map(
      (f) =>
        `${f.code}${f.ids.length ? ': ' + f.ids.join(', ') : ''}${f.detail ? ' — ' + f.detail : ''}`,
    ),
  ];
  if (edgeGroupHeld.length)
    findings.push(
      'Unclassified or incomplete edges hold the corresponding aggregate requirements.',
    );
  const roof: CanonicalRoof = {
    schemaVersion: 1,
    source: 'ledger',
    sourceHash: source.documentHash,
    locator: `${source.id} / ${source.viewId} / page ${source.pageIndex + 1} / drawing ${source.revision}`,
    frame: 'Dimension reconstruction: local metres, common x/y-down datum',
    inputFingerprint: digest({
      schemaVersion: 1,
      source: 'ledger',
      scope: r.scope,
      head: r.fingerprint,
      policy,
    }),
    faces,
    edges,
    quantities,
    findings,
    edgeGroupHeld,
    edgeGroupQuantities,
    repeatabilityTolerance: policy.limitPercent,
    absoluteAccuracyVerified: false,
    quantityApproved: false,
    commercialAuthorized: false,
  };
  return {
    roof,
    requirements: requirementReview(roof),
    requirementsVersion: REQUIREMENTS_VERSION,
    ledgerHead: r.fingerprint,
    ledgerRevision: r.revision,
    sourceDocuments: r.binding.sources,
    manualReadings: r.rawReadings.filter((x) => x.method === 'manual'),
    scopeCitation: r.input.scope.cite,
  };
}
