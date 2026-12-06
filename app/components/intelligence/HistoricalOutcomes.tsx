'use client';
import { useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import type { BipJob } from '@/app/lib/intelligence/owner-pilot/bip';
import type { outcomeFindings } from '@/app/lib/intelligence/owner-pilot/bip-outcomes';
const input = 'qc-owner-input';
const fields = [
  ['hours', 'Labour hours'],
  ['materials', 'Material cost'],
  ['labour', 'Labour cost'],
  ['otherDirect', 'Other direct cost'],
  ['revenue', 'Revenue'],
] as const;
const active = (d: BipJob['documents'][number]) =>
  d.status === 'registered' && !d.withdrawnAt && !d.deletion;
export function OutcomeEntry({
  job,
  busy,
  save,
}: {
  job: BipJob;
  busy: boolean;
  save: (doc: string, operation: string, observation: unknown) => void;
}) {
  const [estimateId, setEstimateId] = useState(''),
    [actualId, setActualId] = useState(''),
    [estimateLocation, setEstimateLocation] = useState(''),
    [actualLocation, setActualLocation] = useState(''),
    [cohort, setCohort] = useState(''),
    [currency, setCurrency] = useState(''),
    [area, setArea] = useState(''),
    [values, setValues] = useState<Record<string, string>>({}),
    [confirmed, setConfirmed] = useState(false);
  const estimates = job.documents.filter((d) => active(d) && d.kind === 'estimate'),
    actuals = job.documents.filter((d) => active(d) && d.kind === 'actual-cost');
  if (job.heldOut || job.purpose) return null;
  const current = (job.outcomes ?? []).filter(
    (o) =>
      !o.withdrawnAt &&
      [o.estimateSource, o.actualSource].every((src) =>
        job.documents.some((d) => d.id === src.id && d.hash === src.hash && active(d)),
      ),
  );
  const numbers = (side: string) =>
    Object.fromEntries(fields.map(([key]) => [key, Number(values[`${side}.${key}`])]));
  const ready =
    estimates.some((d) => d.id === estimateId) &&
    actuals.some((d) => d.id === actualId) &&
    !!estimateLocation.trim() &&
    !!actualLocation.trim() &&
    !!cohort.trim() &&
    /^[A-Z]{3}$/.test(currency) &&
    Number(area) > 0 &&
    ['estimate', 'actual'].every((s) =>
      fields.every(
        ([key]) =>
          !!values[`${s}.${key}`]?.trim() &&
          Number.isFinite(Number(values[`${s}.${key}`])) &&
          Number(values[`${s}.${key}`]) >= (key === 'hours' ? 0.01 : 0),
      ),
    ) &&
    confirmed;
  return (
    <details open={current.length > 0 || undefined}>
      <summary>Compare estimated and actual results</summary>
      <p>
        Use an internal estimate and completed actual-cost record for the same roof scope. Enter
        documented amounts excluding tax. Zero is allowed only when documented; do not guess missing
        costs or hours.
      </p>
      {current.map((o) => (
        <div key={o.id}>
          <p>
            Recorded: {o.cohort} · {o.areaM2} m² · {o.currency} · estimate{' '}
            {o.estimateSource.location}, actual {o.actualSource.location}
          </p>
          <QcButton
            disabled={busy}
            onClick={() => save(o.actualSource.id, 'withdraw-outcome', o.id)}
          >
            Withdraw comparison before correcting
          </QcButton>
        </div>
      ))}
      {!current.length &&
        (estimates.length && actuals.length ? (
          <>
            <div className="qc-owner-grid">
              <label>
                Internal estimate
                <select
                  className={input}
                  value={estimateId}
                  onChange={(e) => {
                    setEstimateId(e.target.value);
                    setConfirmed(false);
                  }}
                >
                  <option value="">Choose original</option>
                  {estimates.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Actual cost record
                <select
                  className={input}
                  value={actualId}
                  onChange={(e) => {
                    setActualId(e.target.value);
                    setConfirmed(false);
                  }}
                >
                  <option value="">Choose original</option>
                  {actuals.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              {(
                [
                  ['Estimate page / cells', estimateLocation, setEstimateLocation],
                  ['Actual page / cells', actualLocation, setActualLocation],
                  ['Comparable roof type / scope', cohort, setCohort],
                  ['Currency (e.g. NZD)', currency, setCurrency],
                  ['Same-scope physical roof area (m²)', area, setArea],
                ] as const
              ).map(([label, value, set]) => (
                <label key={label}>
                  {label}
                  <input
                    className={input}
                    value={value}
                    maxLength={200}
                    onChange={(e) => {
                      set(
                        label.startsWith('Currency')
                          ? e.target.value.toUpperCase()
                          : e.target.value,
                      );
                      setConfirmed(false);
                    }}
                  />
                </label>
              ))}
            </div>
            <div className="qc-owner-grid">
              {['estimate', 'actual'].map((side) => (
                <div key={side}>
                  <h4>{side === 'estimate' ? 'Estimated' : 'Actual'}</h4>
                  {fields.map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className={input}
                        value={values[`${side}.${key}`] ?? ''}
                        onChange={(e) => {
                          setValues((v) => ({ ...v, [`${side}.${key}`]: e.target.value }));
                          setConfirmed(false);
                        }}
                      />
                    </label>
                  ))}
                </div>
              ))}
            </div>
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />{' '}
              I checked both originals, matching physical scope, completed job, currency, all direct
              costs and revenue excluding tax.
            </label>
            <QcButton
              disabled={busy || !ready}
              onClick={() => {
                save(actualId, 'add-outcome', {
                  id: crypto.randomUUID(),
                  estimateId,
                  estimateLocation,
                  actualLocation,
                  cohort,
                  currency,
                  taxBasis: 'exclusive',
                  areaM2: Number(area),
                  estimate: numbers('estimate'),
                  actual: numbers('actual'),
                  confirmed: true,
                });
                setConfirmed(false);
              }}
            >
              Save historical comparison
            </QcButton>
          </>
        ) : (
          <p>
            Upload an internal estimate and an actual cost / invoice document to this job first.
          </p>
        ))}
    </details>
  );
}
export function HistoricalOutcomes({ findings }: { findings: ReturnType<typeof outcomeFindings> }) {
  return (
    <section aria-label="Historical commercial learning">
      <h3>What can we improve?</h3>
      <p>
        Compare actual productivity and direct gross contribution with your original estimates.
        These are observations and review questions, not automatic rate changes or accounting
        profit.
      </p>
      {!findings.cohorts.length && (
        <p>
          No comparable completed jobs yet. Add a previous job with both originals and record the
          comparison below.
        </p>
      )}
      {findings.conflicts.length > 0 && (
        <p>Conflicting observations excluded: {findings.conflicts.length} jobs.</p>
      )}
      {findings.cohorts.map((c) => (
        <article key={c.sourceDigest} className="qc-owner-card">
          <h4>
            {c.cohort} · {c.currency}
          </h4>
          <p>
            {c.sampleJobs} completed jobs · {c.areaM2} m²
            {c.smallSample ? ' · small sample; interpret cautiously' : ''}
          </p>
          <p>
            Productivity: {c.estimatedM2PerHour} estimated → {c.actualM2PerHour} actual m²/hour
          </p>
          <p>
            Direct cost: {c.estimateCost} → {c.actualCost}; material difference {c.materialVariance}
            ; labour difference {c.labourVariance}
          </p>
          <p>
            Revenue less direct costs: {c.estimatedGross} estimated → {c.actualGross} actual
          </p>
          {c.questions.map((q) => (
            <p key={q}>{q}</p>
          ))}
        </article>
      ))}
      <details>
        <summary>Original evidence behind findings</summary>
        {findings.jobs.map((j) => (
          <div key={j.jobId}>
            <strong>{j.label}</strong>
            {j.observations.map((o) => (
              <p key={o.id}>
                Estimate {o.estimateSource.id} · {o.estimateSource.location}; actual{' '}
                {o.actualSource.id} · {o.actualSource.location}
              </p>
            ))}
          </div>
        ))}
      </details>
    </section>
  );
}
