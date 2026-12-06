'use client';
import { useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import type {
  defaultsStatus,
  previewDefaults,
} from '../../lib/intelligence/owner-pilot/company-defaults';
type Status = ReturnType<typeof defaultsStatus>;
type Proposal = ReturnType<typeof previewDefaults>;
type Result = { defaults?: Status; defaultsProposal?: Proposal };
export function CompanyRoofDefaults({
  busy,
  request,
  run,
}: {
  busy: boolean;
  request: (body: Record<string, unknown>) => Promise<Result>;
  run: (label: string, fn: () => Promise<void>) => void;
}) {
  const [status, setStatus] = useState<Status | null>(null),
    [proposal, setProposal] = useState<Proposal | null>(null),
    [limit, setLimit] = useState('1'),
    [waste, setWaste] = useState('0'),
    [reason, setReason] = useState(''),
    [revoke, setRevoke] = useState<string | null>(null);
  const valid =
    limit.trim() !== '' &&
    waste.trim() !== '' &&
    Number.isFinite(Number(limit)) &&
    Number(limit) >= 0 &&
    Number(limit) <= 100 &&
    Number.isFinite(Number(waste)) &&
    Number(waste) >= 0 &&
    Number(waste) <= 100 &&
    !!reason.trim();
  const refresh = async () => {
    const out = await request({ action: 'company-defaults' });
    if (!out.defaults) throw Error('Company defaults unavailable');
    setStatus(out.defaults);
    setProposal(null);
    setRevoke(null);
  };
  return (
    <section className="qc-owner-card" aria-label="Company roofing defaults">
      <h2>Company estimating defaults</h2>
      <p>
        Optional executable business knowledge. Approved defaults initialize new isolated roofing
        jobs only; existing jobs keep their settings and may be edited manually. This is not
        historical learning, pricing or approval of measurements.
      </p>
      <QcButton disabled={busy} onClick={() => run('Reading approved defaults…', refresh)}>
        {status ? 'Refresh company defaults' : 'Review company defaults'}
      </QcButton>
      {status && (
        <>
          {status.conflict && (
            <p role="alert" className="qc-owner-warning">
              Conflicting active records: new jobs are held until these are resolved. Revoke the
              unwanted records.
            </p>
          )}
          {status.active.map((a) => (
            <article key={a.ruleId} className="qc-owner-line">
              <div>
                <strong>Approved company default</strong>
                <p>
                  Repeatability {a.settings.policy.limitPercent}% · illustrative waste{' '}
                  {a.settings.illustrativeWastePercent}%
                </p>
                {a.settings.historicalEvidence && (
                  <p>
                    Historical evidence: {a.settings.historicalEvidence.sampleJobs} jobs · approved
                    snapshot revision {a.settings.historicalEvidence.profileRevision}. Withdrawal
                    does not automatically revoke this setting.
                  </p>
                )}
                <p>
                  {a.settings.reason} · approved {new Date(a.approvedAtMs).toLocaleString()}
                </p>
              </div>
              {revoke === a.ruleId ? (
                <>
                  <QcButton
                    disabled={busy}
                    onClick={() =>
                      run('Revoking and verifying defaults…', async () => {
                        await request({ action: 'revoke', ruleId: a.ruleId });
                        await refresh();
                      })
                    }
                  >
                    Confirm revoke
                  </QcButton>
                  <QcButton disabled={busy} onClick={() => setRevoke(null)}>
                    Cancel
                  </QcButton>
                </>
              ) : (
                <QcButton disabled={busy} onClick={() => setRevoke(a.ruleId)}>
                  Revoke
                </QcButton>
              )}
            </article>
          ))}
          {!status.active.length && (
            <>
              <p>
                No approved company default. New jobs use the recommended 1% tolerance and zero
                illustrative waste.
              </p>
              <div className="qc-owner-grid">
                <label>
                  Repeatability tolerance (%)
                  <input
                    className="qc-owner-input"
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={limit}
                    disabled={busy}
                    onChange={(e) => {
                      setLimit(e.target.value);
                      setProposal(null);
                    }}
                  />
                </label>
                <label>
                  Illustrative material waste (%)
                  <input
                    className="qc-owner-input"
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={waste}
                    disabled={busy}
                    onChange={(e) => {
                      setWaste(e.target.value);
                      setProposal(null);
                    }}
                  />
                </label>
              </div>
              <label>
                Reason for company setting
                <textarea
                  className="qc-owner-input"
                  maxLength={500}
                  rows={3}
                  value={reason}
                  disabled={busy}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setProposal(null);
                  }}
                />
              </label>
              <QcButton
                disabled={busy || !valid}
                onClick={() =>
                  run('Preparing exact company defaults proposal…', async () => {
                    const r = await request({
                      action: 'company-defaults-preview',
                      settings: {
                        schemaVersion: 1,
                        policy: {
                          limitPercent: Number(limit),
                          ...(Number(limit) > 1 ? { reason: reason.trim() } : {}),
                        },
                        illustrativeWastePercent: Number(waste),
                        reason: reason.trim(),
                      },
                    });
                    if (!r.defaultsProposal) throw Error('Proposal unavailable');
                    setProposal(r.defaultsProposal);
                  })
                }
              >
                Preview company defaults
              </QcButton>
              {proposal && (
                <section className="qc-owner-card">
                  <h3>Approve for future jobs</h3>
                  <p>
                    Repeatability: {proposal.settings.policy.limitPercent}% · illustrative waste:{' '}
                    {proposal.settings.illustrativeWastePercent}% · {proposal.settings.reason}
                  </p>
                  {proposal.settings.policy.limitPercent > 1 && (
                    <p className="qc-owner-warning">
                      Above recommended 1%. This cannot waive missing features, count differences or
                      independent accuracy checks.
                    </p>
                  )}
                  <p>
                    No changes to existing jobs, physical geometry, prices or quotations. Replace an
                    approved setting by revoking it first.
                  </p>
                  <QcButton
                    variant="primary"
                    disabled={busy}
                    onClick={() =>
                      run('Saving and verifying company defaults…', async () => {
                        const r = await request({
                          action: 'company-defaults-approve',
                          proposalId: proposal.id,
                          settings: proposal.settings,
                          fingerprint: proposal.fingerprint,
                          approved: true,
                        });
                        if (!r.defaults) throw Error('Save not confirmed');
                        setStatus(r.defaults);
                        setProposal(null);
                      })
                    }
                  >
                    Approve and save company defaults
                  </QcButton>
                  <QcButton disabled={busy} onClick={() => setProposal(null)}>
                    Cancel
                  </QcButton>
                </section>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
