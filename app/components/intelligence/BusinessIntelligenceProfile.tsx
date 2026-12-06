'use client';
import { clientSupportError } from './client-support';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { QcButton } from '../ui/v2/QcButton';
import { createClient } from '@/app/lib/supabase/client';
import type {
  BipRow,
  BipStage,
  BipDepth,
  BipKind,
  bipFindings,
} from '@/app/lib/intelligence/owner-pilot/bip';
import type {
  nativePriceMatches,
  NativeCostPreview,
} from '@/app/lib/intelligence/owner-pilot/bip-pricing';
import type {
  NativeActivationResult,
  NativeActivationHistory,
} from '@/app/lib/intelligence/owner-pilot/bip-native-activation';
import type { NativeComponentPreview } from '@/app/lib/intelligence/owner-pilot/bip-native-activation-preview';
import type { NativeConfigurationApproval } from '@/app/lib/intelligence/owner-pilot/bip-native-approval';
import { HistoricalOutcomes, OutcomeEntry } from './HistoricalOutcomes';
import { NativeConfigurationReview } from './NativeConfigurationReview';
import type { NativeReviewResult } from '@/app/lib/intelligence/owner-pilot/bip-native-review';
import type {
  NativeDraftIntent,
  NativeDraftProposal,
} from '@/app/lib/intelligence/owner-pilot/bip-native-handoff';
import type {
  previewDefaults,
  defaultsStatus,
} from '@/app/lib/intelligence/owner-pilot/company-defaults';
export type BipResult = {
  bipInterviewEnabled?: boolean;
  bipKnowledgeEnabled?: boolean;
  bipNativeActivationEnabled?: boolean;
  nativeActivation?: NativeActivationResult;
  nativeActivationHistory?: NativeActivationHistory;
  priceMatch?: {
    revision: number;
    documentId: string;
    index: number;
    status: string;
    matches: ReturnType<typeof nativePriceMatches>;
    nativePreview?: NativeCostPreview;
    handoffProposal?: NativeDraftProposal;
    commercialAuthorized: false;
  };
  nativeStage?: { sessionId: string; draftId: string; commercialAuthorized: false };
  bipStageEnabled?: boolean;
  bipNativeReviewEnabled?: boolean;
  bipNativeApprovalEnabled?: boolean;
  nativeConfigurationApproval?: NativeConfigurationApproval;
  nativeComponentPreview?: NativeComponentPreview;
  nativeReview?: NativeReviewResult;
  nativeDraftIntent?: NativeDraftIntent;
  nativeWriteAuthorized?: false;
  defaultsProposal?: ReturnType<typeof previewDefaults>;
  defaults?: ReturnType<typeof defaultsStatus>;
  bip?: BipRow | null;
  findings?: ReturnType<typeof bipFindings>;
  bipNativeEnabled?: boolean;
  bipTablesEnabled?: boolean;
  bipWorkbooksEnabled?: boolean;
  bipSupplierPdfEnabled?: boolean;
  bipDeletionEnabled?: boolean;
  bucket?: string;
  path?: string;
  token?: string;
  url?: string;
};
const stages: { id: BipStage; label: string }[] = [
  { id: 'history', label: '1. Previous jobs' },
  { id: 'pricing', label: '2. Pricing and products' },
  { id: 'interview', label: '3. Smart Assistant interview' },
];
const depths: { id: BipDepth; label: string; description: string }[] = [
  { id: 'quick', label: 'Quick Start', description: '0–2 jobs · short conversation' },
  { id: 'recommended', label: 'Recommended', description: '5–6 jobs · more detailed conversation' },
  { id: 'comprehensive', label: 'Comprehensive', description: '20–30 jobs · deeper conversation' },
];
const kinds: { id: BipKind; label: string }[] = [
  { id: 'plan', label: 'Plan' },
  { id: 'takeoff', label: 'Takeoff / measurements' },
  { id: 'estimate', label: 'Internal estimate' },
  { id: 'material-schedule', label: 'Material schedule' },
  { id: 'supplier-quote', label: 'Supplier quote' },
  { id: 'sent-quote', label: 'Sent quote' },
  { id: 'actual-cost', label: 'Actual cost / invoice' },
  { id: 'other', label: 'Other evidence' },
];
const input = 'qc-owner-input';
const sha = async (f: File) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer())), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
function AllowanceEntry({
  busy,
  save,
}: {
  busy: boolean;
  save: (o: Record<string, unknown>) => void;
}) {
  const [location, setLocation] = useState(''),
    [physical, setPhysical] = useState(''),
    [material, setMaterial] = useState(''),
    [confirmed, setConfirmed] = useState(false);
  return (
    <details>
      <summary>Optional: record historical area comparison</summary>
      <p>
        Transcribe matching physical roof and estimated material areas from this original. Do not
        use purchase packs, unrelated scope or actual cost. This is a historical observation only.
      </p>
      <label>
        Page / table reference
        <input
          className={input}
          value={location}
          maxLength={200}
          onChange={(e) => setLocation(e.target.value)}
        />
      </label>
      <div className="qc-owner-grid">
        <label>
          Physical roof (m²)
          <input
            className={input}
            type="number"
            value={physical}
            onChange={(e) => setPhysical(e.target.value)}
          />
        </label>
        <label>
          Estimated material (m²)
          <input
            className={input}
            type="number"
            value={material}
            onChange={(e) => setMaterial(e.target.value)}
          />
        </label>
      </div>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />{' '}
        Same roof scope, same units, checked against original
      </label>
      <QcButton
        disabled={
          busy ||
          !location.trim() ||
          !confirmed ||
          !physical ||
          !material ||
          Number(physical) <= 0 ||
          Number(material) < Number(physical) ||
          Number(material) > 2 * Number(physical)
        }
        onClick={() => {
          save({
            id: crypto.randomUUID(),
            location,
            physicalM2: Number(physical),
            materialM2: Number(material),
            confirmed,
          });
          setConfirmed(false);
        }}
      >
        Save historical observation
      </QcButton>
    </details>
  );
}
function TableCandidateConfirmation({
  busy,
  save,
  label = 'Checked against original; same roof scope and units',
  button = 'Confirm historical area pair',
}: {
  busy: boolean;
  save: () => void;
  label?: string;
  button?: string;
}) {
  const [confirmed, setConfirmed] = useState(false);
  return (
    <div>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(e) => setConfirmed(e.target.checked)}
        />{' '}
        {label}
      </label>
      <QcButton
        disabled={busy || !confirmed}
        onClick={() => {
          save();
          setConfirmed(false);
        }}
      >
        {button}
      </QcButton>
    </div>
  );
}
function PackPurchaseReview({
  busy,
  review,
  invalidate,
}: {
  busy: boolean;
  review: (demand: string) => void;
  invalidate: () => void;
}) {
  const [demand, setDemand] = useState(''),
    [confirmed, setConfirmed] = useState(false);
  return (
    <details>
      <summary>Review whole-pack purchasing</summary>
      <p>
        Enter the material demand in the literal metric pack unit (m² or m), after separately
        deciding pitch, waste and coverage. This is not the physical roof measurement. No order or
        native draft will be created.
      </p>
      <label>
        Material demand for pack review
        <input
          className={input}
          inputMode="decimal"
          value={demand}
          maxLength={14}
          disabled={busy}
          onChange={(e) => {
            setDemand(e.target.value);
            setConfirmed(false);
            invalidate();
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(e) => {
            setConfirmed(e.target.checked);
            invalidate();
          }}
        />{' '}
        The original states the price per whole pack and its measured capacity; this demand uses the
        same metric unit and includes any intended allowances.
      </label>
      <QcButton
        disabled={
          busy || !confirmed || !/^\d{1,9}(?:\.\d{1,4})?$/.test(demand) || Number(demand) <= 0
        }
        onClick={() => review(demand)}
      >
        Preview whole-pack purchase
      </QcButton>
    </details>
  );
}
function PackPurchaseResult({ review }: { review: NonNullable<NativeCostPreview['packReview']> }) {
  const p = review.purchase;
  return (
    <div>
      {review.holds.map((h) => (
        <p key={h}>{h}</p>
      ))}
      {p && (
        <>
          <p>
            Illustrative whole-pack purchase: {p.materialDemand} {p.canonicalUnit} material demand →{' '}
            {p.packCount} whole packs × {p.packSize} {p.canonicalUnit} = {p.purchasedQuantity}{' '}
            {p.canonicalUnit} purchased capacity.
          </p>
          <p>
            Material-only purchase cost: {p.currency} {p.materialCost} ({p.currency} {p.packPrice}{' '}
            per pack, tax exclusive). Labour, physical measurements, waste, margins and tax have not
            been calculated. No purchase or native draft saved.
          </p>
        </>
      )}
    </div>
  );
}
function NativeStageReview({ busy, stage }: { busy: boolean; stage: () => void }) {
  const [approved, setApproved] = useState(false);
  return (
    <div>
      <p>
        Recheck the original and prepare one private native candidate for review. This does not
        confirm a component or change a price. Any BIP revision change removes the staged copy.
      </p>
      <label>
        <input
          type="checkbox"
          checked={approved}
          disabled={busy}
          onChange={(e) => setApproved(e.target.checked)}
        />{' '}
        I authorize staging the exact prepared candidate only.
      </label>
      <QcButton
        disabled={busy || !approved}
        onClick={() => {
          setApproved(false);
          stage();
        }}
      >
        Stage or verify private native candidate
      </QcButton>
    </div>
  );
}
function NativeDraftPreparation({
  proposal,
  busy,
  prepare,
}: {
  proposal: NativeDraftProposal;
  busy: boolean;
  prepare: () => void;
}) {
  const [approved, setApproved] = useState(false);
  return (
    <div>
      <h4>Prepare native pricing handoff</h4>
      <p>
        This records your review of the exact material-only draft, using native pricing rulebook{' '}
        {proposal.rulebookVersion}. Labour, waste and other component settings still need review.
        This preparation action does not write a native session, component or rate.
      </p>
      <details>
        <summary>Inspect all native draft fields</summary>
        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {JSON.stringify(proposal.draft, null, 2)}
        </pre>
      </details>
      <label>
        <input
          type="checkbox"
          checked={approved}
          disabled={busy}
          onChange={(e) => setApproved(e.target.checked)}
        />{' '}
        I authorize preparing this exact candidate for a later native pricing review, not activating
        a price.
      </label>
      <QcButton disabled={busy || !approved} onClick={prepare}>
        Save private draft preparation
      </QcButton>
    </div>
  );
}
function RevokePrivatePreparation({ busy, revoke }: { busy: boolean; revoke: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  return (
    <details>
      <summary>Discard private pricing preparation</summary>
      <p>
        This revokes the preparation, staged candidate and any saved configuration, not the original
        supplier evidence or existing commercial components. You can prepare the evidence again
        afterwards.
      </p>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(e) => setConfirmed(e.target.checked)}
        />{' '}
        Discard the private preparation and saved configuration
      </label>
      <QcButton disabled={busy || !confirmed} onClick={revoke}>
        Confirm private preparation revocation
      </QcButton>
    </details>
  );
}
function HistoricalDefaultReview({
  row,
  percent,
  busy,
  request,
  run,
  onSaved,
}: {
  row: BipRow;
  percent: number;
  busy: boolean;
  request: (body: Record<string, unknown>) => Promise<BipResult>;
  run: (label: string, fn: () => Promise<void>) => void;
  onSaved: (r: BipResult) => void;
}) {
  const [reason, setReason] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [proposal, setProposal] = useState<BipResult['defaultsProposal']>(),
    [saved, setSaved] = useState(false);
  const review = { revision: row.revision, reason, confirmed };
  return (
    <section className="qc-owner-card">
      <h3>Review historical allowance for future jobs</h3>
      <p>
        {percent}% is an observation-based candidate, not a purchase quantity. This optional
        proposal uses recommended 1% repeatability and the candidate illustrative allowance. It will
        not replace an active default.
      </p>
      <label>
        Reason this reflects current practice (shared with the company; omit private details)
        <textarea
          className={input}
          value={reason}
          maxLength={500}
          disabled={busy}
          onChange={(e) => {
            setReason(e.target.value);
            setProposal(undefined);
            setSaved(false);
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(e) => {
            setConfirmed(e.target.checked);
            setProposal(undefined);
            setSaved(false);
          }}
        />{' '}
        These jobs are comparable and the allowance represents our current intended practice. I
        authorize a company-wide settings proposal, without sharing original documents.
      </label>
      <QcButton
        disabled={busy || !reason.trim() || !confirmed || saved}
        onClick={() =>
          run('Preparing evidence-linked defaults…', async () => {
            const r = await request({ action: 'historical-defaults-preview', review });
            if (!r.defaultsProposal) throw Error('Proposal unavailable');
            setProposal(r.defaultsProposal);
          })
        }
      >
        Preview historical company default
      </QcButton>
      {proposal && (
        <div>
          <p>
            Future isolated jobs only: {proposal.settings.illustrativeWastePercent}% illustrative
            allowance, {proposal.settings.policy.limitPercent}% repeatability.{' '}
            {proposal.settings.historicalEvidence?.sampleJobs} historical jobs; evidence revision{' '}
            {row.revision}. No price, quote, geometry or purchase changes.
          </p>
          <QcButton
            variant="primary"
            disabled={busy}
            onClick={() =>
              run('Approving and verifying company default…', async () => {
                const r = await request({
                  action: 'historical-defaults-approve',
                  review,
                  proposalId: proposal.id,
                  fingerprint: proposal.fingerprint,
                  approved: true,
                });
                if (r.defaults?.active[0]?.ruleId !== proposal.id)
                  throw Error('Approved default not verified');
                setSaved(true);
                setProposal(undefined);
                onSaved(r);
              })
            }
          >
            Approve historical company default
          </QcButton>
          <QcButton disabled={busy} onClick={() => setProposal(undefined)}>
            Cancel
          </QcButton>
        </div>
      )}
      {saved && (
        <p role="status">
          Approved default saved and verified. Refresh saved BIP before further edits, and Company
          estimating defaults to review or revoke it.
        </p>
      )}
    </section>
  );
}
export function BusinessIntelligenceProfile({
  busy,
  request,
  run,
  focusOutcomes = false,
}: {
  focusOutcomes?: boolean;
  busy: boolean;
  request: (body: Record<string, unknown>) => Promise<BipResult>;
  run: (label: string, fn: () => Promise<void>) => void;
}) {
  const pathname = usePathname();
  const [interviewEnabled, setInterviewEnabled] = useState(false);
  const [knowledgeEnabled, setKnowledgeEnabled] = useState(false);
  const [activationHistory, setActivationHistory] = useState<NativeActivationHistory>(),
    [historyCheck, setHistoryCheck] = useState<NativeActivationResult>(),
    [activationEnabled, setActivationEnabled] = useState(false),
    [reviewEpoch, setReviewEpoch] = useState(0),
    [approvalEnabled, setApprovalEnabled] = useState(false),
    [reviewEnabled, setReviewEnabled] = useState(false),
    [stageEnabled, setStageEnabled] = useState(false),
    [stageReceipt, setStageReceipt] = useState<BipResult['nativeStage']>(),
    [priceMatch, setPriceMatch] = useState<BipResult['priceMatch']>(),
    [verifiedRule, setVerifiedRule] = useState<string | null>(null),
    [row, setRow] = useState<BipRow | null>(null),
    [loaded, setLoaded] = useState(false),
    [findings, setFindings] = useState<BipResult['findings']>(),
    [native, setNative] = useState(false),
    [tables, setTables] = useState(false),
    [workbooks, setWorkbooks] = useState(false),
    [supplierPdf, setSupplierPdf] = useState(false),
    [deletionEnabled, setDeletionEnabled] = useState(false),
    [deleteConfirm, setDeleteConfirm] = useState<string | null>(null),
    [label, setLabel] = useState(''),
    [holdout, setHoldout] = useState(false),
    [jobId, setJobId] = useState(''),
    [file, setFile] = useState<File | null>(null),
    [kind, setKind] = useState<BipKind>('plan'),
    [revision, setRevision] = useState(''),
    [date, setDate] = useState(''),
    [consent, setConsent] = useState(false),
    [processing, setProcessing] = useState<string | null>(null);
  function accept(r: BipResult) {
    if (r.bipInterviewEnabled !== undefined) setInterviewEnabled(r.bipInterviewEnabled);
    if (r.bipKnowledgeEnabled !== undefined) setKnowledgeEnabled(r.bipKnowledgeEnabled);
    setActivationHistory(undefined);
    setHistoryCheck(undefined);
    setReviewEpoch((v) => v + 1);
    setPriceMatch(undefined);
    setStageEnabled(!!r.bipStageEnabled);
    setReviewEnabled(!!r.bipNativeReviewEnabled);
    setApprovalEnabled(!!r.bipNativeApprovalEnabled);
    setActivationEnabled(!!r.bipNativeActivationEnabled);
    setStageReceipt(r.nativeStage);
    if (r.bip === undefined) throw Error('BIP saved state unavailable');
    setRow(r.bip);
    setFindings(r.findings);
    setNative(!!r.bipNativeEnabled);
    setTables(!!r.bipTablesEnabled);
    setWorkbooks(!!r.bipWorkbooksEnabled);
    setSupplierPdf(!!r.bipSupplierPdfEnabled);
    setDeletionEnabled(!!r.bipDeletionEnabled);
    setDeleteConfirm(null);
    setLoaded(true);
    setProcessing(null);
    return r.bip;
  }
  const refresh = async () => {
    accept(await request({ action: 'bip-get' }));
    setVerifiedRule(null);
  };
  const attempted = useRef(false);
  useEffect(() => {
    if (!loaded && !busy && !attempted.current) {
      attempted.current = true;
      run('Loading BIP…', refresh);
    }
  }, [loaded, busy, run]);
  const change = (change: Record<string, unknown>) =>
    run('Saving BIP progress…', async () => {
      accept(await request({ action: 'bip-change', revision: row!.revision, change }));
    });
  const evidence = (j: string, d: string, operation: string, observation?: unknown) =>
    run('Saving historical evidence…', async () => {
      accept(
        await request({
          action: 'bip-evidence',
          revision: row!.revision,
          jobId: j,
          documentId: d,
          operation,
          observation,
        }),
      );
    });
  const register = async (r: BipRow, j: string, d: string) =>
    accept(
      await request({ action: 'bip-register', revision: r.revision, jobId: j, documentId: d }),
    );
  const upload = async (r: BipRow, j: string, d: string, f: File) => {
    const u = await request({ action: 'bip-mint', revision: r.revision, jobId: j, documentId: d });
    if (!u.bucket || !u.path || !u.token) throw Error('Upload unavailable');
    const { error } = await createClient()
      .storage.from(u.bucket)
      .uploadToSignedUrl(u.path, u.token, f, {
        contentType: /\.xlsx$/i.test(f.name)
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : /\.csv$/i.test(f.name)
            ? 'text/csv'
            : 'application/pdf',
      });
    if (error)
      throw await clientSupportError(
        'client-upload',
        'Upload not confirmed. Try registering the uploaded original or retry with the same file.',
      );
    await register(r, j, d);
  };
  const addFile = () =>
    run('Saving private historical document…', async () => {
      if (!file || !row) throw Error('Choose a supported original');
      const d = crypto.randomUUID(),
        r = accept(
          await request({
            action: 'bip-reserve',
            revision: row.revision,
            jobId,
            document: {
              id: d,
              name: file.name,
              kind: row.state.stage === 'pricing' ? 'supplier-quote' : kind,
              revisionLabel: revision.trim() || 'Unknown',
              documentDate: date || null,
              size: file.size,
              hash: await sha(file),
              consent,
            },
          }),
        );
      if (!r) throw Error('Document reservation unavailable');
      setFile(null);
      setConsent(false);
      setRevision('');
      setDate('');
      await upload(r, jobId, d, file);
    });
  const s = row?.state,
    pricing = s?.stage === 'pricing',
    bundles = s?.jobs.filter((j) => !!j.purpose === pricing) ?? [],
    j = bundles.find((j) => j.id === jobId);
  return (
    <section className="qc-owner-card" aria-label="Complete your BIP">
      <h2>{focusOutcomes ? 'Improve my business' : 'Complete your BIP'}</h2>
      {focusOutcomes && findings && <HistoricalOutcomes findings={findings.outcomes} />}
      {stageReceipt && (
        <p role="status">
          Private native candidate staged and independently verified. Staging itself does not create
          a component or commercial price. Changes to BIP invalidate the staged copy.
        </p>
      )}
      <p>
        {focusOutcomes
          ? 'Select Previous jobs below to add or correct a comparison.'
          : 'Teach Intelligence how your business works, at your own pace.'}{' '}
        Every step is optional. Saved evidence is private to this account in the isolated workspace;
        it never activates a company rule or price automatically.
      </p>
      {interviewEnabled && (
        <div className="qc-owner-actions">
          <Link
            className="qc-button"
            data-qc-component="C02"
            data-qc-variant="secondary"
            data-qc-size="md"
            href={`${pathname.replace(/\/intelligence\/?$/, '')}/assistant?bip=interview`}
          >
            Open Smart Assistant interview
          </Link>
        </div>
      )}
      {knowledgeEnabled && (
        <div className="qc-owner-actions">
          <Link
            className="qc-button"
            data-qc-component="C02"
            data-qc-variant="secondary"
            data-qc-size="md"
            href={`${pathname.replace(/\/intelligence\/?$/, '')}/assistant?bip=knowledge`}
          >
            Look up private business knowledge
          </Link>
        </div>
      )}
      {activationEnabled && (
        <details>
          <summary>Native Smart Component creation history</summary>
          <p>
            Private preparation changes or original withdrawal do not reverse an already committed
            component. Use the ordinary library for edits or deletion. Receipt recovery never
            recreates a component.
          </p>
          <QcButton
            disabled={busy}
            onClick={() =>
              run('Loading native creation history…', async () => {
                setHistoryCheck(undefined);
                const r = await request({ action: 'bip-native-activation-history' });
                if (!r.nativeActivationHistory) throw Error('Creation history unavailable');
                setActivationHistory(r.nativeActivationHistory);
              })
            }
          >
            Load my creation receipts
          </QcButton>
          {activationHistory && (
            <>
              {!activationHistory.entries.length && <p>No creation receipts.</p>}
              {activationHistory.entries.map((e) => (
                <div key={e.fingerprint}>
                  <p>
                    Component {e.componentId} · projection {e.projectionDigest.slice(0, 12)}…
                  </p>
                  <QcButton
                    disabled={busy}
                    onClick={() =>
                      run('Verifying native component…', async () => {
                        const r = await request({
                          action: 'bip-check-native-activation',
                          fingerprint: e.fingerprint,
                        });
                        if (
                          !r.nativeActivation ||
                          r.nativeActivation.status === 'not-found' ||
                          r.nativeActivation.componentId !== e.componentId
                        )
                          throw Error('Creation receipt not verified');
                        setHistoryCheck(r.nativeActivation);
                      })
                    }
                  >
                    Verify component status
                  </QcButton>
                </div>
              ))}
              {activationHistory.more && <p>Showing the latest 100 receipts only.</p>}
            </>
          )}
          {historyCheck && historyCheck.status !== 'not-found' && (
            <p role="status">
              Component {historyCheck.componentId}:{' '}
              {historyCheck.status === 'verified'
                ? 'approved fields independently verified'
                : 'changed or unavailable; not recreated'}
            </p>
          )}
        </details>
      )}
      <div className="qc-owner-actions">
        <QcButton disabled={busy} onClick={() => run('Loading BIP…', refresh)}>
          {loaded ? 'Refresh saved BIP' : 'Review or resume BIP'}
        </QcButton>
        {loaded && !row && (
          <QcButton
            variant="primary"
            disabled={busy}
            onClick={() =>
              run('Starting BIP…', async () => {
                accept(await request({ action: 'bip-start' }));
              })
            }
          >
            Start optional BIP
          </QcButton>
        )}
      </div>
      {s && row && (
        <>
          <h3>Choose your setup depth</h3>
          <div className="qc-owner-grid">
            {depths.map((d) => (
              <div key={d.id}>
                <QcButton
                  disabled={busy}
                  variant={s.depth === d.id ? 'primary' : 'ghost'}
                  onClick={() => change({ operation: 'depth', depth: d.id })}
                >
                  {d.label}
                </QcButton>
                <p>{d.description}</p>
              </div>
            ))}
          </div>
          <p>Suggestions only, not quotas. Change depth or return later without losing progress.</p>
          <div className="qc-owner-actions">
            {stages.map((t) => (
              <QcButton
                key={t.id}
                disabled={busy}
                variant={s.stage === t.id ? 'primary' : 'ghost'}
                onClick={() => change({ operation: 'stage', stage: t.id, skip: false })}
              >
                {t.label}
                {s.skipped.includes(t.id) ? ' (skipped)' : ''}
              </QcButton>
            ))}
          </div>
          {s.stage !== 'interview' ? (
            <>
              <h3>{pricing ? 'Pricing and products' : 'Previous jobs'}</h3>
              {pricing ? (
                <p>
                  Save current supplier documents separately from historical jobs. Structured CSV
                  and supported XLSX evidence require exact headings: SKU, Product, Unit, Supplier
                  Price, Currency, Tax Treatment, Valid From, Valid Until. Use ISO dates, explicit
                  inclusive or exclusive tax treatment and a decimal rate. PDF supplier extraction
                  is restricted to qualified, single-page literal pipe-delimited tables. Other
                  layouts, scans and ambiguous coverage are held; PDF cost previews remain disabled.
                  XLSX is available only after private workbook qualification; formulas, ambiguous
                  formatting and incomplete coverage are held. All candidates are private and
                  read-only; nothing changes a native rate.
                </p>
              ) : (
                <p>
                  Add any available historical job bundles. Use a non-sensitive job label where
                  possible. PDF plans, estimates and quotes can be retained together.{' '}
                  {tables
                    ? 'CSV spreadsheet exports (1 MiB) can also be reviewed for explicit square-metre area pairs. XLSX is not supported yet.'
                    : 'Private CSV storage is not yet configured. XLSX is not supported yet.'}
                </p>
              )}
              <div className="qc-owner-grid">
                <label>
                  {pricing ? 'Supplier label' : 'Historical job label'}
                  <input
                    className={input}
                    maxLength={120}
                    value={label}
                    disabled={busy}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </label>
                {!pricing && (
                  <label>
                    <input
                      type="checkbox"
                      checked={holdout}
                      disabled={busy}
                      onChange={(e) => setHoldout(e.target.checked)}
                    />{' '}
                    Reserve for independent validation (exclude from learning)
                  </label>
                )}
              </div>
              <QcButton
                disabled={busy || !label.trim() || bundles.length >= (pricing ? 10 : 30)}
                onClick={() =>
                  run(pricing ? 'Adding supplier…' : 'Adding historical job…', async () => {
                    const id = crypto.randomUUID();
                    accept(
                      await request({
                        action: 'bip-change',
                        revision: row.revision,
                        change: {
                          operation: 'add-job',
                          jobId: id,
                          label,
                          heldOut: pricing ? false : holdout,
                          ...(pricing ? { purpose: 'pricing' } : {}),
                        },
                      }),
                    );
                    setJobId(id);
                    setLabel('');
                    setHoldout(false);
                  })
                }
              >
                {pricing ? 'Add supplier' : 'Add historical job'}
              </QcButton>
              {bundles.length > 0 && (
                <>
                  <label>
                    {pricing ? 'Choose supplier' : 'Choose historical job'}
                    <select
                      className={input}
                      disabled={busy}
                      value={jobId}
                      onChange={(e) => {
                        setJobId(e.target.value);
                        setFile(null);
                        setConsent(false);
                      }}
                    >
                      <option value="">{pricing ? 'Select a supplier' : 'Select a job'}</option>
                      {bundles.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.label}
                          {x.heldOut ? ' — held out' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  {j && (
                    <section className="qc-owner-card">
                      <h3>{j.label}</h3>
                      <p>
                        {j.heldOut
                          ? 'Held out from analysis and learning.'
                          : 'Available for evidence review.'}
                      </p>
                      {!pricing && (
                        <QcButton
                          disabled={
                            busy ||
                            j.documents.some(
                              (d) =>
                                !!d.learningTouched ||
                                !!d.analysis ||
                                !!d.tableAnalysis ||
                                !!d.processing,
                            ) ||
                            !!j.allowances?.length ||
                            !!j.outcomes?.length
                          }
                          onClick={() =>
                            change({ operation: 'holdout', jobId: j.id, heldOut: !j.heldOut })
                          }
                        >
                          {j.heldOut ? 'Include in evidence review' : 'Hold out for validation'}
                        </QcButton>
                      )}
                      <div className="qc-owner-grid">
                        {!pricing && (
                          <label>
                            Document type
                            <select
                              className={input}
                              value={kind}
                              disabled={busy}
                              onChange={(e) => setKind(e.target.value as BipKind)}
                            >
                              {kinds.map((k) => (
                                <option key={k.id} value={k.id}>
                                  {k.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <label>
                          Revision (if known)
                          <input
                            className={input}
                            value={revision}
                            maxLength={100}
                            disabled={busy}
                            onChange={(e) => setRevision(e.target.value)}
                          />
                        </label>
                        <label>
                          Document date (if known)
                          <input
                            className={input}
                            type="date"
                            value={date}
                            disabled={busy}
                            onChange={(e) => setDate(e.target.value)}
                          />
                        </label>
                        <label>
                          Original PDF (20 MiB){tables ? ' or CSV (1 MiB)' : ''}
                          {pricing && workbooks ? ' or XLSX (1 MiB)' : ''}
                          <input
                            className={input}
                            type="file"
                            accept={
                              'application/pdf,.pdf' +
                              (tables ? ',text/csv,.csv' : '') +
                              (pricing && workbooks ? ',.xlsx' : '')
                            }
                            disabled={busy}
                            onChange={(e) => {
                              setFile(e.target.files?.[0] ?? null);
                              setConsent(false);
                            }}
                          />
                        </label>
                      </div>
                      <label>
                        <input
                          type="checkbox"
                          checked={consent}
                          disabled={busy}
                          onChange={(e) => setConsent(e.target.checked)}
                        />{' '}
                        I authorize private storage of this original for BIP review. No AI
                        processing is authorized.
                      </label>
                      <QcButton
                        variant="primary"
                        disabled={
                          busy ||
                          !file ||
                          !consent ||
                          file.size < 1 ||
                          file.size >
                            (/\.(csv|xlsx)$/i.test(file.name) ? 1024 * 1024 : 20 * 1024 * 1024)
                        }
                        onClick={addFile}
                      >
                        {pricing
                          ? 'Save private supplier original'
                          : tables
                            ? 'Save historical original'
                            : 'Save historical PDF'}
                      </QcButton>
                      {!pricing && (
                        <OutcomeEntry
                          key={`${j.id}:${row.revision}`}
                          job={j}
                          busy={busy}
                          save={(doc, operation, observation) =>
                            evidence(j.id, doc, operation, observation)
                          }
                        />
                      )}
                      {j.documents.map((d) => (
                        <article key={d.id} className="qc-owner-line">
                          <div>
                            <strong>{d.name}</strong>
                            <p>
                              {kinds.find((k) => k.id === d.kind)?.label} · revision{' '}
                              {d.revisionLabel} · {d.documentDate ?? 'date unknown'} · {d.status}
                            </p>
                            {!d.withdrawnAt &&
                              !d.deletion &&
                              d.status === 'registered' &&
                              s.nativeDraftIntents
                                ?.filter((i) => i.documentId === d.id)
                                .map((i) => (
                                  <div key={i.fingerprint}>
                                    <p role="status">
                                      Candidate {i.candidateIndex + 1}: private draft preparation
                                      saved at profile revision {i.profileRevision}.{' '}
                                      {row.revision === i.profileRevision + 1
                                        ? 'Recheck original and native library before staging.'
                                        : 'Profile changed; re-review required.'}{' '}
                                      No commercial price is authorized.
                                    </p>
                                    <RevokePrivatePreparation
                                      busy={busy}
                                      revoke={() =>
                                        run('Revoking private pricing preparation…', async () => {
                                          accept(
                                            await request({
                                              action: 'bip-revoke-native-preparation',
                                              revision: row.revision,
                                              jobId: j.id,
                                              documentId: d.id,
                                              fingerprint: i.fingerprint,
                                              revokeConfirmed: true,
                                            }),
                                          );
                                        })
                                      }
                                    />
                                    {stageEnabled && row.revision === i.profileRevision + 1 && (
                                      <NativeStageReview
                                        busy={busy}
                                        stage={() =>
                                          run('Staging exact private candidate…', async () => {
                                            const r = await request({
                                              action: 'bip-stage-native-draft',
                                              revision: row.revision,
                                              jobId: j.id,
                                              documentId: d.id,
                                              candidateIndex: i.candidateIndex,
                                              fingerprint: i.fingerprint,
                                              stageApproved: true,
                                            });
                                            if (
                                              !r.nativeStage ||
                                              r.nativeStage.commercialAuthorized !== false
                                            )
                                              throw Error('Private native stage not verified');
                                            accept(r);
                                          })
                                        }
                                      />
                                    )}
                                    {reviewEnabled && row.revision === i.profileRevision + 1 && (
                                      <NativeConfigurationReview
                                        key={`${row.revision}:${i.fingerprint}:${reviewEpoch}`}
                                        busy={busy}
                                        revision={row.revision}
                                        fingerprint={i.fingerprint}
                                        approvalEnabled={approvalEnabled}
                                        activationEnabled={activationEnabled}
                                        activationRequest={(operation, fields) =>
                                          request(
                                            operation === 'bip-check-native-activation'
                                              ? { action: operation, fingerprint: i.fingerprint }
                                              : {
                                                  action: operation,
                                                  revision: row.revision,
                                                  jobId: j.id,
                                                  documentId: d.id,
                                                  candidateIndex: i.candidateIndex,
                                                  fingerprint: i.fingerprint,
                                                  ...fields,
                                                },
                                          )
                                        }
                                        approvalRequest={(operation, fields) =>
                                          request({
                                            action: operation,
                                            revision: row.revision,
                                            jobId: j.id,
                                            documentId: d.id,
                                            candidateIndex: i.candidateIndex,
                                            fingerprint: i.fingerprint,
                                            ...fields,
                                          })
                                        }
                                        request={(review) =>
                                          request({
                                            action: 'bip-review-native-draft',
                                            revision: row.revision,
                                            jobId: j.id,
                                            documentId: d.id,
                                            candidateIndex: i.candidateIndex,
                                            fingerprint: i.fingerprint,
                                            ...(review ? { review } : {}),
                                          })
                                        }
                                        run={run}
                                      />
                                    )}
                                  </div>
                                ))}
                            {d.status === 'deleted' ? (
                              <p>
                                Original deletion verified. Extracted evidence removed; minimal
                                audit metadata retained.
                              </p>
                            ) : d.deletion ? (
                              <>
                                <p>
                                  Deletion {d.deletion.status}. Excluded from learning and original
                                  access. Deletion is available after{' '}
                                  {new Date(
                                    Date.parse(d.deletion.requestedAt) + 86400000,
                                  ).toLocaleString()}{' '}
                                  (24-hour signed-upload expiry safeguard). No automatic deletion.
                                </p>
                                {deleteConfirm === d.id ? (
                                  <>
                                    <p>
                                      Confirm permanent removal of this original and its extracted
                                      observations. Approved company rules and audit receipts are
                                      not revoked or erased.
                                    </p>
                                    <QcButton
                                      disabled={
                                        busy ||
                                        !deletionEnabled ||
                                        Date.now() <
                                          Date.parse(d.deletion.requestedAt) + 86400000 ||
                                        (d.deletion.status === 'deleting' &&
                                          Date.now() - Date.parse(d.deletion.startedAt ?? '') <
                                            180000)
                                      }
                                      onClick={() =>
                                        run(
                                          'Deleting original and verifying absence…',
                                          async () => {
                                            accept(
                                              await request({
                                                action: 'bip-delete-original',
                                                revision: row.revision,
                                                jobId: j.id,
                                                documentId: d.id,
                                                consent: true,
                                              }),
                                            );
                                          },
                                        )
                                      }
                                    >
                                      Confirm delete original
                                    </QcButton>
                                    <QcButton
                                      disabled={busy}
                                      onClick={() => setDeleteConfirm(null)}
                                    >
                                      Cancel
                                    </QcButton>
                                  </>
                                ) : (
                                  <QcButton
                                    disabled={
                                      busy ||
                                      !deletionEnabled ||
                                      Date.now() < Date.parse(d.deletion.requestedAt) + 86400000
                                    }
                                    onClick={() => setDeleteConfirm(d.id)}
                                  >
                                    Review deletion
                                  </QcButton>
                                )}
                              </>
                            ) : (
                              <>
                                {d.status === 'pending' ? (
                                  <>
                                    <QcButton
                                      disabled={busy}
                                      onClick={() =>
                                        run('Verifying uploaded original…', async () => {
                                          await register(row, j.id, d.id);
                                        })
                                      }
                                    >
                                      Register uploaded{' '}
                                      {d.format === 'xlsx'
                                        ? 'XLSX'
                                        : d.format === 'csv'
                                          ? 'CSV'
                                          : 'PDF'}
                                    </QcButton>
                                    <label>
                                      Retry upload with the same original
                                      <input
                                        type="file"
                                        className={input}
                                        accept={
                                          d.format === 'xlsx'
                                            ? '.xlsx'
                                            : d.format === 'csv'
                                              ? '.csv,text/csv'
                                              : '.pdf,application/pdf'
                                        }
                                        disabled={busy}
                                        onChange={(e) => {
                                          const f = e.target.files?.[0];
                                          if (f)
                                            run('Retrying private upload…', async () => {
                                              if (f.size !== d.size || (await sha(f)) !== d.hash)
                                                throw Error('Choose the exact original file');
                                              await upload(row, j.id, d.id, f);
                                            });
                                        }}
                                      />
                                    </label>
                                  </>
                                ) : (
                                  <>
                                    <QcButton
                                      disabled={busy}
                                      onClick={() =>
                                        run('Opening verified original…', async () => {
                                          const r = await request({
                                            action: 'bip-open',
                                            revision: row.revision,
                                            jobId: j.id,
                                            documentId: d.id,
                                          });
                                          if (!r.url) throw Error('Original unavailable');
                                          window.location.assign(r.url);
                                        })
                                      }
                                    >
                                      Open original{' '}
                                      {d.format === 'xlsx'
                                        ? 'XLSX'
                                        : d.format === 'csv'
                                          ? 'CSV'
                                          : 'PDF'}
                                    </QcButton>
                                    {d.processing?.status === 'running' && (
                                      <>
                                        <p>
                                          Native extraction is running or its result is unconfirmed.
                                          Refresh saved BIP.
                                        </p>
                                        <QcButton
                                          disabled={busy}
                                          onClick={() =>
                                            run('Recovering interrupted extraction…', async () => {
                                              accept(
                                                await request({
                                                  action: 'bip-recover',
                                                  revision: row.revision,
                                                  jobId: j.id,
                                                  documentId: d.id,
                                                }),
                                              );
                                            })
                                          }
                                        >
                                          Recover after 3 minutes
                                        </QcButton>
                                      </>
                                    )}
                                    {d.processing?.status === 'failed' && (
                                      <p>
                                        Extraction failed or was interrupted. No automatic retry;
                                        the original is retained.
                                      </p>
                                    )}
                                    {!j.heldOut &&
                                      !d.withdrawnAt &&
                                      !d.analysis &&
                                      !d.tableAnalysis &&
                                      !d.pricingAnalysis &&
                                      d.processing?.status !== 'running' && (
                                        <>
                                          {processing === d.id ? (
                                            <>
                                              <p>
                                                {d.format === 'xlsx'
                                                  ? 'Extract literal supplier cells on the application server? Formulas are not evaluated; unsupported workbook coverage is held.'
                                                  : d.format === 'csv'
                                                    ? pricing
                                                      ? 'Extract explicit supplier price candidates from this CSV? No native price changes.'
                                                      : 'Extract explicit area pairs from this CSV in the application server? No external processing or OpenAI call.'
                                                    : pricing
                                                      ? 'Send this PDF to the private native supplier reader? Only explicit pipe-delimited literal rows are supported; no OCR, AI or native cost activation.'
                                                      : 'Send this PDF to the configured private native text processor? No OpenAI call.'}
                                              </p>
                                              <QcButton
                                                disabled={
                                                  busy ||
                                                  !(d.format === 'xlsx'
                                                    ? workbooks
                                                    : d.format === 'csv'
                                                      ? tables
                                                      : pricing
                                                        ? supplierPdf
                                                        : native)
                                                }
                                                onClick={() =>
                                                  run(
                                                    'Extracting literal document evidence…',
                                                    async () => {
                                                      accept(
                                                        await request({
                                                          action: 'bip-analyse',
                                                          revision: row.revision,
                                                          jobId: j.id,
                                                          documentId: d.id,
                                                          consent: true,
                                                        }),
                                                      );
                                                    },
                                                  )
                                                }
                                              >
                                                Confirm native extraction
                                              </QcButton>
                                              <QcButton
                                                disabled={busy}
                                                onClick={() => setProcessing(null)}
                                              >
                                                Cancel
                                              </QcButton>
                                            </>
                                          ) : (
                                            <QcButton
                                              disabled={
                                                busy ||
                                                !(d.format === 'xlsx'
                                                  ? workbooks
                                                  : d.format === 'csv'
                                                    ? tables
                                                    : pricing
                                                      ? supplierPdf
                                                      : native)
                                              }
                                              onClick={() => setProcessing(d.id)}
                                            >
                                              Review native evidence
                                            </QcButton>
                                          )}
                                          {!(d.format === 'xlsx'
                                            ? workbooks
                                            : d.format === 'csv'
                                              ? tables
                                              : pricing
                                                ? supplierPdf
                                                : native) && (
                                            <p>
                                              Private native processor not configured or this format
                                              is not qualified.
                                            </p>
                                          )}
                                        </>
                                      )}
                                    {d.withdrawnAt ? (
                                      <p>Withdrawn from learning; original and audit retained.</p>
                                    ) : (
                                      <>
                                        {!pricing &&
                                          !j.heldOut &&
                                          ['estimate', 'material-schedule', 'takeoff'].includes(
                                            d.kind,
                                          ) && (
                                            <AllowanceEntry
                                              busy={busy}
                                              save={(o) => evidence(j.id, d.id, 'add-allowance', o)}
                                            />
                                          )}
                                        <details>
                                          <summary>Evidence retention</summary>
                                          <p>
                                            Exclude this document and its observations from future
                                            learning. This does not delete stored data or revoke
                                            approved rules.
                                          </p>
                                          <QcButton
                                            disabled={busy}
                                            onClick={() =>
                                              evidence(j.id, d.id, 'withdraw-document')
                                            }
                                          >
                                            Withdraw from learning
                                          </QcButton>
                                        </details>
                                      </>
                                    )}
                                    {(j.allowances ?? [])
                                      .filter((o) => o.documentId === d.id)
                                      .map((o) => (
                                        <div key={o.id}>
                                          <p>
                                            {o.location}: {o.physicalM2} m² physical →{' '}
                                            {o.materialM2} m² estimated material{' '}
                                            {o.withdrawnAt ? ' · withdrawn' : ''}
                                          </p>
                                          {!o.withdrawnAt && !d.withdrawnAt && (
                                            <QcButton
                                              disabled={busy}
                                              onClick={() =>
                                                evidence(j.id, d.id, 'withdraw-allowance', o.id)
                                              }
                                            >
                                              Withdraw observation
                                            </QcButton>
                                          )}
                                        </div>
                                      ))}
                                    {d.pricingAnalysis && (
                                      <details open>
                                        <summary>
                                          Supplier price evidence: {d.pricingAnalysis.recordsRead}{' '}
                                          records
                                          {d.pricingAnalysis.incomplete ? ' · incomplete' : ''}
                                        </summary>
                                        {d.pricingAnalysis?.pdfCoverage && (
                                          <p>
                                            {d.pricingAnalysis?.pdfCoverage.pagesRead}/
                                            {d.pricingAnalysis?.pdfCoverage.pageCount} pages with
                                            supported literal rows ·{' '}
                                            {d.pricingAnalysis?.pdfCoverage.heldPages} held ·{' '}
                                            {d.pricingAnalysis?.pdfCoverage.unprocessedPages}{' '}
                                            unprocessed. PDF native cost previews are held pending
                                            broader qualification.
                                          </p>
                                        )}
                                        {d.pricingAnalysis.coverage && (
                                          <p>
                                            {d.pricingAnalysis.coverage.worksheets} worksheets ·{' '}
                                            {d.pricingAnalysis.coverage.cellsRead} cells ·{' '}
                                            {d.pricingAnalysis.coverage.formulaCells} formula cells
                                            held · {d.pricingAnalysis.coverage.heldRows} held rows.
                                            Incomplete supplier evidence cannot produce a native
                                            cost preview.
                                          </p>
                                        )}
                                        {d.pricingAnalysis.issues.map((issue, i) => (
                                          <p key={i}>{issue}</p>
                                        ))}
                                        {d.pricingAnalysis.candidates.map((c, i) => {
                                          const f = findings?.pricing.candidates.find(
                                            (x) => x.documentId === d.id && x.index === i,
                                          );
                                          return (
                                            <div key={i} className="qc-owner-line">
                                              <div>
                                                <strong>
                                                  {c.product} · {c.sku}
                                                </strong>
                                                <p>
                                                  {c.currency} {c.rate} / {c.unit} · tax {c.tax} ·{' '}
                                                  {c.validFrom} to {c.validUntil}
                                                </p>
                                                <p>
                                                  {c.location} ·{' '}
                                                  {f?.status ?? 'withdrawn or unavailable'}
                                                </p>
                                                {c.pack && (
                                                  <p>
                                                    Literal pack: {c.pack.quantity} {c.pack.unit}.
                                                    No purchasing conversion inferred.
                                                  </p>
                                                )}
                                                {f && (
                                                  <details>
                                                    <summary>
                                                      Validity and supplier reconciliation:{' '}
                                                      {f.period}
                                                    </summary>
                                                    <p>
                                                      Document revision label {f.revisionLabel} ·{' '}
                                                      {f.documentDate ?? 'document date unknown'}.
                                                      Supplier and revision labels are user-entered,
                                                      not verified identities.
                                                    </p>
                                                    <p>
                                                      Same SKU and supplier label:{' '}
                                                      {f.reconciliation.earlier} earlier,{' '}
                                                      {f.reconciliation.later} later,{' '}
                                                      {f.reconciliation.overlapping} overlapping
                                                      validity periods;{' '}
                                                      {f.reconciliation.basisConflicts} differing
                                                      literal product, SKU, unit, pack, currency or
                                                      tax bases.
                                                    </p>
                                                    {f.reconciliation.otherBundles > 0 && (
                                                      <p>
                                                        {f.reconciliation.otherBundles} matching SKU
                                                        records in other bundles; confirm supplier
                                                        identity.
                                                      </p>
                                                    )}
                                                    {f.reconciliation.sameNameOtherSku > 0 && (
                                                      <p>
                                                        {f.reconciliation.sameNameOtherSku}{' '}
                                                        same-name records with different SKUs;
                                                        resolve product identity.
                                                      </p>
                                                    )}
                                                    {f.reconciliation.otherSupplierSameName > 0 && (
                                                      <p>
                                                        {f.reconciliation.otherSupplierSameName}{' '}
                                                        same-name records under different supplier
                                                        labels; not proven equivalent products.
                                                      </p>
                                                    )}
                                                    {f.reconciliation.unresolvedDocuments > 0 && (
                                                      <p>
                                                        {f.reconciliation.unresolvedDocuments} other
                                                        supplier originals with unresolved evidence
                                                        coverage.
                                                      </p>
                                                    )}
                                                    {f.reconciliation.previous && (
                                                      <p>
                                                        Reviewed earlier literal observation:{' '}
                                                        {c.currency}{' '}
                                                        {f.reconciliation.previous.rate} / {c.unit},
                                                        valid until{' '}
                                                        {f.reconciliation.previous.validUntil};
                                                        revision label{' '}
                                                        {f.reconciliation.previous.revisionLabel},{' '}
                                                        {f.reconciliation.previous.location},
                                                        original{' '}
                                                        {f.reconciliation.previous.documentId}. Not
                                                        a verified replacement or live price.
                                                      </p>
                                                    )}
                                                    <p>
                                                      Dates do not prove supersession; duplicate and
                                                      uncertain evidence remains held.
                                                    </p>
                                                  </details>
                                                )}
                                                {f && !f.confirmed && (
                                                  <TableCandidateConfirmation
                                                    busy={busy}
                                                    label="I checked the product, rate, units, pack details (if present), currency, tax and dates against the original"
                                                    button="Confirm supplier evidence"
                                                    save={() =>
                                                      evidence(j.id, d.id, 'confirm-price', {
                                                        candidateIndex: i,
                                                        confirmed: true,
                                                      })
                                                    }
                                                  />
                                                )}{' '}
                                                {f && (
                                                  <QcButton
                                                    disabled={busy}
                                                    onClick={() =>
                                                      run(
                                                        'Checking existing native components…',
                                                        async () => {
                                                          setPriceMatch(undefined);
                                                          const r = await request({
                                                            action: 'bip-price-match',
                                                            revision: row.revision,
                                                            jobId: j.id,
                                                            documentId: d.id,
                                                            candidateIndex: i,
                                                            ...(d.pricingAnalysis?.pdfCoverage
                                                              ? { consent: true }
                                                              : {}),
                                                          });
                                                          if (
                                                            !r.priceMatch ||
                                                            r.priceMatch.revision !== row.revision
                                                          )
                                                            throw Error(
                                                              'Native library preview unavailable',
                                                            );
                                                          setPriceMatch(r.priceMatch);
                                                        },
                                                      )
                                                    }
                                                  >
                                                    {d.pricingAnalysis?.pdfCoverage
                                                      ? 'Recheck PDF with private worker and review component matches'
                                                      : 'Review possible native component matches'}
                                                  </QcButton>
                                                )}
                                                {f?.confirmed &&
                                                  c.pack &&
                                                  !d.pricingAnalysis?.pdfCoverage && (
                                                    <PackPurchaseReview
                                                      key={`${row.revision}:${d.id}:${i}`}
                                                      busy={busy}
                                                      invalidate={() => {
                                                        if (
                                                          priceMatch?.documentId === d.id &&
                                                          priceMatch.index === i
                                                        )
                                                          setPriceMatch(undefined);
                                                      }}
                                                      review={(demand) =>
                                                        run(
                                                          'Reviewing whole-pack purchase…',
                                                          async () => {
                                                            setPriceMatch(undefined);
                                                            const r = await request({
                                                              action: 'bip-price-match',
                                                              revision: row.revision,
                                                              jobId: j.id,
                                                              documentId: d.id,
                                                              candidateIndex: i,
                                                              packDemand: demand,
                                                              packConfirmed: true,
                                                            });
                                                            if (
                                                              !r.priceMatch ||
                                                              r.priceMatch.revision !==
                                                                row.revision ||
                                                              !r.priceMatch.nativePreview
                                                                ?.packReview
                                                            )
                                                              throw Error(
                                                                'Pack purchase review unavailable',
                                                              );
                                                            setPriceMatch(r.priceMatch);
                                                          },
                                                        )
                                                      }
                                                    />
                                                  )}{' '}
                                                {priceMatch?.documentId === d.id &&
                                                  priceMatch.index === i && (
                                                    <div>
                                                      <p>
                                                        Name and SKU collisions (including inactive
                                                        library components) are not verified
                                                        supplier or product identity. No import or
                                                        update.
                                                      </p>
                                                      {priceMatch.matches.length ? (
                                                        priceMatch.matches.map((m) => (
                                                          <p key={m.id}>
                                                            {m.name} · {m.match} · SKU{' '}
                                                            {m.sku ?? 'not recorded'} ·{' '}
                                                            {m.active === false
                                                              ? 'inactive'
                                                              : m.active === true
                                                                ? 'active'
                                                                : 'activity unknown'}{' '}
                                                            ·{' '}
                                                            {m.measurementType ??
                                                              'unknown measurement type'}{' '}
                                                            · component {m.id}
                                                          </p>
                                                        ))
                                                      ) : (
                                                        <p>
                                                          No matching library name or SKU in the
                                                          reviewed snapshot; this is not proof of a
                                                          new product.
                                                        </p>
                                                      )}
                                                      {priceMatch.nativePreview && (
                                                        <div>
                                                          <p>
                                                            Verified workspace currency:{' '}
                                                            {priceMatch.nativePreview
                                                              .companyCurrency ?? 'not established'}
                                                          </p>
                                                          {priceMatch.nativePreview.holds.map(
                                                            (h) => (
                                                              <p key={h}>{h}</p>
                                                            ),
                                                          )}
                                                          {priceMatch.nativePreview.packReview && (
                                                            <PackPurchaseResult
                                                              review={
                                                                priceMatch.nativePreview.packReview
                                                              }
                                                            />
                                                          )}
                                                          {priceMatch.nativePreview.draft && (
                                                            <>
                                                              <p>
                                                                Native material-only cost preview:{' '}
                                                                {c.currency}{' '}
                                                                {
                                                                  priceMatch.nativePreview.draft
                                                                    .materialRate
                                                                }{' '}
                                                                /{' '}
                                                                {
                                                                  priceMatch.nativePreview.draft
                                                                    .canonicalUnit
                                                                }
                                                                .{' '}
                                                                {
                                                                  priceMatch.nativePreview.draft
                                                                    .measurementType
                                                                }{' '}
                                                                · pitch{' '}
                                                                {
                                                                  priceMatch.nativePreview.draft
                                                                    .pitchType
                                                                }{' '}
                                                                · slot{' '}
                                                                {
                                                                  priceMatch.nativePreview.draft
                                                                    .takeoffSlot
                                                                }
                                                                .
                                                              </p>
                                                              <p>
                                                                Labour and waste are unknown. Review
                                                                all component assumptions before
                                                                activation; this preview does not
                                                                create or update a draft or
                                                                component.
                                                              </p>
                                                              {priceMatch.nativePreview.draft.warnings.map(
                                                                (w) => (
                                                                  <p key={w}>{w}</p>
                                                                ),
                                                              )}
                                                              {priceMatch.handoffProposal && (
                                                                <NativeDraftPreparation
                                                                  key={
                                                                    priceMatch.handoffProposal
                                                                      .fingerprint
                                                                  }
                                                                  proposal={
                                                                    priceMatch.handoffProposal
                                                                  }
                                                                  busy={busy}
                                                                  prepare={() => {
                                                                    const proposal =
                                                                      priceMatch.handoffProposal!;
                                                                    run(
                                                                      'Saving private draft preparation…',
                                                                      async () => {
                                                                        const r = await request({
                                                                          action:
                                                                            'bip-prepare-native-draft',
                                                                          revision:
                                                                            proposal.profileRevision,
                                                                          jobId: j.id,
                                                                          documentId: d.id,
                                                                          candidateIndex:
                                                                            proposal.candidateIndex,
                                                                          fingerprint:
                                                                            proposal.fingerprint,
                                                                          approved: true,
                                                                        });
                                                                        if (
                                                                          r.nativeWriteAuthorized !==
                                                                            false ||
                                                                          r.nativeDraftIntent
                                                                            ?.fingerprint !==
                                                                            proposal.fingerprint
                                                                        )
                                                                          throw Error(
                                                                            'Private draft preparation not verified',
                                                                          );
                                                                        accept(r);
                                                                      },
                                                                    );
                                                                  }}
                                                                />
                                                              )}
                                                            </>
                                                          )}
                                                        </div>
                                                      )}
                                                    </div>
                                                  )}
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </details>
                                    )}
                                    {d.tableAnalysis && (
                                      <details>
                                        <summary>
                                          Structured CSV evidence: {d.tableAnalysis.recordsRead}{' '}
                                          records{d.tableAnalysis.incomplete ? ' · incomplete' : ''}
                                        </summary>
                                        {d.tableAnalysis.issues.map((issue, i) => (
                                          <p key={i}>{issue}</p>
                                        ))}
                                        {d.tableAnalysis.candidates.map((c, i) => (
                                          <div key={i}>
                                            <p>
                                              {c.location}: {c.physicalM2} m² physical →{' '}
                                              {c.materialM2} m² estimated material
                                            </p>
                                            {!d.withdrawnAt &&
                                              !j.heldOut &&
                                              ['estimate', 'material-schedule', 'takeoff'].includes(
                                                d.kind,
                                              ) && (
                                                <TableCandidateConfirmation
                                                  busy={busy}
                                                  save={() =>
                                                    evidence(
                                                      j.id,
                                                      d.id,
                                                      'confirm-table-allowance',
                                                      {
                                                        id: crypto.randomUUID(),
                                                        candidateIndex: i,
                                                        confirmed: true,
                                                      },
                                                    )
                                                  }
                                                />
                                              )}
                                          </div>
                                        ))}
                                      </details>
                                    )}
                                    {d.analysis && (
                                      <details>
                                        <summary>
                                          Literal evidence: {d.analysis.pagesRead}/
                                          {d.analysis.pageCount} pages read
                                          {d.analysis.incomplete ? ' · incomplete' : ''}
                                        </summary>
                                        <p>
                                          {d.analysis.roles.join(', ') ||
                                            'No matching text categories'}
                                          . Not a verified estimate.
                                        </p>
                                        {d.analysis.hits.map((h, i) => (
                                          <p key={i}>
                                            Page {h.page}, line {h.line}: {h.excerpt}
                                          </p>
                                        ))}
                                        {d.analysis.hitsTruncated && (
                                          <p>Only the first 12 matching excerpts retained.</p>
                                        )}
                                      </details>
                                    )}
                                  </>
                                )}
                                {deletionEnabled && (
                                  <details>
                                    <summary>Delete original and evidence</summary>
                                    <p>
                                      Requesting deletion immediately withdraws this file from
                                      learning and blocks new access. A second confirmation after 24
                                      hours removes the original and extracted evidence, retaining
                                      minimal audit metadata. Existing approved defaults are not
                                      revoked.
                                    </p>
                                    {deleteConfirm === d.id ? (
                                      <>
                                        <QcButton
                                          disabled={busy}
                                          onClick={() =>
                                            run('Requesting document deletion…', async () => {
                                              accept(
                                                await request({
                                                  action: 'bip-request-deletion',
                                                  revision: row.revision,
                                                  jobId: j.id,
                                                  documentId: d.id,
                                                  consent: true,
                                                }),
                                              );
                                            })
                                          }
                                        >
                                          Confirm deletion request
                                        </QcButton>
                                        <QcButton
                                          disabled={busy}
                                          onClick={() => setDeleteConfirm(null)}
                                        >
                                          Cancel
                                        </QcButton>
                                      </>
                                    ) : (
                                      <QcButton
                                        disabled={busy}
                                        onClick={() => setDeleteConfirm(d.id)}
                                      >
                                        Request deletion
                                      </QcButton>
                                    )}
                                  </details>
                                )}
                              </>
                            )}
                          </div>
                        </article>
                      ))}
                    </section>
                  )}
                </>
              )}
              {!pricing && findings && (
                <details>
                  <summary>Historical evidence summary</summary>
                  <p>
                    {findings.analysedJobs} of {findings.learningJobs} learning jobs with native PDF
                    evidence · {findings.tableAnalysedJobs} with CSV evidence ·{' '}
                    {findings.heldOutJobs} held out · {findings.registeredDocuments} registered
                    learning documents.
                  </p>
                  {findings.roles.map((r) => (
                    <p key={r.role}>
                      {r.role}: {r.jobs.length} of {findings.analysedJobs} analysed jobs (
                      {r.jobs.map((j) => j.label).join(', ')})
                    </p>
                  ))}
                  <h3>Historical material allowance comparison</h3>
                  {verifiedRule && (
                    <p role="status">
                      Company default {verifiedRule} saved and verified. Review or revoke it in
                      Company estimating defaults.
                    </p>
                  )}
                  <p>
                    {findings.allowances.comparableJobs} comparable jobs.{' '}
                    {findings.allowances.conflicts.length} jobs require reconciliation of multiple
                    observations.
                  </p>
                  {findings.allowances.jobs.map((j) => (
                    <div key={j.jobId}>
                      <strong>{j.label}</strong>
                      {j.observations.map((o) => (
                        <p key={o.id}>
                          {o.percent}% · {o.location} · original {o.documentId}
                        </p>
                      ))}
                    </div>
                  ))}
                  {findings.allowances.median !== null && (
                    <p>
                      Observed median {findings.allowances.median}% (range {findings.allowances.min}
                      –{findings.allowances.max}%).
                    </p>
                  )}
                  {findings.allowances.candidatePercent !== null ? (
                    <p>
                      Candidate for discussion: {findings.allowances.candidatePercent}% illustrative
                      allowance. Review current practice before approval. No automatic setting
                      change.
                    </p>
                  ) : (
                    <p>
                      No candidate: at least three comparable jobs, no unresolved duplicate
                      observations and a range within two percentage points are required.
                    </p>
                  )}
                  {findings.allowances.candidatePercent !== null && (
                    <HistoricalDefaultReview
                      key={row.revision}
                      row={row}
                      percent={findings.allowances.candidatePercent}
                      busy={busy}
                      request={request}
                      run={run}
                      onSaved={(r) => {
                        accept(r);
                        setVerifiedRule(r.defaults!.active[0].ruleId);
                      }}
                    />
                  )}{' '}
                  {findings.limitations.map((l) => (
                    <p key={l}>{l}</p>
                  ))}
                </details>
              )}
              {pricing ? (
                <>
                  <p>
                    {findings?.pricing.candidates.length ?? 0} source-linked price candidates as of{' '}
                    {findings?.pricing.asOf ?? 'unknown'} (UTC). Duplicate, conflicting or
                    unresolved supplier evidence, expired prices and future prices are held.
                    Reviewed evidence is not approved native pricing.
                  </p>
                  <QcButton
                    disabled={busy}
                    onClick={() => change({ operation: 'stage', stage: 'interview', skip: false })}
                  >
                    {interviewEnabled
                      ? 'Continue to Smart Assistant interview'
                      : 'Review interview availability'}
                  </QcButton>
                  <QcButton
                    disabled={busy}
                    onClick={() => change({ operation: 'stage', stage: 'interview', skip: true })}
                  >
                    Skip pricing for now
                  </QcButton>
                </>
              ) : (
                <>
                  <QcButton
                    disabled={busy}
                    onClick={() => change({ operation: 'stage', stage: 'pricing', skip: false })}
                  >
                    Continue to pricing and products
                  </QcButton>
                  <QcButton
                    disabled={busy}
                    onClick={() => change({ operation: 'stage', stage: 'pricing', skip: true })}
                  >
                    Skip previous jobs for now
                  </QcButton>
                </>
              )}
            </>
          ) : (
            <>
              <h3>Smart Assistant interview</h3>
              <p>
                Continue in Smart Assistant when available. You can still review previous jobs,
                supplier information and company defaults; historical observations do not
                automatically become estimating rules.
              </p>
              {interviewEnabled ? (
                <Link
                  className="qc-button"
                  data-qc-component="C02"
                  data-qc-variant="primary"
                  data-qc-size="md"
                  href={`${pathname.replace(/\/intelligence\/?$/, '')}/assistant?bip=interview`}
                >
                  Open Smart Assistant interview
                </Link>
              ) : (
                <p>
                  The interview is not available for your current account. You can continue using
                  the other Intelligence tools.
                </p>
              )}
              <QcButton
                disabled={busy}
                onClick={() => change({ operation: 'stage', stage: 'history', skip: true })}
              >
                Skip interview and return to previous jobs
              </QcButton>
            </>
          )}
          <QcButton
            disabled={busy}
            onClick={() =>
              run('Exporting current private BIP record…', async () => {
                const r = await request({ action: 'bip-get' });
                if (!r.bip) throw Error('BIP unavailable');
                const u = URL.createObjectURL(
                  new Blob(
                    [
                      JSON.stringify(
                        { format: 'qc-bip-export-v1', profile: r.bip, findings: r.findings },
                        null,
                        2,
                      ),
                    ],
                    { type: 'application/json' },
                  ),
                );
                try {
                  const a = document.createElement('a');
                  a.href = u;
                  a.download = 'quotecore-bip-evidence.json';
                  a.click();
                } finally {
                  URL.revokeObjectURL(u);
                }
              })
            }
          >
            Export my BIP evidence (JSON)
          </QcButton>
          <p>
            Export contains private metadata, observations and historical approval attempts, not
            original files or company rules. Approval attempts alone do not confirm rule activation.
            Withdrawal excludes evidence from learning; it does not delete stored data or revoke
            approved defaults.
          </p>
          <p>
            Progress is saved on this account. Return to Jobs at any time to estimate manually. No
            completion percentage or mandatory setup.
          </p>
        </>
      )}
    </section>
  );
}
