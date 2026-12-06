/** Confirmed transcriptions of original historical records, not a financial
 * close or accounting ledger. Never activate pricing or train a model. */
import { ensure, finite, record, text } from '../contracts/validation';
import { digest } from '../policy/approval';
import type { BipDocument, BipJob, BipState } from './bip';
export type OutcomeAmounts = {
  hours: number;
  materials: number;
  labour: number;
  otherDirect: number;
  revenue: number;
};
export type OutcomeObservation = {
  id: string;
  cohort: string;
  currency: string;
  taxBasis: 'exclusive';
  areaM2: number;
  estimate: OutcomeAmounts;
  actual: OutcomeAmounts;
  estimateSource: { id: string; hash: string; location: string };
  actualSource: { id: string; hash: string; location: string };
  actor: string;
  at: string;
  withdrawnAt?: string;
};
const active = (d: BipDocument | undefined) =>
  !!d &&
  d.status === 'registered' &&
  !d.withdrawnAt &&
  !d.deletion &&
  d.processing?.status !== 'running';
const clean = (v: unknown, f: string, n: number) => {
  const s = text(v, f, n).trim();
  ensure(s, f);
  return s;
};
const amounts = (v: unknown): OutcomeAmounts => {
  const x = record(v, 'cost and hours', ['hours', 'materials', 'labour', 'otherDirect', 'revenue']);
  return {
    hours: finite(x.hours, 'hours', 0, 1e6),
    materials: finite(x.materials, 'material cost', 0, 1e9),
    labour: finite(x.labour, 'labour cost', 0, 1e9),
    otherDirect: finite(x.otherDirect, 'other direct cost', 0, 1e9),
    revenue: finite(x.revenue, 'revenue excluding tax', 0, 1e9),
  };
};
export function parseOutcome(
  raw: unknown,
  j: BipJob,
  d: BipDocument,
  id: string,
  actor: string,
  at: string,
): OutcomeObservation {
  const r = record(raw, 'historical outcome', [
    'estimateId',
    'estimateLocation',
    'actualLocation',
    'cohort',
    'currency',
    'taxBasis',
    'areaM2',
    'estimate',
    'actual',
    'confirmed',
  ]);
  ensure(
    !j.purpose &&
      !j.heldOut &&
      active(d) &&
      d.kind === 'actual-cost' &&
      r.confirmed === true &&
      r.taxBasis === 'exclusive',
    'confirm comparable completed historical evidence excluding tax',
  );
  const e = j.documents.find((x) => x.id === r.estimateId);
  ensure(
    e && e.kind === 'estimate' && active(e) && e.id !== d.id,
    'current same-job estimate required',
  );
  ensure(typeof r.currency === 'string' && /^[A-Z]{3}$/.test(r.currency), 'explicit currency');
  const estimate = amounts(r.estimate),
    actual = amounts(r.actual);
  ensure(estimate.hours > 0 && actual.hours > 0, 'documented labour hours required');
  return {
    id,
    cohort: clean(r.cohort, 'comparable scope / cohort', 120),
    currency: r.currency,
    taxBasis: 'exclusive',
    areaM2: finite(r.areaM2, 'same-scope physical area', 0.01, 1e7),
    estimate,
    actual,
    estimateSource: {
      id: e.id,
      hash: e.hash,
      location: clean(r.estimateLocation, 'estimate page or cell', 200),
    },
    actualSource: {
      id: d.id,
      hash: d.hash,
      location: clean(r.actualLocation, 'actual page or cell', 200),
    },
    actor,
    at,
  };
}
const cost = (a: OutcomeAmounts) => a.materials + a.labour + a.otherDirect;
const round = (n: number) => Math.round(n * 100) / 100;
export function outcomeFindings(s: BipState) {
  const jobs = s.jobs
    .filter((j) => !j.purpose && !j.heldOut)
    .map((j) => ({
      jobId: j.id,
      label: j.label,
      observations: (j.outcomes ?? []).filter(
        (o) =>
          !o.withdrawnAt &&
          [o.estimateSource, o.actualSource].every((src) =>
            j.documents.some((d) => d.id === src.id && d.hash === src.hash && active(d)),
          ),
      ),
    }))
    .filter((j) => j.observations.length);
  const conflicts = jobs.filter((j) => j.observations.length !== 1).map((j) => j.jobId);
  const groups = new Map<string, typeof jobs>();
  for (const j of jobs.filter((j) => j.observations.length === 1)) {
    const o = j.observations[0],
      key = JSON.stringify([o.currency, o.cohort.toLowerCase()]);
    groups.set(key, [...(groups.get(key) ?? []), j]);
  }
  const cohorts = [...groups.values()].map((rows) => {
    const observations = rows.map((j) => j.observations[0]),
      first = observations[0],
      sum = (f: (o: OutcomeObservation) => number) => observations.reduce((n, o) => n + f(o), 0),
      area = sum((o) => o.areaM2),
      estimateHours = sum((o) => o.estimate.hours),
      actualHours = sum((o) => o.actual.hours),
      estimateCost = sum((o) => cost(o.estimate)),
      actualCost = sum((o) => cost(o.actual)),
      estimatedRevenue = sum((o) => o.estimate.revenue),
      actualRevenue = sum((o) => o.actual.revenue),
      materialVariance = sum((o) => o.actual.materials - o.estimate.materials),
      labourVariance = sum((o) => o.actual.labour - o.estimate.labour);
    return {
      cohort: first.cohort,
      currency: first.currency,
      sampleJobs: rows.length,
      smallSample: rows.length < 5,
      sourceDigest: digest(rows.map((j) => ({ id: j.jobId, o: j.observations[0] }))),
      areaM2: round(area),
      estimateHours: round(estimateHours),
      actualHours: round(actualHours),
      estimatedM2PerHour: round(area / estimateHours),
      actualM2PerHour: round(area / actualHours),
      estimateCost: round(estimateCost),
      actualCost: round(actualCost),
      materialVariance: round(materialVariance),
      labourVariance: round(labourVariance),
      estimatedRevenue: round(estimatedRevenue),
      actualRevenue: round(actualRevenue),
      estimatedGross: round(estimatedRevenue - estimateCost),
      actualGross: round(actualRevenue - actualCost),
      questions: [
        ...(actualHours > estimateHours
          ? ['Review the documented labour productivity and comparable job complexity.']
          : []),
        ...(materialVariance > 0
          ? ['Review material purchase, return and waste evidence before changing allowances.']
          : []),
        ...(labourVariance > 0
          ? ['Review labour cost and time records before changing a rate.']
          : []),
        ...(actualRevenue - actualCost < estimatedRevenue - estimateCost
          ? [
              'Review scope variations and the difference between estimated and actual direct costs.',
            ]
          : []),
      ],
      advisoryOnly: true as const,
    };
  });
  return { jobs, conflicts, cohorts, commercialAuthorized: false as const };
}
