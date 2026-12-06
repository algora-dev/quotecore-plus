/** R6.2 bridge: one existing Phase 1 task/lease, existing Smart Assistant handler,
 * and one atomic checkpoint. Server-only integration contract, not a scheduler.
 * Do not register in production. The store MUST persist assistantGoals alongside
 * task/reservations, authenticate actors, lock company/job, and roll back failures.
 */
import { type JobScope, parseScope, sameScope } from '../../intelligence/contracts/evidence';
import { type Action } from '../../intelligence/contracts/policy';
import { type Task, parseTask } from '../../intelligence/contracts/tasks';
import { ensure, hash, id, integer, text, choice } from '../../intelligence/contracts/validation';
import {
  type Actor,
  type IntelligenceStore,
  type JobState,
  type Transaction,
  type Reservation,
} from '../../intelligence/persistence/store';
import { admit, canReserve, settleReservation } from '../../intelligence/policy/admission';
import { canonicalJson, digest } from '../../intelligence/policy/approval';
import {
  claim,
  checkpoint,
  finish,
  recoverExpired,
  control,
  terminal,
  type WorkerToken,
} from '../../intelligence/orchestration/transitions';
import {
  startProgress,
  admitProgress,
  settleProgress,
  completeProgress,
  type ProgressState,
} from './progress';

export type GoalCheckpoint = {
  taskId: string;
  requesterId: string;
  objective: string;
  jobRevision: number;
  progress: ProgressState;
  pending: null | {
    key: string;
    operation: string;
    version: string;
    action: Action;
    kind: Operation['kind'];
    inputHash: string;
    fence: number;
    reservationId: string | null;
    reservedMicros: number;
  };
  evidenceRefs: string[];
  lastResultRef: string | null;
  lastReason: string | null;
  privateKnowledgeUserOnly?: true;
};
/** Extension of the EXISTING store payload, not an independent store. The real
 * database adapter needs reviewed schema/RPC support and a single transaction. */
export type GoalJobState = JobState;
export type Lease = Pick<WorkerToken, 'taskId' | 'ownerId' | 'fence'>;
export type ReadAction = Extract<
  Action,
  | 'analyze_documents'
  | 'prepare_measurements'
  | 'prepare_estimate'
  | 'prepare_quote'
  | 'propose_memory'
>;
export type Outcome = {
  state: 'success' | 'repairable' | 'needs_input' | 'retryable' | 'blocked' | 'uncertain';
  progressHash: string;
  actualMicros: number | null;
  reason: string;
  evidenceRef?: string;
  userPrivateEvidence?: true;
};
export type Operation = {
  name: string;
  version: string;
  action: ReadAction;
  kind: 'read_or_preview' | 'model' | 'reversible_draft' | 'reversible_private_work';
  reserveMicros: number;
  modelId?: string;
};
export type GoalPorts = {
  /** Trusted transaction-scoped snapshot, NOT the model's claims or worker self-assertion.
   * Check requester's current delegation, resource permissions and manual locks. */
  requesterAuthorized: (tx: Transaction, requesterId: string, action: ReadAction) => boolean;
  /** Separate grant gate for the only reviewed reversible mutation. Default deny. */
  draftWriteAuthorized?: (tx: Transaction, requesterId: string) => boolean;
  /** Separate default-deny private work grant; keep disabled until R6.3 closure. */
  privateWorkWriteAuthorized?: (tx: Transaction, requesterId: string) => boolean;
  /** Include all canonical dependencies: tool inputs, rule/library and resource revisions. */
  inputRevision: (tx: Transaction, goal: GoalCheckpoint, op: Operation) => string;
  /** Validate native output using fresh evidence. Model text cannot certify progress. */
  classify: (tx: Transaction, goal: GoalCheckpoint, op: Operation, result: unknown) => Outcome;
  /** Trusted reconciliation verifies provider usage and effect, never repeats the call. */
  reconcile: (tx: Transaction, goal: GoalCheckpoint, receiptRef: string) => Outcome;
  /** Verify objective achieved from current authoritative evidence, not model assertion. */
  goalAchieved: (tx: Transaction, goal: GoalCheckpoint) => boolean;
};
export type OperationResult<T> =
  | { state: 'returned'; result: T }
  | { state: 'held'; reason: string };
const actions: readonly ReadAction[] = [
  'analyze_documents',
  'prepare_measurements',
  'prepare_estimate',
  'prepare_quote',
  'propose_memory',
];
const spend = (rs: Reservation[]) => ({
  spentMicros: rs.reduce((n, r) => n + (r.actual ?? 0), 0),
  reservedMicros: rs.reduce((n, r) => n + (r.state === 'held' ? r.amount : 0), 0),
});
const pending = (g: GoalCheckpoint) => g.pending !== null;
function operation(raw: Operation): Operation {
  const op = {
    name: id(raw.name, 'operation'),
    version: id(raw.version, 'operation version'),
    action: choice(raw.action, 'read action', actions),
    kind: choice(raw.kind, 'kind', [
      'read_or_preview',
      'model',
      'reversible_draft',
      'reversible_private_work',
    ] as const),
    reserveMicros: integer(raw.reserveMicros, 'reservation'),
  };
  if (op.kind === 'model') {
    ensure(op.reserveMicros > 0, 'model reservation required');
    return { ...op, modelId: id(raw.modelId, 'model') };
  }
  ensure(raw.modelId === undefined, 'unexpected model');
  if (op.kind === 'reversible_draft')
    ensure(
      op.name === 'commit_canonical_estimate' &&
        op.version === 'r63v1' &&
        op.action === 'prepare_estimate' &&
        op.reserveMicros === 0,
      'unreviewed draft operation',
    );
  if (op.kind === 'reversible_private_work')
    ensure(
      op.name === 'save_private_work' &&
        op.version === 'r64v1' &&
        op.action === 'analyze_documents' &&
        op.reserveMicros === 0,
      'unreviewed private work operation',
    );
  return op;
}
function outcome(raw: Outcome): Outcome {
  return {
    state: choice(raw.state, 'outcome', [
      'success',
      'repairable',
      'needs_input',
      'retryable',
      'blocked',
      'uncertain',
    ] as const),
    progressHash: hash(raw.progressHash, 'progress'),
    actualMicros: raw.actualMicros === null ? null : integer(raw.actualMicros, 'actual usage'),
    reason: id(raw.reason, 'reason'),
    ...(raw.evidenceRef === undefined
      ? {}
      : { evidenceRef: id(raw.evidenceRef, 'evidence reference') }),
    ...(raw.userPrivateEvidence === true ? { userPrivateEvidence: true as const } : {}),
  };
}
/** Shared native capability guard. An admitted fingerprint and fresh fenced
 * checkpoint are necessary, not a replacement for capability-specific ACLs. */
export function assertAdmittedGoalOperation(
  tx: Transaction,
  scope: JobScope,
  actor: Actor,
  lease: Lease,
  op: Operation,
  args: unknown,
): GoalCheckpoint {
  ensure(
    actor.kind === 'worker' &&
      actor.id === lease.ownerId &&
      tx.authority.actorId === actor.id &&
      sameScope(tx.job.scope, scope) &&
      sameScope(tx.authority.scope, scope),
    'capability scope and actor',
  );
  const t = tx.job.tasks.find((t) => t.id === lease.taskId),
    g = tx.job.assistantGoals?.find((g) => g.taskId === lease.taskId);
  ensure(
    t &&
      g &&
      sameScope(t.scope, scope) &&
      t.checkpointHash === digest(g) &&
      t.stage === 'assistant_goal' &&
      t.status === 'running' &&
      t.fence === lease.fence &&
      t.lease?.ownerId === actor.id &&
      t.lease.expiresAtMs > tx.nowMs &&
      t.deadlineMs > tx.nowMs &&
      t.inputHash === tx.job.inputHash &&
      g.jobRevision === tx.job.revision &&
      t.policyVersion === tx.company.policy.version,
    'capability goal lease',
  );
  ensure(
    g.pending &&
      g.pending.fence === lease.fence &&
      g.pending.operation === op.name &&
      g.pending.version === op.version &&
      g.pending.kind === op.kind &&
      g.pending.action === op.action,
    'capability admitted operation',
  );
  ensure(goalArgumentsMatch(g, op, args), 'capability admitted arguments');
  ensure(
    tx.company.enabled &&
      admit(tx.company.policy, tx.authority, {
        scope,
        actorId: actor.id,
        action: op.action,
        policyVersion: t.policyVersion,
        jobRevision: tx.job.revision,
        trigger: 'explicit',
      }).allowed,
    'capability authorization',
  );
  return g;
}
export function goalArgumentsMatch(g: GoalCheckpoint, op: Operation, args: unknown): boolean {
  const p = g.pending,
    a = g.progress.attempts.at(-1);
  return (
    !!p &&
    !!a &&
    a.key === p.key &&
    p.operation === op.name &&
    p.version === op.version &&
    p.action === op.action &&
    p.kind === op.kind &&
    a.fingerprint ===
      digest({
        tool: op.name,
        version: op.version,
        args: { action: op.action, kind: op.kind, modelId: op.modelId ?? null, args },
        inputHash: p.inputHash,
      })
  );
}
export class GoalRuntime {
  constructor(
    private readonly store: IntelligenceStore,
    private readonly ports: GoalPorts,
  ) {}
  private run<T>(scope: JobScope, actor: Actor, fn: (tx: Transaction) => T) {
    return this.store.transact(parseScope(scope), actor, (tx) => {
      ensure(
        sameScope(tx.job.scope, scope) &&
          sameScope(tx.authority.scope, scope) &&
          tx.company.policy.companyId === scope.companyId &&
          tx.authority.actorId === actor.id,
        'goal scope/actor',
      );
      return fn(tx);
    });
  }
  private task(tx: Transaction, taskId: string) {
    const i = tx.job.tasks.findIndex((t) => t.id === taskId);
    ensure(i >= 0, 'goal task missing');
    const t = parseTask(tx.job.tasks[i]);
    ensure(sameScope(t.scope, tx.job.scope), 'goal task scope');
    return { i, t };
  }
  private goals(tx: Transaction) {
    return (tx.job.assistantGoals ??= []);
  }
  private load(tx: Transaction, taskId: string) {
    const { i, t } = this.task(tx, taskId);
    const g = this.goals(tx).find((x) => x.taskId === taskId);
    ensure(
      t.stage === 'assistant_goal' && g && t.checkpointHash === digest(g),
      'goal checkpoint missing or inconsistent',
    );
    return { i, t, g };
  }
  private audit(tx: Transaction, event: string, target: string) {
    tx.job.audit.push({ actorId: tx.authority.actorId, atMs: tx.nowMs, event, target });
  }
  private save(tx: Transaction, i: number, t: Task, g: GoalCheckpoint) {
    tx.job.tasks[i] = parseTask({ ...t, checkpointHash: digest(g) });
    return tx.job.tasks[i];
  }
  private allowed(tx: Transaction, requesterId: string, action: ReadAction) {
    const p = tx.company.policy;
    ensure(
      tx.company.enabled &&
        admit(p, tx.authority, {
          scope: tx.job.scope,
          actorId: tx.authority.actorId,
          action,
          policyVersion: p.version,
          jobRevision: tx.job.revision,
          trigger: 'explicit',
        }).allowed &&
        this.ports.requesterAuthorized(tx, requesterId, action),
      'goal authorization',
    );
  }
  private guard(tx: Transaction, g: GoalCheckpoint) {
    this.allowed(tx, g.requesterId, 'analyze_documents');
    ensure(g.jobRevision === tx.job.revision, 'goal source revision changed');
    return {
      scope: tx.job.scope,
      policyVersion: tx.company.policy.version,
      inputHash: tx.job.inputHash,
      admitted: true,
    };
  }
  private token(t: Task, actor: Actor, lease: Lease): WorkerToken {
    ensure(
      actor.kind === 'worker' &&
        actor.id === lease.ownerId &&
        lease.taskId === t.id &&
        lease.fence === t.fence,
      'goal worker fence',
    );
    return { ...lease, version: t.version };
  }
  /** Explicit user command only. A stable server-issued command ID is the task ID;
   * replays return the original checkpoint, including spent budget. A different
   * objective on unchanged inputs uses a different explicit command, not a reset.
   * The assistant itself must never mint new goal IDs to evade its limits. */
  open(
    scope: JobScope,
    actor: Actor,
    taskId: string,
    objective: string,
    initialProgressHash: string,
    limits: { maxCalls: number; maxIdentical: number; maxNoProgress: number },
  ) {
    return this.run(scope, actor, (tx) => {
      ensure(actor.kind === 'user' && tx.canControl, 'goal owner');
      this.allowed(tx, actor.id, 'analyze_documents');
      id(taskId, 'goal task');
      const instruction = text(objective, 'goal objective', 4000);
      const goalHash = digest({
        scope: tx.job.scope,
        taskId,
        requester: actor.id,
        objective: instruction,
      });
      const existing = tx.job.tasks.find((t) => t.id === taskId);
      if (existing) {
        const { t, g } = this.load(tx, taskId);
        ensure(
          g.progress.goalHash === goalHash &&
            g.requesterId === actor.id &&
            g.progress.seenProgressHashes[0] === initialProgressHash &&
            g.progress.maxCalls === limits.maxCalls &&
            g.progress.maxIdentical === limits.maxIdentical &&
            g.progress.maxNoProgress === limits.maxNoProgress,
          'goal command collision',
        );
        return t;
      }
      const p = tx.company.policy;
      const t = parseTask({
        id: taskId,
        scope: tx.job.scope,
        stage: 'assistant_goal',
        status: 'queued',
        version: 1,
        policyVersion: p.version,
        inputHash: tx.job.inputHash,
        attempt: 0,
        maxAttempts: p.maxAttempts,
        deadlineMs: tx.nowMs + p.maxTaskMs,
        fence: 0,
        notBeforeMs: tx.nowMs,
      });
      const g: GoalCheckpoint = {
        taskId,
        requesterId: actor.id,
        objective: instruction,
        jobRevision: tx.job.revision,
        progress: startProgress(goalHash, initialProgressHash, t.deadlineMs, limits),
        pending: null,
        evidenceRefs: [],
        lastResultRef: null,
        lastReason: null,
      };
      this.goals(tx).push(g);
      tx.job.tasks.push(t);
      this.audit(tx, 'goal_opened', taskId);
      return this.save(tx, tx.job.tasks.length - 1, t, g);
    });
  }
  claim(scope: JobScope, actor: Actor, taskId: string, version: number, leaseMs: number) {
    return this.run(scope, actor, (tx) => {
      ensure(actor.kind === 'worker', 'worker required');
      const { i, t, g } = this.load(tx, taskId);
      ensure(!pending(g) && !g.progress.stopped, 'goal not claimable');
      const next = claim(t, this.guard(tx, g), version, actor.id, tx.nowMs, leaseMs);
      this.audit(tx, 'goal_claimed', taskId);
      return this.save(tx, i, next, g);
    });
  }
  /** Existing lease heartbeat; cannot erase pending admission or reset budgets. */
  heartbeat(scope: JobScope, actor: Actor, lease: Lease, extendMs: number) {
    return this.run(scope, actor, (tx) => {
      const { i, t, g } = this.load(tx, lease.taskId);
      return this.save(
        tx,
        i,
        checkpoint(
          t,
          this.token(t, actor, lease),
          this.guard(tx, g),
          tx.nowMs,
          digest(g),
          extendMs,
        ),
        g,
      );
    });
  }
  private begin(scope: JobScope, actor: Actor, lease: Lease, op: Operation, args: unknown) {
    return this.run(scope, actor, (tx) => {
      const { i, t, g } = this.load(tx, lease.taskId);
      const token = this.token(t, actor, lease),
        guard = this.guard(tx, g);
      this.allowed(tx, g.requesterId, op.action);
      // Validate lease even if admission is refused. No cost or pending record on denial.
      checkpoint(t, token, guard, tx.nowMs, digest(g), 1);
      if (op.kind === 'model')
        ensure(tx.company.policy.modelIds.includes(op.modelId!), 'model not allowed');
      if (op.kind === 'reversible_draft')
        ensure(
          this.ports.draftWriteAuthorized?.(tx, g.requesterId) === true,
          'draft write authorization',
        );
      if (op.kind === 'reversible_private_work')
        ensure(
          this.ports.privateWorkWriteAuthorized?.(tx, g.requesterId) === true,
          'private work write authorization',
        );
      const inputHash = hash(this.ports.inputRevision(tx, g, op), 'dependency revision');
      const a = admitProgress(
        g.progress,
        op.name,
        op.version,
        { action: op.action, kind: op.kind, modelId: op.modelId ?? null, args },
        inputHash,
        tx.nowMs,
      );
      if (!a.allowed) {
        if (a.reason !== 'reconcile_pending') {
          g.lastReason = a.reason;
          // Permit a DIFFERENT strategy after an identical-call refusal. Refusals
          // themselves consume the persistent no-progress allowance, so changing
          // model sessions or repeatedly requesting the same blocked call cannot loop.
          if (a.reason === 'duplicate_limit')
            g.progress = { ...g.progress, noProgress: g.progress.noProgress + 1 };
          const canReplan =
            a.reason === 'duplicate_limit' && g.progress.noProgress < g.progress.maxNoProgress;
          this.save(
            tx,
            i,
            canReplan
              ? checkpoint(t, token, guard, tx.nowMs, digest(g), 1)
              : finish(t, token, guard, tx.nowMs, 'waiting_for_input'),
            g,
          );
        }
        return { allowed: false as const, reason: a.reason };
      }
      if (
        op.reserveMicros > 0 &&
        !canReserve(
          tx.company.policy,
          spend(tx.job.reservations),
          spend(tx.company.jobs.flatMap((j) => j.reservations)),
          op.reserveMicros,
        )
      ) {
        g.lastReason = 'cost_budget';
        this.save(tx, i, finish(t, token, guard, tx.nowMs, 'waiting_for_input'), g);
        return { allowed: false as const, reason: 'cost_budget' };
      }
      const reservationId = op.reserveMicros > 0 ? `goal-${a.key}` : null;
      if (reservationId) {
        ensure(
          !tx.job.reservations.some((r) => r.id === reservationId),
          'duplicate goal reservation',
        );
        tx.job.reservations.push({
          id: reservationId,
          taskId: t.id,
          fence: t.fence,
          amount: op.reserveMicros,
          actual: null,
          state: 'held',
        });
      }
      g.progress = a.state;
      g.pending = {
        key: a.key,
        operation: op.name,
        version: op.version,
        action: op.action,
        kind: op.kind,
        inputHash,
        fence: t.fence,
        reservationId,
        reservedMicros: op.reserveMicros,
      };
      g.lastReason = null;
      this.save(tx, i, checkpoint(t, token, guard, tx.nowMs, digest(g), 1), g);
      this.audit(tx, 'goal_operation_admitted', a.key);
      return { allowed: true as const, key: a.key };
    });
  }
  private charge(tx: Transaction, g: GoalCheckpoint, o: Outcome) {
    const p = g.pending!;
    if (p.reservationId) {
      const r = tx.job.reservations.find((x) => x.id === p.reservationId);
      ensure(
        r && r.taskId === g.taskId && r.fence === p.fence && r.amount === p.reservedMicros,
        'goal reservation mismatch',
      );
      if (r.state === 'settled')
        ensure(o.actualMicros === r.actual, 'usage reconciliation conflict');
      else {
        settleReservation(r.amount, o.actualMicros);
        if (o.actualMicros !== null) {
          r.actual = o.actualMicros;
          r.state = 'settled';
        }
      }
    } else if (o.actualMicros !== null && o.actualMicros > 0) {
      // A supposedly free native read reporting known cost is an adapter fault.
      // Record actual usage against zero reserved funds, then stop for overage.
      const rid = `goal-${p.key}`;
      ensure(!tx.job.reservations.some((r) => r.id === rid), 'unreserved cost collision');
      tx.job.reservations.push({
        id: rid,
        taskId: g.taskId,
        fence: p.fence,
        amount: 0,
        actual: o.actualMicros,
        state: 'settled',
      });
      p.reservationId = rid;
    }
  }
  private apply(tx: Transaction, g: GoalCheckpoint, o: Outcome) {
    const p = g.pending!;
    this.charge(tx, g, o);
    // Unknown usage or external effect remains pending; never release or replay.
    const uncertain = o.state === 'uncertain' || o.actualMicros === null;
    const overage = o.actualMicros !== null && o.actualMicros > p.reservedMicros;
    const kind = uncertain
      ? 'uncertain'
      : overage || o.state === 'blocked'
        ? 'blocked'
        : o.state === 'retryable'
          ? 'retryable'
          : 'success';
    const progressHash =
      o.state === 'success' && !overage && p.kind !== 'model'
        ? o.progressHash
        : g.progress.lastProgressHash;
    if (!(kind === 'uncertain' && g.progress.attempts.at(-1)?.state === 'uncertain'))
      g.progress = settleProgress(g.progress, p.key, kind, progressHash);
    g.lastReason = uncertain ? 'reconcile_pending' : overage ? 'cost_overage' : o.reason;
    if (!uncertain) {
      g.pending = null;
      if (!overage && p.kind !== 'model' && o.state === 'success' && o.userPrivateEvidence === true)
        g.privateKnowledgeUserOnly = true;
      if (
        !overage &&
        p.kind !== 'model' &&
        o.evidenceRef &&
        ['success', 'repairable', 'needs_input'].includes(o.state)
      )
        g.lastResultRef = o.evidenceRef;
      if (
        o.state === 'success' &&
        !overage &&
        p.kind !== 'model' &&
        o.evidenceRef &&
        !g.evidenceRefs.includes(o.evidenceRef)
      )
        g.evidenceRefs.push(o.evidenceRef);
    }
    return { uncertain, overage };
  }
  private settle<T>(
    scope: JobScope,
    actor: Actor,
    lease: Lease,
    op: Operation,
    key: string,
    result: T,
    failed: boolean,
  ) {
    return this.run(scope, actor, (tx) => {
      const { i, t, g } = this.load(tx, lease.taskId);
      const token = this.token(t, actor, lease),
        guard = this.guard(tx, g);
      this.allowed(tx, g.requesterId, op.action);
      if (op.kind === 'reversible_draft')
        ensure(
          this.ports.draftWriteAuthorized?.(tx, g.requesterId) === true,
          'draft write authorization',
        );
      if (op.kind === 'reversible_private_work')
        ensure(
          this.ports.privateWorkWriteAuthorized?.(tx, g.requesterId) === true,
          'private work write authorization',
        );
      checkpoint(t, token, guard, tx.nowMs, digest(g), 1);
      const p = g.pending;
      ensure(
        p &&
          p.key === key &&
          p.fence === lease.fence &&
          p.operation === op.name &&
          p.version === op.version &&
          p.action === op.action,
        'goal attempt mismatch',
      );
      // Fresh source revision is required to release data. If stale, leave admission pending for reconciliation.
      ensure(
        p.inputHash === hash(this.ports.inputRevision(tx, g, op), 'dependency revision'),
        'goal dependency changed',
      );
      const o = failed
        ? {
            state: 'uncertain' as const,
            progressHash: g.progress.lastProgressHash,
            actualMicros: null,
            reason: 'tool_exception',
          }
        : outcome(this.ports.classify(tx, g, op, result));
      // Model synthesis is not independently verified evidence of task progress.
      if (op.kind === 'model') {
        o.progressHash = g.progress.lastProgressHash;
        delete (o as Outcome).evidenceRef;
      }
      const { uncertain, overage } = this.apply(tx, g, o);
      const state = uncertain
        ? 'waiting_for_input'
        : overage || o.state === 'blocked'
          ? 'permanent_failure'
          : o.state === 'retryable'
            ? 'retryable_failure'
            : o.state === 'needs_input'
              ? 'waiting_for_input'
              : null;
      const next = state
        ? finish(t, token, guard, tx.nowMs, state)
        : checkpoint(t, token, guard, tx.nowMs, digest(g), 1);
      this.save(tx, i, next, g);
      this.audit(tx, 'goal_operation_settled', key);
      return uncertain || overage || o.state === 'blocked' || o.state === 'retryable'
        ? { state: 'held' as const, reason: g.lastReason! }
        : { state: 'returned' as const, result };
    });
  }
  /** Invoke exactly one existing capability. No model planner or new tool registry.
   * Admission commits before invocation. If settlement fails, no output is released;
   * the existing task must be reconciled, even when access was revoked. */
  async execute<T>(
    scope: JobScope,
    actor: Actor,
    lease: Lease,
    descriptor: Operation,
    args: unknown,
    invoke: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<OperationResult<T>> {
    const op = operation(descriptor);
    ensure(!signal?.aborted, 'cancelled before admission');
    const a = await this.begin(scope, actor, lease, op, args);
    if (!a.allowed) return { state: 'held', reason: a.reason };
    let result: T;
    try {
      ensure(!signal?.aborted, 'cancelled after admission');
      result = await invoke();
    } catch {
      return this.settle(scope, actor, lease, op, a.key, undefined as T, true);
    }
    // A cancellation after invoke is not proof of no execution. Keep effect pending.
    if (signal?.aborted) return this.settle(scope, actor, lease, op, a.key, result, true);
    return this.settle(scope, actor, lease, op, a.key, result, false);
  }
  recover(scope: JobScope, actor: Actor, taskId: string, version: number) {
    return this.run(scope, actor, (tx) => {
      ensure(tx.canControl, 'recovery permission');
      const { i, t, g } = this.load(tx, taskId);
      const next = recoverExpired(t, version, tx.nowMs);
      this.audit(tx, 'goal_lease_recovered', taskId);
      return this.save(tx, i, next, g);
    });
  }
  control(
    scope: JobScope,
    actor: Actor,
    taskId: string,
    version: number,
    command: 'pause' | 'cancel' | 'supersede' | 'resume',
  ) {
    return this.run(scope, actor, (tx) => {
      const { i, t, g } = this.load(tx, taskId);
      ensure(tx.canControl, 'goal control');
      if (command === 'resume')
        ensure(
          !pending(g) &&
            !g.progress.stopped &&
            g.progress.attempts.length < g.progress.maxCalls &&
            g.progress.noProgress < g.progress.maxNoProgress,
          'goal unresolved or budget exhausted',
        );
      const next = control(
        t,
        {
          scope: tx.job.scope,
          authorizedControl: tx.canControl,
          ...(command === 'resume' ? { resumeGuard: this.guard(tx, g) } : {}),
        },
        version,
        tx.nowMs,
        command,
      );
      this.audit(tx, `goal_${command}`, taskId);
      return this.save(tx, i, next, g);
    });
  }
  /** Reconcile from a verified receipt after a lost response/expired lease, even
   * if execution authorization was revoked. Never revive a terminal task. */
  reconcile(scope: JobScope, actor: Actor, taskId: string, version: number, receiptRef: string) {
    return this.run(scope, actor, (tx) => {
      ensure(actor.kind === 'worker' && tx.canControl, 'goal reconciliation permission');
      const { i, t, g } = this.load(tx, taskId);
      ensure(
        t.version === version && g.pending && t.status !== 'running',
        'goal reconciliation requires fenced non-running task',
      );
      const o = outcome(this.ports.reconcile(tx, g, id(receiptRef, 'receipt')));
      const { uncertain, overage } = this.apply(tx, g, o);
      this.audit(tx, 'goal_reconciled', taskId);
      const status =
        !terminal(t.status) && !uncertain && (overage || o.state === 'blocked')
          ? 'permanent_failure'
          : t.status;
      return this.save(tx, i, { ...t, status, version: t.version + 1 }, g);
    });
  }
  complete(scope: JobScope, actor: Actor, lease: Lease) {
    return this.run(scope, actor, (tx) => {
      const { i, t, g } = this.load(tx, lease.taskId);
      const token = this.token(t, actor, lease),
        guard = this.guard(tx, g);
      ensure(
        !pending(g) && !g.progress.stopped && this.ports.goalAchieved(tx, g),
        'goal not verified',
      );
      g.progress = completeProgress(g.progress, g.progress.goalHash);
      this.audit(tx, 'goal_completed', t.id);
      return this.save(tx, i, finish(t, token, guard, tx.nowMs, 'completed'), g);
    });
  }
}

/** Structural subset of existing RegisteredTool. The real createV2Scope registry
 * supplies these handlers with its own scoped access guards; no reflection or
 * model-declared capabilities. Explicitly audited read/preview list only. */
export function bindGoalRegistry<
  C extends { companyId: string; signal?: AbortSignal },
  S extends { name: string },
>(
  runtime: GoalRuntime,
  scope: JobScope,
  actor: Actor,
  lease: Lease,
  registry: Record<
    string,
    {
      schema: S;
      retrievalPolicy?: boolean;
      planningOnly?: boolean;
      handler: (args: Record<string, unknown>, ctx: C) => Promise<unknown>;
    }
  >,
  policies: Readonly<Record<string, Operation>>,
) {
  const tools: Record<
    string,
    {
      schema: S;
      parallelSafe: false;
      retrievalPolicy?: boolean;
      planningOnly?: boolean;
      handler: (args: Record<string, unknown>, ctx: C) => Promise<unknown>;
    }
  > = Object.create(null);
  for (const name of Object.keys(policies)) {
    const op = operation(policies[name]);
    ensure(
      op.name === name &&
        (op.kind === 'read_or_preview' ||
          op.kind === 'reversible_draft' ||
          op.kind === 'reversible_private_work') &&
        Object.hasOwn(registry, name) &&
        registry[name].schema.name === name,
      'goal tool registry mismatch',
    );
    const entry = registry[name];
    tools[name] = {
      schema: entry.schema,
      parallelSafe: false,
      ...(entry.retrievalPolicy === true ? { retrievalPolicy: true } : {}),
      ...(entry.planningOnly === true ? { planningOnly: true } : {}),
      handler: async (args, ctx) => {
        ensure(ctx.companyId === scope.companyId, 'tool company mismatch');
        const snapshot = JSON.parse(canonicalJson(args)) as Record<string, unknown>;
        ensure(
          snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot),
          'tool arguments',
        );
        const r = await runtime.execute(
          scope,
          actor,
          lease,
          op,
          snapshot,
          () => entry.handler(snapshot, ctx),
          ctx.signal,
        );
        return r.state === 'returned' ? r.result : { state: 'goal_held', reason: r.reason };
      },
    };
  }
  return tools;
}

/** Adapter for the EXISTING runModelLoop.step. Charge and persist each hop,
 * copy mutable messages/schema before admission, suppress speculative streaming,
 * and release model output only after fresh settlement. The caller must bind
 * the configured provider/model/pricing to the trusted descriptor and render
 * a held goal from the authorized checkpoint rather than report completion. */
export function bindGoalModelStep<
  I extends {
    messages: unknown;
    tools: unknown;
    onToken: (text: string) => void;
    signal?: AbortSignal;
    maxOutputTokens?: number;
  },
  R,
>(
  runtime: GoalRuntime,
  scope: JobScope,
  actor: Actor,
  lease: Lease,
  descriptor: Operation,
  step: (input: I) => Promise<R>,
) {
  const op = operation(descriptor);
  ensure(op.kind === 'model', 'goal model descriptor');
  return async (input: I): Promise<R> => {
    const identity = JSON.parse(
      canonicalJson({
        messages: input.messages,
        tools: input.tools,
        maxOutputTokens: input.maxOutputTokens ?? null,
      }),
    );
    const snapshot = {
      ...input,
      messages: identity.messages,
      tools: identity.tools,
      onToken: (_text: string) => {
        /* No partial unverified output. */
      },
    } as I;
    const r = await runtime.execute(
      scope,
      actor,
      lease,
      op,
      identity,
      () => step(snapshot),
      input.signal,
    );
    if (r.state === 'held') throw new Error(`goal held: ${r.reason}`);
    return r.result;
  };
}
