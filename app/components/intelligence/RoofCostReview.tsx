'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { QcButton, QcLinkButton } from '../ui/v2/QcButton';
import { CollapsibleSection } from './CollapsibleSection';
import type {
  CostSelection,
  CostPreview,
  CostReview,
  costOptions,
} from '@/app/lib/intelligence/roofing/native-cost-review';
import type { proposeMethod, methodStatus } from '@/app/lib/intelligence/roofing/company-methods';
type Options = ReturnType<typeof costOptions>;
type MethodProposal = ReturnType<typeof proposeMethod>;
export type HandoffOptions = {
  preview: CostPreview;
  destinations: { id: string; label: string }[];
};
export type HandoffResult = {
  quoteId: string;
  importId: string;
  href: string;
  count: number;
  unresolved: number;
  committed?: boolean;
  commercialAuthorized: false;
};
export type CostCommand = (
  action: string,
  fields: Record<string, unknown>,
) => Promise<{
  options?: Options;
  preview?: CostPreview;
  methodProposal?: MethodProposal;
  methodStatus?: ReturnType<typeof methodStatus>;
  handoffOptions?: HandoffOptions;
  handoff?: HandoffResult;
}>;
export function RoofCostReview({
  revision,
  sourceFingerprint,
  busy,
  run,
  command,
  saved,
  history,
  workspaceSlug,
  handoffEnabled = false,
}: {
  workspaceSlug: string;
  handoffEnabled?: boolean;
  revision: number;
  sourceFingerprint: string;
  busy: boolean;
  run: (label: string, work: () => Promise<void>) => unknown;
  command: CostCommand;
  saved?: CostReview;
  history?: CostReview[];
}) {
  const router = useRouter();
  const [transfer, setTransfer] = useState<HandoffOptions | null>(null),
    [destination, setDestination] = useState(''),
    [transferConfirmed, setTransferConfirmed] = useState(false),
    [handoff, setHandoff] = useState<HandoffResult | null>(null);
  const [options, setOptions] = useState<Options | null>(null),
    [selected, setSelected] = useState<Record<string, CostSelection>>({}),
    [preview, setPreview] = useState<CostPreview | null>(null),
    [confirmed, setConfirmed] = useState(false);
  const [methodRequirement, setMethodRequirement] = useState(''),
    [applicability, setApplicability] = useState(''),
    [methodProposal, setMethodProposal] = useState<MethodProposal | null>(null),
    [methodApproved, setMethodApproved] = useState(false),
    [revokeId, setRevokeId] = useState('');
  const resetMethod = () => {
    setMethodProposal(null);
    setMethodApproved(false);
  };
  const current =
    options?.revision === revision && options.fingerprint === sourceFingerprint ? options : null;
  const update = (key: string, change: Partial<CostSelection> | null) => {
    setSelected((old) => {
      const next = { ...old };
      if (change === null) delete next[key];
      else next[key] = { ...next[key], ...change };
      return next;
    });
    setPreview(null);
    setConfirmed(false);
    resetMethod();
  };
  const input = { sourceFingerprint, selections: Object.values(selected) };
  const money = (v: number, currency: string) =>
    `${currency} ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const p =
    preview?.jobRevision === revision && preview.sourceFingerprint === sourceFingerprint
      ? preview
      : null;
  return (
    <section className="qc-owner-card" aria-label="Pricing and quote handoff">
      <div className="qc-owner-line">
        <div>
          <h3>Pricing &amp; quote handoff</h3>
          <p>
            Match your measured roof items to your pricing library, review totals, then open as an
            editable draft in Job Space.
          </p>
        </div>
        {saved && !saved.revokedAt && (
          <QcButton
            disabled={busy}
            onClick={() =>
              run('Clearing saved pricing review…', async () => {
                await command('roof-cost-revoke', { approved: true });
                setOptions(null);
                setSelected({});
                setPreview(null);
                setConfirmed(false);
                resetMethod();
                setRevokeId('');
              })
            }
          >
            Reset pricing review
          </QcButton>
        )}
      </div>
      {handoffEnabled &&
        saved &&
        !saved.revokedAt &&
        saved.jobRevision + 1 === revision &&
        saved.sourceFingerprint === sourceFingerprint && (
          <div className="qc-intel-handoff-hero" aria-label="Open in Job Space">
            <div className="qc-owner-line" style={{ borderBottom: 0, paddingBottom: 0 }}>
              <div>
                <h4>Ready for Job Space</h4>
                <p>
                  Create a real draft quote (metric or imperial) with your reviewed items loaded and
                  editable in Quote Builder.
                </p>
              </div>
              <QcButton
                variant="primary"
                disabled={busy}
                onClick={() =>
                  run('Creating your draft quote and opening Job Space…', async () => {
                    const result = await command('roof-cost-quick-draft', {});
                    if (!result.handoff) throw Error('Could not create draft quote');
                    setHandoff(result.handoff);
                    router.push(result.handoff.href);
                  })
                }
              >
                Create Draft &amp; Open in Job Space →
              </QcButton>
            </div>
            {handoff && (
              <div className="qc-owner-actions">
                <span className="qc-intel-pill" data-tone="success">
                  {handoff.committed
                    ? `${handoff.count} item(s) added to draft quote`
                    : `${handoff.count} item(s) staged for review`}
                </span>
                <QcLinkButton variant="primary" href={handoff.href}>
                  {handoff.committed ? 'Open in Job Space →' : 'Open measurement review →'}
                </QcLinkButton>
              </div>
            )}
            <CollapsibleSection
              title="Attach to an existing empty draft instead"
              subtitle="Optional — use if you already created a blank draft quote manually"
              badge="Advanced"
            >
              <div className="qc-owner-actions">
                <QcButton
                  disabled={busy}
                  onClick={() =>
                    run('Loading eligible empty drafts…', async () => {
                      setTransfer(null);
                      setDestination('');
                      setTransferConfirmed(false);
                      setHandoff(null);
                      const result = await command('roof-cost-handoff-options', {});
                      if (!result.handoffOptions) throw Error('Current handoff unavailable');
                      setTransfer(result.handoffOptions);
                      if (result.handoffOptions.destinations.length === 1)
                        setDestination(result.handoffOptions.destinations[0].id);
                    })
                  }
                >
                  Load existing empty drafts
                </QcButton>
                <QcLinkButton
                  href={`/${workspaceSlug}/quotes/new`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  New empty draft (new tab)
                </QcLinkButton>
              </div>
              {transfer && (
                <>
                  <p>
                    {transfer.preview.lines.length} priced line(s) ready to transfer
                    {transfer.preview.unresolved.length > 0
                      ? ` · ${transfer.preview.unresolved.length} optional note(s) to finish in Job Space`
                      : ''}
                    .
                  </p>
                  {transfer.preview.unresolved.length > 0 && (
                    <details>
                      <summary>
                        Optional items to finish in Job Space ({transfer.preview.unresolved.length})
                      </summary>
                      {transfer.preview.unresolved.map((r) => (
                        <p key={r.id}>
                          {r.label} — {r.applicability}
                        </p>
                      ))}
                    </details>
                  )}
                  <label>
                    Choose an empty roofing draft
                    <select
                      className="qc-owner-input"
                      value={destination}
                      disabled={busy || !!handoff}
                      onChange={(e) => {
                        setDestination(e.target.value);
                        setTransferConfirmed(false);
                      }}
                    >
                      <option value="">Select a draft</option>
                      {transfer.destinations.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!transfer.destinations.length && (
                    <p>
                      No empty drafts found—use &ldquo;Create Draft &amp; Open in Job Space&rdquo;
                      above to create one automatically.
                    </p>
                  )}
                  <label className="qc-owner-check">
                    <input
                      type="checkbox"
                      checked={transferConfirmed}
                      disabled={busy || !!handoff}
                      onChange={(e) => setTransferConfirmed(e.target.checked)}
                    />{' '}
                    I will confirm quantities and pricing inside Job Space before sending.
                  </label>
                  <QcButton
                    variant="primary"
                    disabled={busy || !destination || !transferConfirmed || !!handoff}
                    onClick={() =>
                      run('Staging items into selected draft…', async () => {
                        const result = await command('roof-cost-handoff', {
                          quoteId: destination,
                          fingerprint: transfer.preview.fingerprint,
                          approved: true,
                        });
                        if (!result.handoff || result.handoff.commercialAuthorized !== false)
                          throw Error('Native import not verified');
                        setHandoff(result.handoff);
                        router.push(result.handoff.href);
                      })
                    }
                  >
                    Stage into selected draft
                  </QcButton>
                </>
              )}
            </CollapsibleSection>
          </div>
        )}
      {saved && (
        <p role="status">
          <span
            className="qc-intel-pill"
            data-tone={
              saved.revokedAt
                ? 'neutral'
                : saved.jobRevision + 1 === revision &&
                    saved.sourceFingerprint === sourceFingerprint
                  ? 'success'
                  : 'warning'
            }
          >
            {saved.revokedAt
              ? 'Previous pricing reset'
              : saved.jobRevision + 1 === revision && saved.sourceFingerprint === sourceFingerprint
                ? 'Pricing review saved'
                : 'Job changed since last pricing review'}
          </span>{' '}
          <small>Updated {new Date(saved.at).toLocaleString()}</small>
        </p>
      )}
      {!!history?.length && (
        <CollapsibleSection
          title={`Previous pricing receipts (${history.length})`}
          subtitle="Audit history of earlier pricing snapshots"
        >
          {[...history].reverse().map((r, i) => (
            <p key={i}>
              {new Date(r.at).toLocaleString()} · rev {r.jobRevision} · {r.source} ·{' '}
              {r.revokedAt ? 'Reset' : 'Superseded'}
            </p>
          ))}
        </CollapsibleSection>
      )}
      <QcButton
        variant={
          saved && !saved.revokedAt && saved.jobRevision + 1 === revision ? 'ghost' : 'primary'
        }
        disabled={busy}
        onClick={() =>
          run('Loading your pricing library matches…', async () => {
            setOptions(null);
            setSelected({});
            setPreview(null);
            setConfirmed(false);
            resetMethod();
            setRevokeId('');
            const r = await command('roof-cost-options', {});
            if (!r.options) throw Error('Cost review options unavailable');
            setOptions(r.options);
            setSelected(Object.fromEntries(r.options.suggestions.map((s) => [s.requirement, s])));
          })
        }
      >
        {current ? 'Refresh pricing choices' : 'Match products & calculate pricing'}
      </QcButton>
      {current && (
        <>
          {current.suggestions.length > 0 && (
            <p role="status">
              <span className="qc-intel-pill" data-tone="accent">
                {current.suggestions.length} product match(es) pre-selected
              </span>{' '}
              Adjust any component below, then preview and save to open in Job Space.
            </p>
          )}
          {current.methods !== undefined && (
            <CollapsibleSection
              title="Saved company estimating methods"
              subtitle="Reusable product mappings approved from earlier jobs"
              badge={`${current.methods.length} saved`}
            >
              {!current.methods.length && <p>No saved company methods yet.</p>}
              {current.methods.map((m) => {
                const r = current.requirements.find((r) => r.id === m.settings.requirement),
                  item = r?.items.find(
                    (i) =>
                      i.id === m.settings.libraryId && i.revision === m.settings.libraryRevision,
                  );
                const usable =
                  !!r &&
                  !!item &&
                  !current.methodConflicts?.includes(m.settings.requirement) &&
                  current.collectionRevision === m.settings.collectionRevision &&
                  current.currency === m.settings.currency;
                return (
                  <div className="qc-owner-card" key={m.ref.id}>
                    <strong>
                      {m.settings.requirement} · {item?.name ?? 'Component unavailable or revised'}
                    </strong>
                    <p>{m.settings.applicability}</p>
                    <p>
                      {usable
                        ? 'Current mapping available'
                        : 'Held: scope, collection, currency, conflict or component revision changed'}{' '}
                      · approved {new Date(m.atMs).toLocaleString()}
                    </p>
                    <details>
                      <summary>Method provenance</summary>
                      <p>
                        {m.ref.id} · {m.ref.revision} · source job {m.settings.source.jobId}{' '}
                        revision {m.settings.source.jobRevision} · {m.settings.source.sourceHash} ·{' '}
                        {m.settings.source.costFingerprint}
                      </p>
                    </details>
                    <QcButton
                      disabled={busy || !usable}
                      onClick={() => {
                        if (r && item && usable)
                          update(r.id, {
                            requirement: r.id,
                            libraryId: item.id,
                            libraryRevision: item.revision,
                            reason: '',
                            zeroMaterialApproved: false,
                            zeroLabourApproved: false,
                            method: m.ref,
                          });
                      }}
                    >
                      Use mapping for this job
                    </QcButton>
                    <label className="qc-owner-check">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={revokeId === m.ref.id}
                        onChange={(e) => setRevokeId(e.target.checked ? m.ref.id : '')}
                      />{' '}
                      Revoke this company method (all future uses)
                    </label>
                    <QcButton
                      disabled={busy || revokeId !== m.ref.id}
                      onClick={() =>
                        run('Revoking company method…', async () => {
                          const x = await command('roof-cost-method-revoke', {
                            method: m.ref,
                            approved: true,
                          });
                          if (!x.methodStatus) throw Error('Method revocation not verified');
                          setOptions(null);
                          setSelected({});
                          setPreview(null);
                          setConfirmed(false);
                          resetMethod();
                          setRevokeId('');
                        })
                      }
                    >
                      Revoke approved method
                    </QcButton>
                  </div>
                );
              })}
            </CollapsibleSection>
          )}
          <p>
            Library: {current.collection} · {current.currency}. Review product applicability,
            supplier pricing, tax basis and overlap of scope. Only the default collection and
            supported native scalar methods are available.
          </p>
          {!current.requirements.length && (
            <p>
              No supported, included requirement with a usable physical quantity. Review scope and
              source first.
            </p>
          )}
          {current.requirements.map((r) => {
            const s = selected[r.id],
              item = r.items.find((i) => i.id === s?.libraryId);
            return (
              <div className="qc-owner-card" key={r.id}>
                <strong>{r.label}</strong>
                <p>
                  {r.quantity.value?.toLocaleString(undefined, { maximumFractionDigits: 3 })}{' '}
                  {r.quantity.unit} · {r.quantity.basis}
                </p>
                <label>
                  Native component
                  <select
                    className="qc-owner-input"
                    disabled={busy}
                    value={s?.libraryId ?? ''}
                    onChange={(e) => {
                      const i = r.items.find((i) => i.id === e.target.value);
                      update(
                        r.id,
                        i
                          ? {
                              requirement: r.id,
                              libraryId: i.id,
                              libraryRevision: i.revision,
                              reason: '',
                              zeroMaterialApproved: false,
                              zeroLabourApproved: false,
                              method: undefined,
                            }
                          : null,
                      );
                    }}
                  >
                    <option value="">Not priced in this review</option>
                    {r.items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} · {String(i.strategy)}
                      </option>
                    ))}
                  </select>
                </label>
                {s && item && (
                  <>
                    {s.method && (
                      <div className="qc-owner-actions" style={{ marginTop: 4 }}>
                        <span className="qc-intel-pill" data-tone="accent">
                          Applied from your company rule
                        </span>
                        <QcButton
                          disabled={busy}
                          onClick={() => update(r.id, { method: undefined, reason: '' })}
                        >
                          Override for this job
                        </QcButton>
                      </div>
                    )}
                    <p>
                      Saved material rate: {String(item.materialRate)} · labour rate:{' '}
                      {String(item.labourRate)}. Pack cost uses native pack settings where
                      applicable.
                    </p>
                    <label>
                      Why this component and quantity basis apply (source / method)
                      <textarea
                        className="qc-owner-input"
                        rows={2}
                        maxLength={500}
                        disabled={busy}
                        value={s.reason}
                        onChange={(e) => update(r.id, { reason: e.target.value })}
                      />
                    </label>
                    <label className="qc-owner-check">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={s.zeroMaterialApproved}
                        onChange={(e) => update(r.id, { zeroMaterialApproved: e.target.checked })}
                      />{' '}
                      Explicitly confirm zero material / pack cost if applicable
                    </label>
                    <label className="qc-owner-check">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={s.zeroLabourApproved}
                        onChange={(e) => update(r.id, { zeroLabourApproved: e.target.checked })}
                      />{' '}
                      Explicitly confirm zero labour rate if applicable
                    </label>
                  </>
                )}
              </div>
            );
          })}
          <QcButton
            variant="primary"
            disabled={
              busy || !input.selections.length || input.selections.some((s) => !s.reason.trim())
            }
            onClick={() =>
              run('Calculating conditional native costs…', async () => {
                setPreview(null);
                setConfirmed(false);
                resetMethod();
                const r = await command('roof-cost-preview', { input });
                if (!r.preview) throw Error('Cost preview unavailable');
                setPreview(r.preview);
              })
            }
          >
            Calculate candidate costs
          </QcButton>
        </>
      )}
      {p && (
        <>
          <p className="qc-owner-warning">
            Partial direct costs only. No tax, margins, customer total, quantity approval or order
            authorization. Other requirements remain unresolved or unpriced.
          </p>
          <div className="qc-owner-table">
            <table>
              <thead>
                <tr>
                  <th>Requirement / component</th>
                  <th>Physical → native priced basis</th>
                  <th>Material</th>
                  <th>Labour</th>
                </tr>
              </thead>
              <tbody>
                {p.lines.map((l) => (
                  <tr key={l.requirement}>
                    <td>
                      {l.requirement} · {l.name}
                      <p>
                        {l.wasteType} waste ({l.wastePercent}%)
                      </p>
                    </td>
                    <td>
                      {l.physical.value?.toLocaleString()} → {l.nativeQuantity.toLocaleString()}{' '}
                      {l.physical.unit}
                      {l.pricedQuantity !== null && (
                        <p>{l.pricedQuantity} native pricing units / packs</p>
                      )}
                    </td>
                    <td>{money(l.materialCost, p.currency)}</td>
                    <td>{money(l.labourCost, p.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            <strong>Conditional selected direct costs: {money(p.costs.direct, p.currency)}</strong>
          </p>
          <details>
            <summary>
              Unpriced / unresolved requirements ({p.unresolved.length}) and evidence
            </summary>
            {p.unresolved.map((r) => (
              <p key={r.id}>
                {r.label}: {r.applicability} · {r.reason}
              </p>
            ))}
            <p>
              {p.sourceLocator} · {p.sourceHash}
            </p>
            {p.lines.map((l) => (
              <p key={l.componentId}>
                {l.name} · {l.componentRevision} · {l.physical.features.join(', ')} · scope:{' '}
                {l.scopeDecision?.reason}
              </p>
            ))}
          </details>
          <label className="qc-owner-check">
            <input
              type="checkbox"
              disabled={busy}
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />{' '}
            I reviewed the selected methods, scope, native rates, zero costs and candidate
            quantities. Save this exact conditional review, not a quote.
          </label>
          <QcButton
            variant="primary"
            disabled={busy || !confirmed}
            onClick={() =>
              run('Recording and verifying candidate review…', async () => {
                await command('roof-cost-confirm', {
                  input,
                  fingerprint: p.fingerprint,
                  approved: true,
                });
                setOptions(null);
                setSelected({});
                setPreview(null);
                setConfirmed(false);
                resetMethod();
                setRevokeId('');
              })
            }
          >
            Record reviewed candidate
          </QcButton>
          {current?.methods !== undefined && (
            <section className="qc-owner-card" aria-label="Approve reusable company method">
              <h4>Separately approve a reusable company method</h4>
              <p>
                Choose one directly selected component from this cost preview. Explicitly state when
                the mapping applies. This is company-visible knowledge, including source job ID,
                revision, hashes and approval actor, not a quote or historical rate. Existing active
                method must be revoked first.
              </p>
              <label>
                Requirement
                <select
                  className="qc-owner-input"
                  disabled={busy}
                  value={methodRequirement}
                  onChange={(e) => {
                    setMethodRequirement(e.target.value);
                    resetMethod();
                  }}
                >
                  <option value="">Choose requirement</option>
                  {p.selections
                    .filter(
                      (s) =>
                        !s.method &&
                        !current.methods?.some((m) => m.settings.requirement === s.requirement),
                    )
                    .map((s) => (
                      <option key={s.requirement} value={s.requirement}>
                        {s.requirement}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Company applicability and evidence
                <textarea
                  className="qc-owner-input"
                  rows={3}
                  maxLength={500}
                  disabled={busy}
                  value={applicability}
                  onChange={(e) => {
                    setApplicability(e.target.value);
                    resetMethod();
                  }}
                />
              </label>
              <QcButton
                disabled={
                  busy ||
                  !p.selections.some((s) => s.requirement === methodRequirement && !s.method) ||
                  !applicability.trim()
                }
                onClick={() =>
                  run('Preparing exact company method…', async () => {
                    resetMethod();
                    const x = await command('roof-cost-method-preview', {
                      input,
                      requirement: methodRequirement,
                      applicability,
                    });
                    if (!x.methodProposal) throw Error('Method preview unavailable');
                    setMethodProposal(x.methodProposal);
                  })
                }
              >
                Preview company method
              </QcButton>
              {methodProposal && (
                <>
                  <p>
                    Mapping: {methodProposal.settings.requirement} →{' '}
                    {
                      p.lines.find((l) => l.requirement === methodProposal.settings.requirement)
                        ?.name
                    }{' '}
                    · {methodProposal.settings.libraryRevision}
                  </p>
                  <p>
                    {methodProposal.settings.applicability} · source revision{' '}
                    {methodProposal.settings.source.jobRevision} ·{' '}
                    {methodProposal.settings.source.costFingerprint}
                  </p>
                  <label className="qc-owner-check">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={methodApproved}
                      onChange={(e) => setMethodApproved(e.target.checked)}
                    />{' '}
                    I explicitly approve this company-visible reusable mapping and its source
                    provenance, not automatic pricing, scope or quantities.
                  </label>
                  <QcButton
                    variant="primary"
                    disabled={busy || !methodApproved}
                    onClick={() =>
                      run('Approving and verifying company method…', async () => {
                        const x = await command('roof-cost-method-approve', {
                          input,
                          requirement: methodRequirement,
                          applicability,
                          fingerprint: methodProposal.fingerprint,
                          approved: true,
                        });
                        if (!x.methodStatus) throw Error('Method activation not verified');
                        setOptions(null);
                        setSelected({});
                        setPreview(null);
                        setConfirmed(false);
                        resetMethod();
                        setMethodRequirement('');
                        setApplicability('');
                      })
                    }
                  >
                    Approve company method
                  </QcButton>
                </>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}
