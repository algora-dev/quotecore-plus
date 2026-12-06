/** Persist this small checkpoint in the EXISTING Phase 1 task transaction.
 * It is a policy helper, not another queue, worker or model runtime. A trusted
 * adapter supplies a semantic fingerprint of source/result versions (not model
 * text, random IDs or timestamps). Persist admission before tool execution;
 * resolve uncertain effects before any retry. Existing lease/fence still owns
 * concurrency and access. */
import { digest } from '../../intelligence/policy/approval';
import { ensure, hash, integer, id } from '../../intelligence/contracts/validation';
export type ProgressState = {
  goalHash: string;
  deadlineMs: number;
  maxCalls: number;
  maxIdentical: number;
  maxNoProgress: number;
  attempts: {
    key: string;
    fingerprint: string;
    state: 'pending' | 'progress' | 'no_progress' | 'retryable' | 'uncertain' | 'blocked';
  }[];
  lastProgressHash: string;
  seenProgressHashes: string[];
  noProgress: number;
  stopped: boolean;
};
export function startProgress(
  goalHash: string,
  initialProgressHash: string,
  deadlineMs: number,
  limits: { maxCalls: number; maxIdentical: number; maxNoProgress: number },
): ProgressState {
  hash(goalHash, 'goal');
  hash(initialProgressHash, 'progress');
  integer(deadlineMs, 'deadline', 1);
  integer(limits.maxCalls, 'calls', 1, 100);
  integer(limits.maxIdentical, 'identical', 1, 5);
  integer(limits.maxNoProgress, 'no progress', 1, 20);
  return {
    goalHash,
    deadlineMs,
    ...limits,
    attempts: [],
    lastProgressHash: initialProgressHash,
    seenProgressHashes: [initialProgressHash],
    noProgress: 0,
    stopped: false,
  };
}
export function admitProgress(
  s: ProgressState,
  tool: string,
  version: string,
  args: unknown,
  inputHash: string,
  nowMs: number,
) {
  id(tool, 'tool');
  id(version, 'tool version');
  hash(inputHash, 'input');
  integer(nowMs, 'time', 1);
  const fingerprint = digest({ tool, version, args, inputHash });
  const key = digest({ goal: s.goalHash, sequence: s.attempts.length + 1, fingerprint });
  const reason = s.stopped
    ? 'stopped'
    : nowMs >= s.deadlineMs
      ? 'deadline'
      : s.attempts.some((a) => a.state === 'pending' || a.state === 'uncertain')
        ? 'reconcile_pending'
        : s.attempts.length >= s.maxCalls
          ? 'budget'
          : s.noProgress >= s.maxNoProgress
            ? 'no_progress'
            : s.attempts.filter((a) => a.fingerprint === fingerprint).length >= s.maxIdentical
              ? 'duplicate_limit'
              : null;
  if (reason) return { allowed: false as const, reason, state: s };
  return {
    allowed: true as const,
    key,
    state: { ...s, attempts: [...s.attempts, { key, fingerprint, state: 'pending' as const }] },
  };
}
export function settleProgress(
  s: ProgressState,
  key: string,
  outcome: 'success' | 'retryable' | 'uncertain' | 'blocked',
  verifiedProgressHash: string,
) {
  hash(key, 'attempt');
  hash(verifiedProgressHash, 'progress');
  ensure(['success', 'retryable', 'uncertain', 'blocked'].includes(outcome), 'outcome');
  const last = s.attempts.at(-1);
  ensure(
    last?.key === key && (last.state === 'pending' || last.state === 'uncertain'),
    'attempt must be pending or uncertain',
  );
  ensure(last.state !== 'uncertain' || outcome !== 'uncertain', 'already uncertain');
  const progressed = outcome === 'success' && !s.seenProgressHashes.includes(verifiedProgressHash);
  // Repeating previously seen progress in a cycle is not new progress; track
  // canonical results via the caller's monotonic objective/evidence frontier.
  const state = outcome === 'success' ? (progressed ? 'progress' : 'no_progress') : outcome;
  return {
    ...s,
    attempts: [...s.attempts.slice(0, -1), { ...last, state }],
    lastProgressHash: progressed ? verifiedProgressHash : s.lastProgressHash,
    seenProgressHashes: progressed
      ? [...s.seenProgressHashes, verifiedProgressHash]
      : s.seenProgressHashes,
    noProgress: progressed ? 0 : s.noProgress + 1,
    stopped: s.stopped || outcome === 'blocked',
  } satisfies ProgressState;
}

/** Caller verifies the goal against canonical evidence; no outstanding effects may remain. */
export function completeProgress(s: ProgressState, verifiedGoalHash: string): ProgressState {
  ensure(
    hash(verifiedGoalHash, 'goal') === s.goalHash &&
      !s.attempts.some((a) => a.state === 'pending' || a.state === 'uncertain'),
    'goal not reconciled',
  );
  return { ...s, stopped: true };
}
