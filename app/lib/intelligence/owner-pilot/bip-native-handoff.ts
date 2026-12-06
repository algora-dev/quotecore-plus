/** Private, durable preparation only. Never a native session, draft, component or price write. */
import { digest } from '../policy/approval';
import type { BipRow, BipState } from './bip';
import type { NativeCostPreview, SupplierPriceCandidate, supplierFindings } from './bip-pricing';
export type ReviewedSupplier = ReturnType<typeof supplierFindings>['candidates'][number];
/** Host derives the complete native draft using the existing rulebook and schema. */
export type NativeDraftSnapshot = { rulebookVersion: string; draft: Record<string, unknown> };
export type NativeDraftIntent = {
  key: string;
  fingerprint: string;
  draftDigest: string;
  sourceHash: string;
  candidateIndex: number;
  jobId: string;
  documentId: string;
  profileRevision: number;
  actor: string;
  at: string;
};
export type NativeDraftProposal = {
  key: string;
  fingerprint: string;
  draftDigest: string;
  profileRevision: number;
  rulebookVersion: string;
  sourceHash: string;
  candidateIndex: number;
  documentId: string;
  jobId: string;
  currency: string;
  draft: Record<string, unknown>;
  commercialAuthorized: false;
  nativeWriteAuthorized: false;
};
export function nativeDraftProposal(args: {
  company: string;
  user: string;
  row: BipRow;
  revision: number;
  candidate: ReviewedSupplier;
  original: SupplierPriceCandidate;
  preview: NativeCostPreview;
  snapshot: NativeDraftSnapshot;
}): NativeDraftProposal {
  const { company, user, row, revision, candidate: c, original, preview, snapshot } = args;
  const p = preview.draft,
    d = snapshot.draft;
  if (
    !p ||
    preview.holds.length ||
    preview.commercialAuthorized !== false ||
    preview.companyCurrency !== c.currency ||
    c.status !== 'reviewed' ||
    !c.confirmed ||
    c.period !== 'in-date' ||
    c.coverageHeld ||
    c.pack ||
    c.tax !== 'exclusive' ||
    c.reconciliation.otherSupplierSameName ||
    c.reconciliation.unresolvedDocuments ||
    c.product.length > 180
  )
    throw Error('Native draft preparation requires an unambiguous current supplier rate');
  if (
    !snapshot.rulebookVersion ||
    d.name !== original.product ||
    d.sku !== original.sku ||
    d.sourceUnit !== original.unit ||
    d.sourcePrice !== Number(original.rate) ||
    d.priceBasis !== 'purchase' ||
    d.materialRate !== p.materialRate ||
    !Number.isFinite(p.materialRate) ||
    p.materialRate <= 0 ||
    d.measurementType !== p.measurementType ||
    d.pitchType !== p.pitchType ||
    d.takeoffSlot !== p.takeoffSlot ||
    d.labourRate !== null ||
    d.wasteKind !== 'unknown' ||
    d.wasteValue !== null ||
    d.practicePricing !== false ||
    d.pricingStrategy !== 'per_unit' ||
    d.packPrice !== null ||
    d.packSize !== null
  )
    throw Error('Native draft differs from the verified material-only review');
  const key = digest({
    namespace: 'qc.bip.native-draft-intent.v1',
    company,
    user,
    sourceHash: c.sourceHash,
    candidateIndex: c.index,
  });
  const draftDigest = digest({ rulebookVersion: snapshot.rulebookVersion, draft: d });
  const fingerprint = digest({
    namespace: 'qc.bip.native-draft-approval.v1',
    company,
    user,
    profileId: row.id,
    profileRevision: revision,
    key,
    jobId: c.jobId,
    documentId: c.documentId,
    sourceHash: c.sourceHash,
    revisionLabel: c.revisionLabel,
    documentDate: c.documentDate,
    supplier: c.supplier,
    original,
    currency: c.currency,
    draftDigest,
  });
  return {
    key,
    fingerprint,
    draftDigest,
    profileRevision: revision,
    rulebookVersion: snapshot.rulebookVersion,
    sourceHash: c.sourceHash,
    candidateIndex: c.index,
    documentId: c.documentId,
    jobId: c.jobId,
    currency: c.currency,
    draft: d,
    commercialAuthorized: false,
    nativeWriteAuthorized: false,
  };
}
export function intentMatches(
  intent: NativeDraftIntent | undefined,
  proposal: NativeDraftProposal,
  user: string,
) {
  return (
    !!intent &&
    intent.key === proposal.key &&
    intent.fingerprint === proposal.fingerprint &&
    intent.draftDigest === proposal.draftDigest &&
    intent.sourceHash === proposal.sourceHash &&
    intent.candidateIndex === proposal.candidateIndex &&
    intent.documentId === proposal.documentId &&
    intent.jobId === proposal.jobId &&
    intent.profileRevision === proposal.profileRevision &&
    intent.actor === user
  );
}
export function prepareNativeDraftIntent(
  row: BipRow,
  proposal: NativeDraftProposal,
  user: string,
  at: string,
): BipState {
  if (row.revision !== proposal.profileRevision)
    throw Error('BIP changed; refresh draft preparation');
  const intents = row.state.nativeDraftIntents ?? [];
  if (
    row.state.events.length >= 1000 ||
    (!intents.some((i) => i.key === proposal.key) && intents.length >= 120)
  )
    throw Error('Private draft preparation audit capacity reached');
  const intent: NativeDraftIntent = {
    key: proposal.key,
    fingerprint: proposal.fingerprint,
    draftDigest: proposal.draftDigest,
    sourceHash: proposal.sourceHash,
    candidateIndex: proposal.candidateIndex,
    documentId: proposal.documentId,
    jobId: proposal.jobId,
    profileRevision: proposal.profileRevision,
    actor: user,
    at,
  };
  return {
    ...row.state,
    nativeDraftIntents: [...intents.filter((i) => i.key !== intent.key), intent],
    events: [
      ...row.state.events,
      { at, actor: user, action: 'prepare-native-draft-intent', target: intent.key },
    ],
  };
}
