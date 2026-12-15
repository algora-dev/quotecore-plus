/** B395a: bounded direct-confirmation interview, persisted in the existing private BIP.
 * Answers are profile observations, not prompts, active company rules or rates. */
import { choice, ensure, record, integer, hash } from '../contracts/validation';
import { digest } from '../policy/approval';
import { bipId, type BipRow, type BipState } from './bip';
import { historicalAllowances } from './bip-learning';
import type { defaultsStatus } from './company-defaults';
export const INTERVIEW_QUESTIONS = [
  {
    key: 'project-type',
    label: 'What kind of roofing work do you mainly estimate?',
    options: ['New-build residential', 'Existing roof replacement', 'Commercial', 'Mixed work'],
  },
  {
    key: 'roof-system',
    label: 'Which roof covering do you most commonly estimate?',
    options: ['Long-run metal', 'Metal tiles', 'Other covering', 'Several systems'],
  },
  {
    key: 'material-method',
    label: 'How do you normally determine metal sheet purchases?',
    options: [
      'Measured sheet layout',
      'Area allowance',
      'Supplier schedule',
      'Job-specific review',
    ],
  },
  {
    key: 'labour-method',
    label: 'How do you normally estimate installation labour?',
    options: [
      'Measured quantity rate',
      'Hours and productivity',
      'Fixed job amount',
      'Job-specific review',
    ],
  },
  {
    key: 'scope-review',
    label: 'How is quote scope normally checked?',
    options: [
      'Owner checks each job',
      'Estimator checks each job',
      'Customer scope review',
      'Job-specific review',
    ],
  },
  {
    key: 'quantity-column',
    label: 'Should customers see the quantity column on your new Intelligence quotes?',
    options: ['Show quantities', 'Hide quantities'],
  },
] as const;
export type InterviewKey = (typeof INTERVIEW_QUESTIONS)[number]['key'];
export type InterviewEntry = {
  key: InterviewKey;
  state: 'confirmed' | 'deferred' | 'revoked';
  value?: string;
  actor: string;
  at: string;
  profileRevision: number;
  source: 'direct-interview-v1';
};
export type InterviewDefaultsAttempt = {
  ruleId: string;
  fingerprint: string;
  actor: string;
  at: string;
  profileRevision: number;
  source: 'direct-interview-v1';
};
export type InterviewState = {
  version: 1;
  entries: InterviewEntry[];
  defaultsDeferred?: boolean;
  defaultsApprovalAttempts?: InterviewDefaultsAttempt[];
};
type Defaults = ReturnType<typeof defaultsStatus>;
export function interviewState(row: BipRow, company: string, user: string): InterviewState {
  ensure(
    row.id === bipId(company, user) && row.state.kind === 'bip-v1',
    'private interview identity',
  );
  integer(row.revision, 'profile revision', 1);
  const s: InterviewState = row.state.interview ?? { version: 1, entries: [] };
  record(s, 'interview state', [
    'version',
    'entries',
    'defaultsDeferred',
    'defaultsApprovalAttempts',
  ]);
  ensure(
    s.version === 1 &&
      Array.isArray(s.entries) &&
      s.entries.length <= INTERVIEW_QUESTIONS.length &&
      (s.defaultsDeferred === undefined || typeof s.defaultsDeferred === 'boolean'),
    'interview version',
  );
  const seen = new Set<string>();
  for (const e of s.entries) {
    record(e, 'interview entry', [
      'key',
      'state',
      'value',
      'actor',
      'at',
      'profileRevision',
      'source',
    ]);
    const q = INTERVIEW_QUESTIONS.find((q) => q.key === e.key);
    ensure(
      q &&
        !seen.has(e.key) &&
        e.actor === user &&
        e.source === 'direct-interview-v1' &&
        ['confirmed', 'deferred', 'revoked'].includes(e.state) &&
        Number.isSafeInteger(e.profileRevision) &&
        e.profileRevision >= 1 &&
        e.profileRevision <= row.revision &&
        typeof e.at === 'string' &&
        Number.isFinite(Date.parse(e.at)),
      'interview provenance',
    );
    ensure(
      e.state === 'confirmed'
        ? (q.options as readonly string[]).includes(e.value ?? '')
        : e.value === undefined,
      'interview answer',
    );
    seen.add(e.key);
  }
  const attempts = s.defaultsApprovalAttempts ?? [];
  ensure(Array.isArray(attempts) && attempts.length <= 30, 'interview approval attempts');
  for (const a of attempts) {
    record(a, 'interview approval attempt', [
      'ruleId',
      'fingerprint',
      'actor',
      'at',
      'profileRevision',
      'source',
    ]);
    ensure(
      a.actor === user &&
        a.source === 'direct-interview-v1' &&
        typeof a.ruleId === 'string' &&
        /^[0-9a-f-]{36}$/.test(a.ruleId) &&
        Number.isSafeInteger(a.profileRevision) &&
        a.profileRevision >= 1 &&
        a.profileRevision < row.revision &&
        typeof a.at === 'string' &&
        Number.isFinite(Date.parse(a.at)),
      'interview approval attempt provenance',
    );
    hash(a.fingerprint, 'interview approval fingerprint');
  }
  return s;
}
export function interviewView(row: BipRow, company: string, user: string, defaults: Defaults) {
  const s = interviewState(row, company, user);
  ensure(row.state.stage === 'interview', 'open BIP interview stage first');
  const historical = historicalAllowances(row.state);
  const answered = (key: InterviewKey) =>
    s.entries.some((e) => e.key === key && e.state !== 'revoked');
  const roof = s.entries.find((e) => e.key === 'roof-system' && e.state === 'confirmed')?.value;
  const questions = INTERVIEW_QUESTIONS.filter(
    (q) => q.key !== 'material-method' || roof === 'Long-run metal' || roof === 'Several systems',
  );
  const next = questions.find((q) => !answered(q.key)) ?? null;
  // A consistent historical observation raises the defaults review; it is never a rate or an active setting.
  const reviewDefaults = defaults.conflict || (!defaults.active.length && !s.defaultsDeferred);
  return {
    profileId: row.id,
    revision: row.revision,
    entries: s.entries,
    defaultsApprovalAttempts: s.defaultsApprovalAttempts ?? [],
    questions: INTERVIEW_QUESTIONS,
    next:
      reviewDefaults &&
      (historical.candidatePercent !== null || historical.conflicts.length > 0 || !next)
        ? null
        : next,
    reviewDefaults,
    defaultsDeferred: !!s.defaultsDeferred,
    defaults,
    historical: {
      comparableJobs: historical.comparableJobs,
      candidatePercent: historical.candidatePercent,
      conflicts: historical.conflicts.length,
      sources: historical.jobs
        .flatMap((j) =>
          j.observations.map((o) => ({
            jobId: j.jobId,
            observationId: o.id,
            documentId: o.documentId,
            sourceHash: o.sourceHash,
            location: o.location,
            percent: o.percent,
          })),
        )
        .slice(0, 100),
      sourcesTruncated: historical.jobs.reduce((n, j) => n + j.observations.length, 0) > 100,
    },
    commercialWriteAuthorized: false as const,
  };
}
export type InterviewView = ReturnType<typeof interviewView> & {
  quantity?: import('./bip-quantity-column').QuantityReview;
};
export function changeInterview(
  row: BipRow,
  company: string,
  user: string,
  raw: unknown,
  at: string,
): BipState {
  const s = interviewState(row, company, user);
  ensure(row.state.stage === 'interview', 'open BIP interview stage first');
  const r = record(raw, 'interview change', ['operation', 'key', 'value', 'confirmed']);
  ensure(r.confirmed === true, 'explicit interview confirmation');
  const operation = choice(r.operation, 'interview operation', [
    'answer',
    'defer',
    'revoke',
    'delete',
    'resume',
    'defer-defaults',
    'resume-defaults',
  ] as const);
  let next: InterviewState;
  if (operation === 'defer-defaults' || operation === 'resume-defaults') {
    ensure(r.key === undefined && r.value === undefined, 'defaults disposition');
    next = { ...s, defaultsDeferred: operation === 'defer-defaults' };
  } else {
    const q = INTERVIEW_QUESTIONS.find((q) => q.key === r.key);
    ensure(q, 'interview question');
    const previous = s.entries.find((e) => e.key === q.key);
    const entries = s.entries.filter((e) => e.key !== q.key);
    if (operation === 'answer') {
      const value = choice(r.value, 'interview answer', q.options as readonly string[]);
      entries.push({
        key: q.key,
        state: 'confirmed',
        value,
        actor: user,
        at,
        profileRevision: row.revision + 1,
        source: 'direct-interview-v1',
      });
    } else {
      ensure(r.value === undefined, 'unexpected interview value');
      if (operation === 'revoke' || operation === 'delete' || operation === 'resume')
        ensure(previous, 'answer unavailable');
      if (operation === 'revoke' || operation === 'defer')
        entries.push({
          key: q.key,
          state: operation === 'revoke' ? 'revoked' : 'deferred',
          actor: user,
          at,
          profileRevision: row.revision + 1,
          source: 'direct-interview-v1',
        });
    }
    // No answer text/value is retained in the audit journal. Delete removes the current record; DB backups follow deployment retention.
    next = { ...s, entries };
  }
  ensure(row.state.events.length < 1000, 'BIP event limit; contact installer');
  return {
    ...row.state,
    interview: next,
    events: [
      ...row.state.events,
      {
        actor: user,
        at,
        action: `interview-${operation}`,
        target: typeof r.key === 'string' ? r.key : 'defaults',
        revision: row.revision + 1,
      },
    ],
  };
}
export function interviewDefaultFingerprint(
  row: BipRow,
  company: string,
  user: string,
  nativeFingerprint: string,
) {
  return digest({
    namespace: 'qc.bip.interview.defaults.v1',
    company,
    user,
    profileId: row.id,
    profileRevision: row.revision,
    nativeFingerprint,
  });
}

/** Capture exact approval before the independently entered native setting is committed.
 * A private attempt never proves native activation. No raw settings in the audit trail. */
export function captureInterviewDefaults(
  row: BipRow,
  company: string,
  user: string,
  ruleId: string,
  fingerprint: string,
  at: string,
): BipState {
  const s = interviewState(row, company, user),
    attempts = s.defaultsApprovalAttempts ?? [];
  ensure(
    row.state.stage === 'interview' && attempts.length < 30 && row.state.events.length < 1000,
    'interview approval audit capacity',
  );
  hash(fingerprint, 'interview approval fingerprint');
  ensure(/^[0-9a-f-]{36}$/.test(ruleId), 'native rule identity');
  return {
    ...row.state,
    interview: {
      ...s,
      defaultsApprovalAttempts: [
        ...attempts,
        {
          ruleId,
          fingerprint,
          actor: user,
          at,
          profileRevision: row.revision,
          source: 'direct-interview-v1',
        },
      ],
    },
    events: [
      ...row.state.events,
      {
        actor: user,
        at,
        action: 'interview-defaults-approval-attempt',
        target: ruleId,
        revision: row.revision + 1,
      },
    ],
  };
}
