import type { LlmToolSchema } from '../../assistant/llmClient';
/** Isolated integration boundary: same Phase 1 transaction and goal lease;
 * no external side effect or separate queue. Native canonical child writer
 * must participate in the SAME DB transaction. No sequential REST writes. */
import {
  type Actor,
  type IntelligenceStore,
  type Transaction,
} from '../../intelligence/persistence/store';
import {
  assertAdmittedGoalOperation,
  type Lease,
  type GoalCheckpoint,
  type Operation,
  type Outcome,
} from './goal-runtime';
import { ensure, hash } from '../../intelligence/contracts/validation';
import { sameScope } from '../../intelligence/contracts/evidence';
import { digest } from '../../intelligence/policy/approval';
import {
  prepareCanonicalEstimate,
  canonicalDependency,
  verifyCanonicalReadback,
  nativeStructuralTransport,
  type CanonicalSnapshot,
  type DraftPlan,
  type QuoteScope,
} from './canonical-estimate';
export const PREVIEW_ESTIMATE: Operation = {
  name: 'preview_canonical_estimate',
  version: 'r63v1',
  action: 'prepare_estimate',
  kind: 'read_or_preview',
  reserveMicros: 0,
};
export const COMMIT_ESTIMATE: Operation = {
  name: 'commit_canonical_estimate',
  version: 'r63v1',
  action: 'prepare_estimate',
  kind: 'reversible_draft',
  reserveMicros: 0,
};
export type EstimateReceipt = {
  scope: QuoteScope;
  previewDigest: string;
  dependencyRevision: string;
  readbackDigest: string;
  componentIds: string[];
  taskId: string;
  requesterId: string;
  attemptKey: string;
};
export type EstimateCommitResult =
  | { state: 'committed' | 'already_committed'; receipt: EstimateReceipt; customerQuoteTotal: null }
  | { state: 'refresh_preview' | 'needs_input'; reason: string; customerQuoteTotal: null };
export interface CanonicalEstimatePorts {
  /** Authorized, complete, coherent snapshot from canonical quote/measurement,
   * collection and approved memory rows, not a model payload. */
  load(tx: Transaction, requesterId: string): CanonicalSnapshot;
  canRead(tx: Transaction, requesterId: string): boolean;
  /** Fresh scoped reversible-write grant (or exact human review), current
   * requester permissions, feature flag, resource-level manual/worker locks.
   * Must be distinct from generic prepare_estimate permission. */
  canCommit(tx: Transaction, requesterId: string, previewDigest: string): boolean;
  /** Use existing structural child writer in the transaction; append only;
   * retain EVERY pre-existing canonical row, including non-estimate rows. */
  append(
    tx: Transaction,
    plan: DraftPlan,
    transport: ReturnType<typeof nativeStructuralTransport>,
  ): void;
  /** Durable receipt metadata stored in the existing task/audit store; no
   * second estimate copy. Save atomically with the canonical rows. */
  receipt(tx: Transaction, previewDigest: string): EstimateReceipt | null;
  saveReceipt(tx: Transaction, receipt: EstimateReceipt): void;
}
export class CanonicalEstimateService {
  constructor(
    private store: IntelligenceStore,
    private ports: CanonicalEstimatePorts,
  ) {}
  private bound(
    tx: Transaction,
    scope: QuoteScope,
    actor: Actor,
    lease: Lease,
    op: Operation,
    args: unknown,
  ): GoalCheckpoint {
    const g = assertAdmittedGoalOperation(tx, scope, actor, lease, op, args);
    ensure(this.ports.canRead(tx, g.requesterId), 'estimate authorization');
    return g;
  }
  private load(tx: Transaction, g: GoalCheckpoint) {
    const s = this.ports.load(tx, g.requesterId);
    ensure(
      s.requesterId === g.requesterId &&
        sameScope(s.scope, tx.job.scope) &&
        s.nowMs === tx.nowMs &&
        s.policyRevision === digest(tx.company.policy),
      'estimate snapshot authority',
    );
    return s;
  }
  preview(scope: QuoteScope, actor: Actor, lease: Lease) {
    return this.store.transact(scope, actor, (tx) => {
      const g = this.bound(tx, scope, actor, lease, PREVIEW_ESTIMATE, {}),
        s = this.load(tx, g);
      ensure(canonicalDependency(s) === g.pending!.inputHash, 'preview dependency changed');
      const { plan, ...visible } = prepareCanonicalEstimate(scope, s);
      return visible;
    });
  }
  commit(
    scope: QuoteScope,
    actor: Actor,
    lease: Lease,
    previewDigest: string,
  ): Promise<EstimateCommitResult> {
    hash(previewDigest, 'preview digest');
    return this.store.transact(scope, actor, (tx) => {
      const g = this.bound(tx, scope, actor, lease, COMMIT_ESTIMATE, {
        preview_digest: previewDigest,
      });
      if (!this.ports.canCommit(tx, g.requesterId, previewDigest))
        return { state: 'needs_input', reason: 'draft_grant_required', customerQuoteTotal: null };
      const s = this.load(tx, g);
      ensure(canonicalDependency(s) === g.pending!.inputHash, 'commit dependency changed');
      const existing = this.ports.receipt(tx, previewDigest);
      if (existing) {
        ensure(
          sameScope(existing.scope, scope) &&
            existing.requesterId === g.requesterId &&
            existing.previewDigest === previewDigest &&
            existing.taskId === lease.taskId,
          'receipt identity',
        );
        if (!receiptCurrent(s, existing))
          return {
            state: 'refresh_preview',
            reason: 'committed_rows_changed',
            customerQuoteTotal: null,
          };
        return { state: 'already_committed', receipt: existing, customerQuoteTotal: null };
      }
      const p = prepareCanonicalEstimate(scope, s);
      if (p.state === 'needs_input')
        return { state: 'needs_input', reason: p.decision!.id, customerQuoteTotal: null };
      if (!p.plan || p.previewDigest !== previewDigest)
        return { state: 'refresh_preview', reason: 'preview_changed', customerQuoteTotal: null };
      // The plan was regenerated with fresh canonical data inside the lock.
      this.ports.append(tx, p.plan, nativeStructuralTransport(s, p.plan));
      const readback = this.load(tx, g),
        readbackDigest = verifyCanonicalReadback(s, readback, p.plan);
      const receipt: EstimateReceipt = {
        scope,
        previewDigest,
        dependencyRevision: p.dependencyRevision,
        readbackDigest,
        componentIds: p.plan.components.map((c) => c.id),
        taskId: lease.taskId,
        requesterId: g.requesterId,
        attemptKey: g.pending!.key,
      };
      this.ports.saveReceipt(tx, receipt);
      tx.job.audit.push({
        actorId: actor.id,
        atMs: tx.nowMs,
        event: 'canonical_estimate_committed',
        target: previewDigest,
      });
      return { state: 'committed', receipt, customerQuoteTotal: null };
    });
  }
}
/** Fresh verification of receipt against canonical rows, not model claims. A
 * subsequent manual edit is not undone, and invalidates the completion claim. */
export function receiptCurrent(s: CanonicalSnapshot, r: EstimateReceipt): boolean {
  if (
    !sameScope(s.scope, r.scope) ||
    canonicalDependency(s) !== r.dependencyRevision ||
    !r.componentIds.length ||
    new Set(r.componentIds).size !== r.componentIds.length ||
    !r.componentIds.every((id) => s.components.some((c) => c.id === id))
  )
    return false;
  const bound = s.components.filter((c) => {
    const a = (c.calc_audit as Record<string, unknown> | null)?.intelligence_measurement_binding as
      | Record<string, unknown>
      | undefined;
    return a?.previewDigest === r.previewDigest && a.dependencyRevision === r.dependencyRevision;
  });
  if (
    bound.length !== r.componentIds.length ||
    !bound.every((c) => r.componentIds.includes(String(c.id)))
  )
    return false;
  const p = prepareCanonicalEstimate(s.scope, s);
  return p.state === 'already_priced';
}
/** Classifier helper for the existing GoalPorts. The transaction adapter must
 * resolve a receipt from its durable store and compare, never trust tool text. */
export function classifyCanonicalCommit(
  s: CanonicalSnapshot,
  r: EstimateCommitResult,
  stored: EstimateReceipt | null,
): Outcome {
  if (r.state === 'refresh_preview' || r.state === 'needs_input')
    return {
      state: r.state === 'needs_input' ? 'needs_input' : 'repairable',
      progressHash: canonicalDependency(s),
      actualMicros: 0,
      reason: r.state,
    };
  ensure(
    'receipt' in r && stored && digest(stored) === digest(r.receipt) && receiptCurrent(s, stored),
    'unverified canonical commit',
  );
  return {
    state: 'success',
    progressHash: stored.readbackDigest,
    actualMicros: 0,
    reason: 'canonical_estimate_saved',
    evidenceRef: stored.previewDigest,
  };
}
/** Candidate entries in the actual existing Smart Assistant registry. Only
 * server-bound scope/lease/actor; model may echo a preview digest, never rates,
 * permissions, record IDs, locks or an approval. */
export function canonicalEstimateTools(
  service: CanonicalEstimateService,
  scope: QuoteScope,
  actor: Actor,
  lease: Lease,
): Record<
  string,
  {
    schema: LlmToolSchema;
    handler: (
      args: Record<string, unknown>,
      ctx: { companyId: string; signal?: AbortSignal },
    ) => Promise<unknown>;
  }
> {
  const guard = (
    args: Record<string, unknown>,
    ctx: { companyId: string; signal?: AbortSignal },
    keys: string[],
  ) =>
    ensure(
      ctx.companyId === scope.companyId &&
        !ctx.signal?.aborted &&
        Object.keys(args).length === keys.length &&
        keys.every((k) => Object.hasOwn(args, k)),
      'estimate tool arguments',
    );
  return {
    [PREVIEW_ESTIMATE.name]: {
      schema: {
        name: PREVIEW_ESTIMATE.name,
        description:
          'Preview verified measurement pricing on the existing job. No quote is created or sent. Returns one decision if required.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
      },
      handler: async (
        args: Record<string, unknown>,
        ctx: { companyId: string; signal?: AbortSignal },
      ) => {
        guard(args, ctx, []);
        return service.preview(scope, actor, lease);
      },
    },
    [COMMIT_ESTIMATE.name]: {
      schema: {
        name: COMMIT_ESTIMATE.name,
        description:
          'Save the exact current canonical estimate preview to the existing draft only if the server has a scoped reversible draft grant. Does not finalise or send.',
        parameters: {
          type: 'object',
          properties: { preview_digest: { type: 'string' } },
          required: ['preview_digest'],
          additionalProperties: false,
        },
      },
      handler: async (
        args: Record<string, unknown>,
        ctx: { companyId: string; signal?: AbortSignal },
      ) => {
        guard(args, ctx, ['preview_digest']);
        return service.commit(scope, actor, lease, hash(args.preview_digest, 'preview digest'));
      },
    },
  };
}
