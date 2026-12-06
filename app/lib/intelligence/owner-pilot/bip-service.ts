import { extractSupplierWorkbook } from './bip-workbook';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../policy/approval';
import {
  extractSupplierCsv,
  nativePriceMatches,
  supplierFindings,
  type NativePriceIdentity,
  type NativeCostPreview,
  type NativePackReviewRequest,
  type SupplierPriceCandidate,
  type SupplierPriceEvidence,
} from './bip-pricing';
import { extractCsvAreaEvidence } from './bip-table';
import {
  buildNativeStageRequest,
  nativeStageReceipt,
  verifyNativeStageRows,
  type NativeStageRequest,
} from './bip-native-stage-contract';
import {
  buildNativeActivation,
  verifyActivationRead,
  nativeActivationHistory,
  type NativeActivationRead,
  type NativeActivationReceipt,
  type NativeActivationRequest,
} from './bip-native-activation';
import { nativeComponentPreview } from './bip-native-activation-preview';
import {
  configurationApproval,
  approvalCanonical,
  verifyConfigurationApproval,
  type NativeConfigurationApproval,
} from './bip-native-approval';
import {
  nativeReviewResult,
  parseNativeReviewInput,
  validateNativeReviewOptions,
  type NativeReviewInput,
  type NativeReviewOptions,
  type NativeReviewCalculation,
} from './bip-native-review';
import {
  nativeDraftProposal,
  intentMatches,
  prepareNativeDraftIntent,
  type NativeDraftSnapshot,
  type NativeDraftProposal,
} from './bip-native-handoff';
import type { Dossier } from '../structured-geometry/roof-recognition';
import {
  changeHistoricalEvidence,
  addPricingAnalysis,
  addTableAnalysis,
  requestDocumentDeletion,
  claimDocumentDeletion,
  finishDocumentDeletion,
  addAnalysis,
  claimAnalysis,
  failAnalysis,
  bipFindings,
  bipId,
  changeBip,
  findDocument,
  initialBip,
  registerDocument,
  reserveDocument,
  revokeNativePreparation,
  verifyDocument,
  type BipRow,
  type BipState,
} from './bip';
/** The host binds these ports to the authenticated isolated database and private bucket.
 * No browser/client input can select the persistence scope or processing destination. */
export type BipPorts = {
  interviewEnabled?: () => boolean;
  knowledgeEnabled?: () => boolean;
  listNativeActivationReceipts?: () => Promise<unknown>;
  activationEnabled?: () => boolean;
  activateNativeComponent?: (request: NativeActivationRequest) => Promise<void>;
  readNativeActivation?: (fingerprint: string) => Promise<NativeActivationRead>;
  projectNativeComponent?: (
    draft: Record<string, unknown>,
    destinationId: string,
  ) => Promise<Record<string, unknown>>;
  approvalEnabled?: () => boolean;
  saveNativeApproval?: (
    stage: NativeStageRequest,
    approval: NativeConfigurationApproval,
    canonical: string,
  ) => Promise<void>;
  readNativeApproval?: (stage: NativeStageRequest) => Promise<NativeConfigurationApproval | null>;
  reviewEnabled?: () => boolean;
  readNativeReviewOptions?: () => Promise<NativeReviewOptions>;
  calculateNativeReview?: (
    source: Record<string, unknown>,
    input: NativeReviewInput,
  ) => Promise<NativeReviewCalculation>;
  stageEnabled?: () => boolean;
  stageNative?: (request: NativeStageRequest) => Promise<void>;
  readNativeStage?: (
    request: NativeStageRequest,
  ) => Promise<{ receipt: unknown; session: unknown; drafts: unknown }>;
  read: (id: string) => Promise<BipRow | null>;
  insert: (id: string, state: BipState) => Promise<void>;
  cas: (row: BipRow, state: BipState) => Promise<BipRow | null>;
  mint: (path: string) => Promise<{ bucket: string; path: string; token: string }>;
  download: (path: string, expectedBytes: number) => Promise<Buffer>;
  open: (path: string) => Promise<string>;
  nativeEnabled: () => boolean;
  tablesEnabled?: () => boolean;
  workbooksEnabled?: () => boolean;
  supplierPdfEnabled?: () => boolean;
  extractSupplierPdf?: (bytes: Buffer, hash: string) => Promise<SupplierPriceEvidence>;
  deletionEnabled?: () => boolean;
  removeVerified?: (path: string) => Promise<boolean>;
  readNativePriceIdentities?: () => Promise<NativePriceIdentity[]>;
  prepareNativeDraft?: (c: SupplierPriceCandidate) => Promise<NativeDraftSnapshot>;
  previewNativeCost?: (
    c: SupplierPriceCandidate,
    status: string,
    existingMatches: number,
    packReview?: NativePackReviewRequest,
  ) => Promise<NativeCostPreview>;
  extract: (bytes: Buffer, hash: string) => Promise<Dossier>;
};
type Access = { company: string; user: string; ports: BipPorts };
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const result = (a: Access, bip: BipRow | null) => ({
  bip,
  bipInterviewEnabled: !!a.ports.interviewEnabled?.(),
  bipKnowledgeEnabled: !!a.ports.interviewEnabled?.() && !!a.ports.knowledgeEnabled?.(),
  findings: bip ? bipFindings(bip.state) : bipFindings(initialBip()),
  bipNativeEnabled: a.ports.nativeEnabled(),
  bipTablesEnabled: !!a.ports.tablesEnabled?.(),
  bipWorkbooksEnabled: !!a.ports.workbooksEnabled?.(),
  bipSupplierPdfEnabled: !!a.ports.supplierPdfEnabled?.(),
  bipDeletionEnabled: !!a.ports.deletionEnabled?.(),
  bipStageEnabled: !!a.ports.stageEnabled?.(),
  bipNativeReviewEnabled: !!a.ports.stageEnabled?.() && !!a.ports.reviewEnabled?.(),
  bipNativeApprovalEnabled:
    !!a.ports.stageEnabled?.() && !!a.ports.reviewEnabled?.() && !!a.ports.approvalEnabled?.(),
  bipNativeActivationEnabled: activationEnabled(a),
});
const activationEnabled = (a: Access) =>
  !!a.ports.stageEnabled?.() &&
  !!a.ports.reviewEnabled?.() &&
  !!a.ports.approvalEnabled?.() &&
  !!a.ports.activationEnabled?.() &&
  !!a.ports.activateNativeComponent &&
  !!a.ports.readNativeActivation &&
  !!a.ports.projectNativeComponent;
async function read(a: Access): Promise<BipRow | null> {
  const id = bipId(a.company, a.user),
    row = await a.ports.read(id);
  if (!row) return null;
  if (row.id !== id || row.state?.kind !== 'bip-v1') throw Error('BIP identity unavailable');
  return row;
}
async function save(a: Access, row: BipRow, state: BipState) {
  const data = await a.ports.cas(row, state);
  if (!data) throw Error('BIP changed. Refresh saved progress.');
  if (
    data.id !== row.id ||
    data.revision !== row.revision + 1 ||
    canonicalJson(data.state) !== canonicalJson(state)
  )
    throw Error('BIP write not verified. Refresh saved progress.');
  return data;
}
export async function executeBip(
  a: Access,
  body: Record<string, unknown>,
  reauthorize: () => Promise<void>,
) {
  const action = body.action;
  await reauthorize();
  let row = await read(a);
  if (action === 'bip-get') return result(a, row);
  if (action === 'bip-start') {
    if (!row) {
      const id = bipId(a.company, a.user);
      await a.ports.insert(id, initialBip());
      row = await read(a);
      if (!row) throw Error('BIP could not be created');
    }
    return result(a, row);
  }
  if (action === 'bip-native-activation-history') {
    if (
      !activationEnabled(a) ||
      !a.ports.listNativeActivationReceipts ||
      Object.keys(body).length !== 1
    )
      throw Error('Native creation history unavailable');
    await reauthorize();
    const history = nativeActivationHistory(
      a.company,
      a.user,
      await a.ports.listNativeActivationReceipts(),
    );
    await reauthorize();
    return { ...result(a, row), nativeActivationHistory: history };
  }
  // Recovery precedes revision/source checks: it never writes, even after withdrawal.
  const activating = action === 'bip-activate-native-component',
    recovering = action === 'bip-check-native-activation';
  if (activating || recovering) {
    if (
      !activationEnabled(a) ||
      typeof body.fingerprint !== 'string' ||
      !/^[a-f0-9]{64}$/.test(body.fingerprint)
    )
      throw Error('Isolated native activation unavailable');
    const allowed = activating
      ? [
          'action',
          'revision',
          'jobId',
          'documentId',
          'candidateIndex',
          'fingerprint',
          'projectionDigest',
          'commercialApproved',
        ]
      : ['action', 'fingerprint'];
    if (
      Object.keys(body).some((k) => !allowed.includes(k)) ||
      (activating &&
        (body.commercialApproved !== true ||
          typeof body.projectionDigest !== 'string' ||
          !/^[a-f0-9]{64}$/.test(body.projectionDigest)))
    )
      throw Error('Separate exact commercial creation approval required');
    await reauthorize();
    const stored = await a.ports.readNativeActivation!(body.fingerprint);
    await reauthorize();
    const recovered = verifyActivationRead(a.company, a.user, body.fingerprint, stored);
    if (recovering) return { ...result(a, row), nativeActivation: recovered };
    if (recovered.status !== 'not-found') {
      const receipt = stored.receipt as NativeActivationReceipt;
      if (
        recovered.projectionDigest !== body.projectionDigest ||
        receipt.profile_revision !== body.revision ||
        receipt.source_job_id !== body.jobId ||
        receipt.source_document_id !== body.documentId ||
        receipt.candidate_index !== body.candidateIndex
      )
        throw Error('A different native creation receipt exists; inspect the existing component');
      return { ...result(a, row), nativeActivation: recovered };
    }
  }
  if (!row) throw Error('BIP changed. Refresh saved progress.');
  const staging = action === 'bip-stage-native-draft',
    approving = action === 'bip-approve-native-configuration',
    loadingApproval = action === 'bip-load-native-configuration' || activating,
    reviewing = action === 'bip-review-native-draft' || approving || loadingApproval,
    preparing = action === 'bip-prepare-native-draft',
    retry =
      preparing &&
      typeof body.revision === 'number' &&
      Number.isInteger(body.revision) &&
      row.revision === body.revision + 1;
  if (row.revision !== body.revision && !retry) throw Error('BIP changed. Refresh saved progress.');
  const s = row.state,
    at = new Date().toISOString();
  if (
    s.jobs.some((j) => j.documents.some((d) => d.processing?.status === 'running')) &&
    action !== 'bip-recover' &&
    action !== 'bip-open'
  )
    throw Error(
      'Native evidence extraction is running. Refresh or recover an interrupted extraction after 3 minutes.',
    );
  if (
    s.jobs.some((j) => j.documents.some((d) => d.deletion?.status === 'deleting')) &&
    action !== 'bip-delete-original'
  )
    throw Error('Original deletion in progress; refresh or retry after 3 minutes.');
  if (action === 'bip-change')
    return result(a, await save(a, row, changeBip(s, body.change, a.user, at)));
  if (action === 'bip-evidence') {
    const state = changeHistoricalEvidence(
      s,
      body.jobId,
      body.documentId,
      body.operation,
      body.observation,
      a.user,
      at,
    );
    if (body.operation !== 'add-outcome' && body.operation !== 'withdraw-outcome')
      return result(a, await save(a, row, state));
    await reauthorize();
    const saved = await save(a, row, state);
    await reauthorize();
    const verified = await read(a);
    if (
      !verified ||
      verified.revision !== saved.revision ||
      canonicalJson(verified.state) !== canonicalJson(saved.state)
    )
      throw Error('Historical comparison not verified; refresh');
    await reauthorize();
    return result(a, verified);
  }
  if (action === 'bip-revoke-native-preparation') {
    if (body.revokeConfirmed !== true)
      throw Error('Explicit private preparation revocation required');
    const next = revokeNativePreparation(
      s,
      body.jobId,
      body.documentId,
      body.fingerprint,
      a.user,
      at,
    );
    await reauthorize();
    const revoked = await save(a, row, next);
    await reauthorize();
    const verified = await read(a);
    if (
      !verified ||
      verified.revision !== revoked.revision ||
      canonicalJson(verified.state) !== canonicalJson(revoked.state)
    )
      throw Error('Private preparation revocation not verified; refresh');
    return result(a, verified);
  }
  if (action === 'bip-reserve')
    return result(
      a,
      await save(
        a,
        row,
        reserveDocument(
          s,
          body.jobId,
          body.document,
          a.user,
          at,
          !!a.ports.tablesEnabled?.(),
          !!a.ports.workbooksEnabled?.(),
        ),
      ),
    );
  const { j, d } = findDocument(s, body.jobId, body.documentId),
    supplierPdf = j.purpose === 'pricing' && (!d.format || d.format === 'pdf'),
    path = `${a.company}/${a.user}/${row.id}/history/${j.id}/${d.id}.${d.format ?? 'pdf'}`;
  if (action === 'bip-request-deletion') {
    if (body.consent !== true || !a.ports.deletionEnabled?.())
      throw Error('Deletion not qualified or authorized');
    return result(a, await save(a, row, requestDocumentDeletion(s, j.id, d.id, a.user, at)));
  }
  if (action === 'bip-delete-original') {
    if (body.consent !== true || !a.ports.deletionEnabled?.() || !a.ports.removeVerified)
      throw Error('Deletion not qualified or authorized');
    if (
      s.jobs.some((x) =>
        x.documents.some((v) => v.id !== d.id && v.deletion?.status === 'deleting'),
      )
    )
      throw Error('Another deletion is in progress');
    const claimed = await save(a, row, claimDocumentDeletion(s, j.id, d.id, a.user, at));
    let verified = false;
    try {
      await reauthorize();
      verified = await a.ports.removeVerified(path);
    } catch {
      /* hold failed deletion for explicit retry */
    }
    await reauthorize();
    return result(
      a,
      await save(
        a,
        claimed,
        finishDocumentDeletion(
          claimed.state,
          j.id,
          d.id,
          a.user,
          new Date().toISOString(),
          verified,
        ),
      ),
    );
  }
  if (d.deletion || d.status === 'deleted') throw Error('Original pending deletion or deleted');
  if (action === 'bip-recover')
    return result(a, await save(a, row, failAnalysis(s, j.id, d.id, a.user, at, true)));
  if (d.format === 'xlsx' && !a.ports.workbooksEnabled?.())
    throw Error('Private XLSX pipeline unavailable');
  if (d.format === 'csv' && !a.ports.tablesEnabled?.())
    throw Error('Private CSV pipeline unavailable');
  if (action === 'bip-mint') {
    if (d.status !== 'pending' || d.withdrawnAt) throw Error('Document already registered');
    const signed = await a.ports.mint(path);
    await reauthorize();
    const fresh = await read(a);
    if (!fresh || fresh.revision !== row.revision)
      throw Error('BIP changed; upload token not released');
    return signed;
  }
  if (action === 'bip-price-match' || preparing || staging || reviewing) {
    if (
      reviewing &&
      (!a.ports.stageEnabled?.() ||
        !a.ports.reviewEnabled?.() ||
        !a.ports.readNativeStage ||
        !a.ports.readNativeReviewOptions ||
        !a.ports.calculateNativeReview ||
        typeof body.fingerprint !== 'string' ||
        !/^[a-f0-9]{64}$/.test(body.fingerprint) ||
        body.packDemand !== undefined ||
        body.packConfirmed !== undefined ||
        body.stageApproved !== undefined ||
        body.approved !== undefined)
    )
      throw Error('Private native configuration review is unavailable');
    if (
      staging &&
      (!a.ports.stageEnabled?.() ||
        !a.ports.stageNative ||
        !a.ports.readNativeStage ||
        body.stageApproved !== true ||
        typeof body.fingerprint !== 'string' ||
        !/^[a-f0-9]{64}$/.test(body.fingerprint) ||
        body.packDemand !== undefined ||
        body.packConfirmed !== undefined)
    )
      throw Error('Explicit isolated native staging approval required');
    if (
      preparing &&
      (body.approved !== true ||
        typeof body.fingerprint !== 'string' ||
        !/^[a-f0-9]{64}$/.test(body.fingerprint) ||
        body.packDemand !== undefined ||
        body.packConfirmed !== undefined ||
        !a.ports.prepareNativeDraft)
    )
      throw Error('Explicit native draft preparation approval required');
    if (!a.ports.readNativePriceIdentities || !Number.isInteger(body.candidateIndex))
      throw Error('Native library review unavailable');
    const candidate = supplierFindings(s, at.slice(0, 10)).candidates.find(
      (c) => c.jobId === j.id && c.documentId === d.id && c.index === body.candidateIndex,
    );
    if (!candidate) throw Error('Supplier candidate unavailable');
    // Recheck original and current stricter table coverage, including legacy CSV evidence.
    const original = await a.ports.download(path, d.size);
    verifyDocument(d, original);
    if (sha(original) !== d.hash) throw Error('Original document hash changed');
    if (
      supplierPdf &&
      (body.consent !== true || !a.ports.supplierPdfEnabled?.() || !a.ports.extractSupplierPdf)
    )
      throw Error('Private supplier PDF recheck unavailable or not authorized');
    await reauthorize();
    const evidence = supplierPdf
      ? await a.ports.extractSupplierPdf!(original, d.hash)
      : d.format === 'xlsx'
        ? extractSupplierWorkbook(original, d.hash)
        : extractSupplierCsv(original, d.hash);
    if (
      !evidence.candidates[candidate.index] ||
      canonicalJson(evidence.candidates[candidate.index]) !==
        canonicalJson(d.pricingAnalysis?.candidates[candidate.index])
    )
      throw Error('Supplier evidence changed; review original');
    const status =
      evidence.incomplete || supplierPdf ? ('source-incomplete' as const) : candidate.status; // PDF previews held pending broader visual/identity qualification.
    let packReview: NativePackReviewRequest | undefined;
    if (body.packDemand !== undefined || body.packConfirmed !== undefined) {
      if (
        body.packConfirmed !== true ||
        typeof body.packDemand !== 'string' ||
        !/^\d{1,9}(?:\.\d{1,4})?$/.test(body.packDemand) ||
        Number(body.packDemand) <= 0 ||
        !candidate.pack ||
        !a.ports.previewNativeCost
      )
        throw Error('Explicit pack price, coverage and material demand confirmation required');
      // The ordinary draft remains held. Only fresh complete CSV/XLSX pack evidence may enter illustrative arithmetic.
      // Reconciliation status can mask confirmation/period under source-incomplete, so check each independently.
      packReview = {
        demand: body.packDemand,
        eligible:
          !supplierPdf &&
          evidence.packOnlyHold === true &&
          candidate.status === 'source-incomplete' &&
          candidate.confirmed &&
          candidate.period === 'in-date' &&
          candidate.reconciliation.unresolvedDocuments === 0 &&
          candidate.reconciliation.otherSupplierSameName === 0,
      };
    }
    await reauthorize();
    const items = await a.ports.readNativePriceIdentities(),
      matches = nativePriceMatches(candidate, items);
    const nativePreview = a.ports.previewNativeCost
      ? await a.ports.previewNativeCost(candidate, status, matches.length, packReview)
      : undefined;
    let handoffProposal: NativeDraftProposal | undefined;
    if (
      a.ports.prepareNativeDraft &&
      nativePreview?.draft &&
      !nativePreview.holds.length &&
      !matches.length &&
      !packReview &&
      !supplierPdf &&
      !evidence.incomplete &&
      candidate.status === 'reviewed' &&
      candidate.confirmed &&
      candidate.period === 'in-date' &&
      !candidate.coverageHeld &&
      !candidate.pack &&
      candidate.tax === 'exclusive' &&
      !candidate.reconciliation.otherSupplierSameName &&
      !candidate.reconciliation.unresolvedDocuments &&
      candidate.product.length <= 180
    ) {
      const snapshot = await a.ports.prepareNativeDraft(evidence.candidates[candidate.index]);
      handoffProposal = nativeDraftProposal({
        company: a.company,
        user: a.user,
        row,
        revision:
          staging || reviewing
            ? row.revision - 1
            : preparing
              ? Number(body.revision)
              : row.revision,
        candidate,
        original: evidence.candidates[candidate.index],
        preview: nativePreview,
        snapshot,
      });
    }
    await reauthorize();
    const fresh = await read(a);
    if (
      !fresh ||
      fresh.revision !== row.revision ||
      canonicalJson(fresh.state) !== canonicalJson(row.state)
    )
      throw Error('BIP changed; refresh supplier review');
    if (reviewing) {
      if (!handoffProposal || handoffProposal.fingerprint !== body.fingerprint)
        throw Error('Native review changed; re-review and prepare again');
      const request = buildNativeStageRequest(a.company, a.user, fresh, handoffProposal);
      const checkStage = async () => {
        await reauthorize();
        const stored = await a.ports.readNativeStage!(request);
        if (canonicalJson(stored.receipt) !== canonicalJson(nativeStageReceipt(request)))
          throw Error('Native stage receipt not verified');
        verifyNativeStageRows(request, stored.session, stored.drafts);
      };
      if (
        (approving || loadingApproval) &&
        (!a.ports.approvalEnabled?.() || !a.ports.saveNativeApproval || !a.ports.readNativeApproval)
      )
        throw Error('Private configuration approval unavailable');
      if (
        approving &&
        (body.configurationApproved !== true ||
          typeof body.reviewDigest !== 'string' ||
          !/^[a-f0-9]{64}$/.test(body.reviewDigest) ||
          body.review === undefined)
      )
        throw Error('Explicit exact configuration approval required');
      if (
        loadingApproval &&
        (body.review !== undefined ||
          body.configurationApproved !== undefined ||
          body.reviewDigest !== undefined)
      )
        throw Error('Saved configuration must be loaded without overrides');
      if (
        !approving &&
        !loadingApproval &&
        (body.configurationApproved !== undefined || body.reviewDigest !== undefined)
      )
        throw Error('Use separate configuration approval action');
      // Review never creates a stage, even when an earlier approval was given.
      await checkStage();
      await reauthorize();
      const options = validateNativeReviewOptions(await a.ports.readNativeReviewOptions!());
      const prior = loadingApproval ? await a.ports.readNativeApproval!(request) : null;
      if (loadingApproval && !prior) throw Error('No saved configuration approval for this stage');
      const rawInput = loadingApproval ? prior!.payload.input : body.review;
      const input =
        rawInput === undefined
          ? undefined
          : parseNativeReviewInput(rawInput, request.draft.draft_data, options);
      const calculation = input
        ? await a.ports.calculateNativeReview!(request.draft.draft_data, input)
        : undefined;
      // Independent second read: a stale library, capacity or staged candidate is not released.
      await checkStage();
      await reauthorize();
      const finalOptions = validateNativeReviewOptions(await a.ports.readNativeReviewOptions!());
      if (canonicalJson(options) !== canonicalJson(finalOptions))
        throw Error('Native review destination or capacity changed; retry');
      const identities = await a.ports.readNativePriceIdentities();
      if (nativePriceMatches(candidate, identities).length)
        throw Error('Native component identity changed; review again');
      if (
        items.length !== options.capacity.used ||
        identities.length !== finalOptions.capacity.used ||
        canonicalJson(items) !== canonicalJson(identities)
      )
        throw Error('Native component identity coverage changed or is incomplete; review again');
      await reauthorize();
      const final = await read(a);
      if (
        !final ||
        final.revision !== fresh.revision ||
        canonicalJson(final.state) !== canonicalJson(fresh.state)
      )
        throw Error('Native review no longer current; refresh');
      const nativeReview = nativeReviewResult(request, options, input, calculation);
      if (approving || loadingApproval) {
        const approval = configurationApproval(request, nativeReview);
        if (approving) {
          if (body.reviewDigest !== approval.review_digest)
            throw Error('Configuration changed; test and approve again');
          await reauthorize();
          await a.ports.saveNativeApproval!(
            request,
            approval,
            approvalCanonical(request, approval),
          );
        }
        await reauthorize();
        const stored = verifyConfigurationApproval(
          approval,
          await a.ports.readNativeApproval!(request),
        );
        await checkStage();
        await reauthorize();
        const after = await read(a);
        if (
          !after ||
          after.revision !== final.revision ||
          canonicalJson(after.state) !== canonicalJson(final.state)
        )
          throw Error('Configuration approval no longer current');
        // Derive the exact ordinary native projection. A distinct explicit action is required to create.
        const projected = a.ports.projectNativeComponent
          ? nativeComponentPreview(
              request,
              stored,
              await a.ports.projectNativeComponent(
                stored.payload.draft,
                stored.payload.destination.id,
              ),
            )
          : undefined;
        if (projected) {
          await checkStage();
          await reauthorize();
          const current = await read(a);
          if (
            !current ||
            current.revision !== after.revision ||
            canonicalJson(current.state) !== canonicalJson(after.state)
          )
            throw Error('Component projection no longer current');
        }
        if (activating) {
          if (!projected || body.projectionDigest !== projected.projectionDigest)
            throw Error('Native component projection changed; review and approve again');
          const commit = buildNativeActivation(
            request,
            stored,
            approvalCanonical(request, stored),
            projected,
            identities,
          );
          await reauthorize();
          await a.ports.activateNativeComponent!(commit);
          await reauthorize();
          const readback = verifyActivationRead(
            a.company,
            a.user,
            request.intent.fingerprint,
            await a.ports.readNativeActivation!(request.intent.fingerprint),
            commit.receipt,
          );
          await reauthorize();
          if (readback.status !== 'verified')
            throw Error(
              'Native component creation not verified; check activation status before retrying',
            );
          return { ...result(a, await read(a)), nativeActivation: readback };
        }
        return {
          ...result(a, after),
          nativeReview,
          nativeConfigurationApproval: stored,
          ...(projected ? { nativeComponentPreview: projected } : {}),
        };
      }
      return { ...result(a, final), nativeReview };
    }
    if (staging) {
      if (!handoffProposal || handoffProposal.fingerprint !== body.fingerprint)
        throw Error('Native staging changed; re-review and prepare again');
      const request = buildNativeStageRequest(a.company, a.user, fresh, handoffProposal);
      await reauthorize();
      await a.ports.stageNative!(request);
      await reauthorize();
      const stored = await a.ports.readNativeStage!(request);
      if (canonicalJson(stored.receipt) !== canonicalJson(nativeStageReceipt(request)))
        throw Error('Native stage receipt not verified');
      const verified = verifyNativeStageRows(request, stored.session, stored.drafts);
      await reauthorize();
      const final = await read(a);
      if (
        !final ||
        final.revision !== fresh.revision ||
        canonicalJson(final.state) !== canonicalJson(fresh.state)
      )
        throw Error('Native stage no longer current; refresh');
      return { ...result(a, final), nativeStage: verified };
    }
    if (preparing) {
      if (!handoffProposal || handoffProposal.fingerprint !== body.fingerprint)
        throw Error('Native draft preparation changed or is held; review again');
      const proposal = handoffProposal;
      if (retry) {
        const intent = fresh.state.nativeDraftIntents?.find((i) => i.key === proposal.key);
        if (!intentMatches(intent, proposal, a.user))
          throw Error('BIP changed; refresh supplier review');
        return {
          ...result(a, fresh),
          nativeDraftIntent: intent,
          nativeWriteAuthorized: false as const,
        };
      }
      const next = prepareNativeDraftIntent(fresh, proposal, a.user, at);
      await reauthorize();
      const captured = await save(a, fresh, next);
      await reauthorize();
      const verified = await read(a);
      const intent = verified?.state.nativeDraftIntents?.find((i) => i.key === proposal.key);
      if (
        !verified ||
        verified.revision !== captured.revision ||
        canonicalJson(verified.state) !== canonicalJson(captured.state) ||
        !intentMatches(intent, proposal, a.user)
      )
        throw Error('Draft preparation readback not verified; refresh saved progress');
      return {
        ...result(a, verified),
        nativeDraftIntent: intent,
        nativeWriteAuthorized: false as const,
      };
    }
    return {
      priceMatch: {
        revision: row.revision,
        documentId: d.id,
        index: candidate.index,
        status,
        matches,
        ...(nativePreview ? { nativePreview } : {}),
        ...(handoffProposal ? { handoffProposal } : {}),
        commercialAuthorized: false as const,
      },
    };
  }
  if (!['bip-register', 'bip-open', 'bip-analyse'].includes(String(action)))
    throw Error('Unknown BIP operation');
  if (
    action === 'bip-analyse' &&
    (body.consent !== true ||
      j.heldOut ||
      d.withdrawnAt ||
      d.status !== 'registered' ||
      d.analysis ||
      d.tableAnalysis ||
      d.pricingAnalysis ||
      d.processing?.status === 'running' ||
      (supplierPdf && (!a.ports.supplierPdfEnabled?.() || !a.ports.extractSupplierPdf)) ||
      (d.format !== 'csv' && d.format !== 'xlsx' && !a.ports.nativeEnabled()))
  )
    throw Error(
      'Native evidence processing unavailable, held out, already analysed or not authorized',
    );
  if (action === 'bip-open' && d.status !== 'registered')
    throw Error('Register the document first');
  if (action === 'bip-register' && d.status !== 'pending')
    throw Error('Document already registered');
  const b = await a.ports.download(path, d.size);
  verifyDocument(d, b);
  if (sha(b) !== d.hash) throw Error('Original document hash changed');
  if (action === 'bip-register') {
    await reauthorize();
    return result(a, await save(a, row, registerDocument(s, j.id, d.id, sha(b), b, a.user, at)));
  }
  if (action === 'bip-open') {
    await reauthorize();
    const url = await a.ports.open(path);
    await reauthorize();
    const fresh = await read(a);
    if (!fresh || fresh.revision !== row.revision)
      throw Error('BIP changed; original link not released');
    return { url };
  }
  // The already configured private native processor is the only processing destination. No AI calls.
  const claimed = await save(a, row, claimAnalysis(s, j.id, d.id, a.user, at));
  if ((d.format === 'csv' || d.format === 'xlsx' || supplierPdf) && j.purpose === 'pricing') {
    let evidence;
    try {
      await reauthorize();
      evidence = supplierPdf
        ? await a.ports.extractSupplierPdf!(b, d.hash)
        : d.format === 'xlsx'
          ? extractSupplierWorkbook(b, d.hash)
          : extractSupplierCsv(b, d.hash);
    } catch {
      await reauthorize();
      return result(
        a,
        await save(
          a,
          claimed,
          failAnalysis(claimed.state, j.id, d.id, a.user, new Date().toISOString()),
        ),
      );
    }
    await reauthorize();
    return result(
      a,
      await save(
        a,
        claimed,
        addPricingAnalysis(claimed.state, j.id, d.id, evidence, a.user, new Date().toISOString()),
      ),
    );
  }
  if (d.format === 'csv') {
    let evidence;
    try {
      await reauthorize();
      evidence = extractCsvAreaEvidence(b, d.hash);
    } catch {
      await reauthorize();
      return result(
        a,
        await save(
          a,
          claimed,
          failAnalysis(claimed.state, j.id, d.id, a.user, new Date().toISOString()),
        ),
      );
    }
    await reauthorize();
    return result(
      a,
      await save(
        a,
        claimed,
        addTableAnalysis(claimed.state, j.id, d.id, evidence, a.user, new Date().toISOString()),
      ),
    );
  }
  let dossier;
  try {
    await reauthorize();
    dossier = await a.ports.extract(b, d.hash);
  } catch {
    await reauthorize();
    return result(
      a,
      await save(
        a,
        claimed,
        failAnalysis(claimed.state, j.id, d.id, a.user, new Date().toISOString()),
      ),
    );
  }
  await reauthorize();
  return result(
    a,
    await save(
      a,
      claimed,
      addAnalysis(claimed.state, j.id, d.id, dossier, a.user, new Date().toISOString()),
    ),
  );
}
