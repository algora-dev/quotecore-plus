/** Isolated review-only native staging contract. Never commercial activation. */
import { canonicalJson, digest } from '../policy/approval';
import { bipId, findDocument, type BipRow } from './bip';
import {
  intentMatches,
  type NativeDraftIntent,
  type NativeDraftProposal,
} from './bip-native-handoff';
import { supplierFindings } from './bip-pricing';
export const BIP_NATIVE_STAGE_MARKER = 'bip-private-native-review-v1';
const stableId = (kind: 'session' | 'draft', key: string) => {
  const h = digest({ namespace: `qc.bip.native-stage.${kind}.v1`, key });
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-b${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
export type NativeStageSession = {
  id: string;
  company_id: string;
  user_id: string;
  source_kind: 'csv' | 'xlsx';
  source_name: string;
  source_basis: 'purchase';
  extracted_count: 1;
  context_types: string[];
};
export type NativeStageDraft = {
  id: string;
  session_id: string;
  company_id: string;
  user_id: string;
  source_index: 1;
  source_excerpt: string;
  draft_data: Record<string, unknown>;
  status: 'candidate';
  confirmed_hash: null;
  confirmed_at: null;
  component_id: null;
};
export type NativeStageRequest = {
  profileId: string;
  profileRevision: number;
  intent: NativeDraftIntent;
  currency: string;
  rulebookVersion: string;
  draftCanonical: string;
  session: NativeStageSession;
  draft: NativeStageDraft;
  commercialAuthorized: false;
};
/** Called only with a freshly rederived, schema-validated original/native proposal.
 * The transaction must independently check the current locked profile, live role,
 * currency, exact intent, eligibility and uniqueness, then write both rows or neither.
 * This helper alone is NOT approval to call any storage service. */
export function buildNativeStageRequest(
  company: string,
  user: string,
  row: BipRow,
  proposal: NativeDraftProposal,
): NativeStageRequest {
  const intent = row.state.nativeDraftIntents?.find((i) => i.key === proposal.key);
  const expectedKey = digest({
    namespace: 'qc.bip.native-draft-intent.v1',
    company,
    user,
    sourceHash: proposal.sourceHash,
    candidateIndex: proposal.candidateIndex,
  });
  if (
    row.id !== bipId(company, user) ||
    row.state.kind !== 'bip-v1' ||
    row.revision !== proposal.profileRevision + 1 ||
    !intent ||
    !intentMatches(intent, proposal, user) ||
    proposal.key !== expectedKey ||
    proposal.nativeWriteAuthorized !== false ||
    proposal.commercialAuthorized !== false ||
    digest({ rulebookVersion: proposal.rulebookVersion, draft: proposal.draft }) !==
      proposal.draftDigest
  )
    throw Error('Native staging requires a fresh exact private preparation receipt');
  const { j, d } = findDocument(row.state, proposal.jobId, proposal.documentId);
  if (
    j.purpose !== 'pricing' ||
    j.heldOut ||
    d.status !== 'registered' ||
    d.withdrawnAt ||
    d.deletion ||
    (d.format !== 'csv' && d.format !== 'xlsx') ||
    d.hash !== proposal.sourceHash ||
    d.pricingAnalysis?.sourceHash !== d.hash ||
    d.pricingAnalysis.incomplete ||
    !d.confirmedPrices?.includes(proposal.candidateIndex) ||
    !d.pricingAnalysis.candidates[proposal.candidateIndex] ||
    d.pricingAnalysis.candidates[proposal.candidateIndex].pack
  )
    throw Error('Original supplier evidence is no longer eligible for staging');
  const candidate = supplierFindings(
    row.state,
    new Date().toISOString().slice(0, 10),
  ).candidates.find(
    (c) => c.documentId === d.id && c.jobId === j.id && c.index === proposal.candidateIndex,
  );
  if (
    !candidate ||
    candidate.status !== 'reviewed' ||
    candidate.period !== 'in-date' ||
    candidate.coverageHeld ||
    !candidate.confirmed ||
    candidate.tax !== 'exclusive' ||
    candidate.currency !== proposal.currency ||
    candidate.reconciliation.otherSupplierSameName ||
    candidate.reconciliation.unresolvedDocuments
  )
    throw Error('Supplier candidate has changed or is no longer current');
  const sessionId = stableId('session', proposal.key),
    draftId = stableId('draft', proposal.key);
  return {
    profileId: row.id,
    profileRevision: row.revision,
    intent: { ...intent },
    currency: proposal.currency,
    rulebookVersion: proposal.rulebookVersion,
    draftCanonical: canonicalJson({
      rulebookVersion: proposal.rulebookVersion,
      draft: proposal.draft,
    }),
    session: {
      id: sessionId,
      company_id: company,
      user_id: user,
      source_kind: d.format,
      source_name: 'BIP supplier draft review',
      source_basis: 'purchase',
      extracted_count: 1,
      context_types: [BIP_NATIVE_STAGE_MARKER],
    },
    draft: {
      id: draftId,
      session_id: sessionId,
      company_id: company,
      user_id: user,
      source_index: 1,
      source_excerpt: `BIP candidate ${proposal.key}`,
      draft_data: structuredClone(proposal.draft),
      status: 'candidate',
      confirmed_hash: null,
      confirmed_at: null,
      component_id: null,
    },
    commercialAuthorized: false,
  };
}
/** The host must independently reread the selected exact columns in both native
 * tables with tenant/user filters, count completeness, authenticated access and
 * the transaction receipt/profile revision. Never verify against an insert echo. */
export function verifyNativeStageRows(
  request: NativeStageRequest,
  session: unknown,
  drafts: unknown,
) {
  if (
    canonicalJson(session) !== canonicalJson(request.session) ||
    !Array.isArray(drafts) ||
    drafts.length !== 1 ||
    canonicalJson(drafts[0]) !== canonicalJson(request.draft)
  )
    throw Error('Native candidate session/draft readback not verified');
  return {
    sessionId: request.session.id,
    draftId: request.draft.id,
    commercialAuthorized: false as const,
  };
}

/** Minimal receipt; no rate or draft copy. */
export function nativeStageReceipt(r: NativeStageRequest) {
  return {
    profile_id: r.profileId,
    profile_revision: r.profileRevision,
    company_id: r.session.company_id,
    user_id: r.session.user_id,
    session_id: r.session.id,
    draft_id: r.draft.id,
    intent: r.intent,
    currency: r.currency,
  };
}
