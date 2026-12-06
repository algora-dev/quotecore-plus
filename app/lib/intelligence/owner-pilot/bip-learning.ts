/** Historical comparisons only; never a native setting or commercial authorization. */
import { ensure, finite, record, text } from '../contracts/validation';
import type { BipState, BipJob, BipDocument } from './bip';
export type AllowanceObservation = {
  id: string;
  documentId: string;
  sourceHash: string;
  location: string;
  physicalM2: number;
  materialM2: number;
  actor: string;
  at: string;
  withdrawnAt?: string;
};
export function parseAllowance(
  raw: unknown,
  j: BipJob,
  d: BipDocument,
  id: string,
  actor: string,
  at: string,
): AllowanceObservation {
  const r = record(raw, 'historical allowance', [
    'location',
    'physicalM2',
    'materialM2',
    'confirmed',
  ]);
  ensure(
    !j.purpose &&
      !j.heldOut &&
      d.status === 'registered' &&
      !d.withdrawnAt &&
      ['estimate', 'material-schedule', 'takeoff'].includes(d.kind),
    'eligible historical source',
  );
  ensure(r.confirmed === true, 'confirm matching scope and square metre units');
  const physicalM2 = finite(r.physicalM2, 'physical roof m2', 0.01, 1e7),
    materialM2 = finite(r.materialM2, 'material allowance m2', physicalM2, physicalM2 * 2);
  return {
    id,
    documentId: d.id,
    sourceHash: d.hash,
    location: text(r.location, 'source page or table reference', 200).trim(),
    physicalM2,
    materialM2,
    actor,
    at,
  };
}
export function historicalAllowances(s: BipState) {
  const jobs = s.jobs
    .filter((j) => !j.purpose && !j.heldOut)
    .map((j) => {
      const observations = (j.allowances ?? [])
        .filter(
          (o) =>
            !o.withdrawnAt &&
            j.documents.some(
              (d) =>
                d.id === o.documentId &&
                d.hash === o.sourceHash &&
                d.status === 'registered' &&
                !d.withdrawnAt,
            ),
        )
        .map((o) => ({
          ...o,
          percent: Math.round((o.materialM2 / o.physicalM2 - 1) * 10000) / 100,
        }));
      return { jobId: j.id, label: j.label, observations };
    })
    .filter((j) => j.observations.length);
  // Multiple records for one job require reconciliation, never average revisions or count them as independent jobs.
  const comparable = jobs.filter((j) => j.observations.length === 1),
    values = comparable.map((j) => j.observations[0].percent).sort((a, b) => a - b);
  const conflicts = jobs.filter((j) => j.observations.length > 1).map((j) => j.jobId);
  const median = values.length
    ? Math.round(
        ((values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) /
          2) *
          100,
      ) / 100
    : null;
  return {
    jobs,
    comparableJobs: values.length,
    conflicts,
    min: values[0] ?? null,
    max: values.at(-1) ?? null,
    median,
    candidatePercent:
      values.length >= 3 && !conflicts.length && values[values.length - 1] - values[0] <= 2
        ? median
        : null,
    commercialAuthorized: false as const,
  };
}
