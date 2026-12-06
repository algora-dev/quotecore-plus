/** B3.9.2a standard functional concepts, not products or mandatory code requirements. */
import type { CanonicalRoof, RoofQuantity } from './canonical-review';
export const REQUIREMENTS_VERSION = 1;
export const ROOF_REQUIREMENTS = [
  [
    'covering',
    'Roof covering',
    'Profile, gauge, finish, colour, layout, laps and sheet lengths',
    'roof|longrun|sheet|tile',
  ],
  ['underlay', 'Underlay', 'Type, laps and coverage', 'underlay|membrane'],
  ['insulation', 'Insulation', 'Type, thickness and coverage', 'insulation'],
  ['ridge', 'Ridge flashing', 'Detail, laps and termination', 'ridge'],
  ['hip', 'Hip flashing', 'Detail, laps and termination', 'hip'],
  ['valley', 'Valley flashing', 'Detail, width, laps and drainage', 'valley'],
  ['barge', 'Barge / rake flashing', 'Detail and rake boundary', 'barge|rake'],
  ['apron', 'Apron / wall flashing', 'Wall interfaces and abutments', 'apron|wall flashing'],
  [
    'other-flashing',
    'Other flashings / closures',
    'High edges, transitions, closures and junctions',
    'flashing|closure',
  ],
  [
    'fixings',
    'Fixings / sealants',
    'Product, spacing, fixing zones and substrate',
    'fixing|screw|fastener|sealant',
  ],
  [
    'penetrations',
    'Penetrations / openings',
    'Count, size, type and treatment',
    'penetration|boot|skylight',
  ],
  ['ventilation', 'Ventilation', 'System and capacity', 'vent'],
  ['gutter', 'Gutter / spouting', 'Scope, profile, outlets and edge assignment', 'gutter|spout'],
  ['outlets', 'Outlets / downpipes', 'Count, size, route and connections', 'outlet|downpipe'],
  [
    'labour',
    'Labour / installation',
    'Productivity, complexity, crew and method',
    'labour|labor|install',
  ],
  ['services', 'Subcontract / other services', 'Scope and service rates', 'service|subcontract'],
  [
    'access',
    'Access / safety',
    'Height, scaffold, edge protection and access',
    'scaffold|access|safety',
  ],
  ['lifting', 'Lifting / freight', 'Handling, delivery and lifting', 'lift|freight|crane|delivery'],
  [
    'removal',
    'Removal / disposal',
    'Existing roof, removal and waste disposal',
    'removal|disposal',
  ],
  [
    'warranty',
    'Warranty / terms / exclusions',
    'Contract conditions and exclusions',
    'warranty|terms',
  ],
] as const;
export type RequirementId = (typeof ROOF_REQUIREMENTS)[number][0];
export type ScopeDecision = {
  requirement: RequirementId;
  applicability: 'applicable' | 'excluded' | 'unknown';
  reason: string;
  fingerprint: string;
  actor: string;
  at: string;
  jobRevision: number;
};
export type RequirementRow = {
  id: RequirementId;
  label: string;
  detail: string;
  applicability: ScopeDecision['applicability'];
  state: 'proposed' | 'unresolved' | 'excluded';
  quantity: RoofQuantity | null;
  decision: ScopeDecision | null;
  reason: string;
};
export function requirementReview(
  roof: CanonicalRoof,
  history: readonly ScopeDecision[] = [],
): RequirementRow[] {
  return ROOF_REQUIREMENTS.map(([id, label, detail]) => {
    const decision =
      [...history]
        .reverse()
        .find((x) => x.requirement === id && x.fingerprint === roof.inputFingerprint) ?? null;
    let quantity: RoofQuantity | null = null;
    if (id === 'covering' || id === 'underlay' || id === 'insulation' || id === 'labour')
      quantity =
        roof.quantities.find((x) => x.basis === 'gross-surface' && x.value !== null) ?? null;
    if (id === 'penetrations')
      quantity =
        roof.quantities.find((x) => x.basis === 'opening-count' && x.value !== null) ?? null;
    if (id === 'ridge' || id === 'hip' || id === 'valley' || id === 'barge' || id === 'gutter') {
      const kind = id === 'barge' ? 'rake-candidate' : id === 'gutter' ? 'eave-candidate' : id;
      const es = roof.edges.filter((e) => e.kind === kind);
      if (!roof.edgeGroupHeld?.includes(kind)) {
        const exact =
          kind === 'ridge' || kind === 'hip' || kind === 'valley'
            ? roof.edgeGroupQuantities?.[kind]
            : undefined;
        if (exact) quantity = exact.value === null ? null : exact;
        else if (es.length && es.every((e) => e.physical !== null))
          quantity = {
            basis: 'physical-length',
            unit: 'm',
            value: es.reduce((s, e) => s + e.physical!, 0),
            features: es.map((e) => e.id),
          };
      }
    }
    const applicability = decision?.applicability ?? 'unknown';
    return {
      id,
      label,
      detail,
      applicability,
      state: applicability === 'excluded' ? 'excluded' : quantity ? 'proposed' : 'unresolved',
      quantity: applicability === 'excluded' ? null : quantity,
      decision,
      reason:
        applicability === 'excluded'
          ? 'Explicit job scope exclusion; physical observations retained.'
          : quantity
            ? id === 'gutter' || id === 'barge'
              ? 'Candidate edge length; gutter or flashing assignment not confirmed.'
              : id === 'labour'
                ? 'Roof area reference only; labour hours and productivity not established.'
                : id === 'penetrations'
                  ? 'Modelled opening count only; penetration type, treatment and complete job scope require verification.'
                  : 'Conditional physical basis only; scope, specification, purchase quantity and pricing not approved.'
            : 'No reliable quantity basis yet; review source and scope. Missing is not zero.',
    };
  });
}
export function appendScopeDecision(
  roof: CanonicalRoof,
  history: readonly ScopeDecision[],
  raw: unknown,
  actor: string,
  revision: number,
  at: string,
): ScopeDecision[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid scope decision');
  const x = raw as Record<string, unknown>;
  if (x.fingerprint !== roof.inputFingerprint || x.approved !== true)
    throw Error('Review changed or confirmation missing');
  if (
    !ROOF_REQUIREMENTS.some((r) => r[0] === x.requirement) ||
    typeof x.applicability !== 'string' ||
    !['applicable', 'excluded', 'unknown'].includes(x.applicability) ||
    typeof x.reason !== 'string' ||
    !x.reason.trim() ||
    x.reason.length > 500 ||
    /\u0000/.test(x.reason)
  )
    throw Error('Choose scope and provide a reason');
  if (history.length >= 200)
    throw Error('Scope review history limit reached; contact support before further changes');
  return [
    ...history,
    {
      requirement: x.requirement as RequirementId,
      applicability: x.applicability as ScopeDecision['applicability'],
      reason: x.reason.trim(),
      fingerprint: roof.inputFingerprint,
      actor,
      at,
      jobRevision: revision,
    },
  ];
}
