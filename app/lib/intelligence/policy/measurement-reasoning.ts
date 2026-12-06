/** R6.5B3.5.1: pure routing proposal. No dispatch, authority or billing mutation.
 * Registry entries must be qualified on blind measurement evaluations, not vendor claims.
 * Reuse native policy and reservation arithmetic. Rates include all reasoning output. */
import { canReserve, type Spend } from './admission';
import type { AgentPolicy } from '../contracts/policy';
import type { ModelCandidate } from './model-routing';
export type Stage = 'inventory' | 'interpret' | 'investigate' | 'independent_review';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type Profile = {
  registry: ModelCandidate;
  providerModel: string;
  effort: Effort;
  qualifiedStages: readonly Stage[];
  qualityRank: number;
  configVersion: string;
};
export type Request = {
  stage: Stage;
  unresolved: boolean;
  needsVision: boolean;
  inputTokens: number;
  outputTokens: number;
  attempts: number;
  elapsedMs: number;
  priorProfileIds: readonly string[];
  priorProviderModels: readonly string[];
  mode: 'balanced' | 'quality_first';
};
export type Decision =
  | { state: 'route'; profile: Profile; reserveMicros: number; approval: false }
  | { state: 'hold'; reason: string; approval: false }
  | { state: 'native'; approval: false };
const effortRank: Record<Effort, number> = { low: 1, medium: 2, high: 3, xhigh: 4, max: 5 };
const safe = (n: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const hold = (reason: string): Decision => ({ state: 'hold', reason, approval: false });
export function chooseMeasurementReasoning(
  policy: AgentPolicy,
  profiles: readonly Profile[],
  r: Request,
  job: Spend,
  company: Spend,
): Decision {
  try {
    if (policy.mode === 'manual' || !policy.enabledActions.includes('prepare_measurements'))
      return hold('policy');
    if (
      !safe(r.inputTokens, 1, 10000000) ||
      !safe(r.outputTokens, 1, 10000000) ||
      !safe(r.attempts) ||
      !safe(r.elapsedMs) ||
      !['balanced', 'quality_first'].includes(r.mode) ||
      !['inventory', 'interpret', 'investigate', 'independent_review'].includes(r.stage) ||
      typeof r.unresolved !== 'boolean' ||
      typeof r.needsVision !== 'boolean' ||
      !Array.isArray(r.priorProfileIds) ||
      !Array.isArray(r.priorProviderModels)
    )
      return hold('invalid_request');
    if (!r.unresolved && r.stage === 'investigate') return { state: 'native', approval: false };
    if (r.attempts >= policy.maxAttempts || r.elapsedMs >= policy.maxTaskMs)
      return hold('attempt_or_time_limit');
    if (new Set(profiles.map((p) => p.registry.id)).size !== profiles.length)
      return hold('duplicate_profile');
    const min =
      r.stage === 'inventory' ? 1 : r.stage === 'interpret' ? 3 : r.stage === 'investigate' ? 3 : 3;
    const candidates: { profile: Profile; reserveMicros: number }[] = [];
    for (const p of profiles) {
      const m = p.registry;
      if (
        m.enabled !== true ||
        m.exceptional !== false ||
        m.structuredOutput !== true ||
        !policy.modelIds.includes(m.id) ||
        !p.qualifiedStages.includes(r.stage) ||
        !m.validatedTasks.includes(
          r.stage === 'inventory'
            ? 'classify'
            : r.stage === 'interpret'
              ? 'interpret_drawing'
              : 'reconcile',
        ) ||
        (r.needsVision && m.vision !== true) ||
        r.priorProfileIds.includes(m.id) ||
        !p.configVersion ||
        !m.rateVersion ||
        !m.evalVersion ||
        !p.providerModel ||
        !safe(p.qualityRank, 1, 100) ||
        !Object.hasOwn(effortRank, p.effort) ||
        effortRank[p.effort] < min
      )
        continue;
      // Independent review needs a different underlying model, not just another alias/effort. Server registry binds canonical provider model IDs.
      if (
        r.stage === 'independent_review' &&
        (!r.priorProviderModels.length || r.priorProviderModels.includes(p.providerModel))
      )
        continue;
      if (
        !safe(m.maxInputTokens, 1) ||
        !safe(m.maxOutputTokens, 1) ||
        r.inputTokens > m.maxInputTokens ||
        r.outputTokens > m.maxOutputTokens ||
        !safe(m.inputMicrosPerMillion, 1, 1000000000) ||
        !safe(m.outputMicrosPerMillion, 1, 1000000000)
      )
        continue;
      const a = m.inputMicrosPerMillion * r.inputTokens,
        b = m.outputMicrosPerMillion * r.outputTokens;
      if (!safe(a) || !safe(b)) continue;
      const reserveMicros = Math.ceil(a / 1e6) + Math.ceil(b / 1e6);
      if (canReserve(policy, job, company, reserveMicros))
        candidates.push({ profile: p, reserveMicros });
    }
    // Quality-first and investigation prefer measured rank, then price. Balanced uses least cost above the task floor.
    const quality =
      r.mode === 'quality_first' || r.stage === 'investigate' || r.stage === 'independent_review';
    candidates.sort(
      (a, b) =>
        (quality ? b.profile.qualityRank - a.profile.qualityRank : 0) ||
        a.reserveMicros - b.reserveMicros ||
        a.profile.registry.id.localeCompare(b.profile.registry.id),
    );
    const best = candidates[0];
    return best
      ? { state: 'route', ...best, approval: false }
      : hold('no_qualified_affordable_profile');
  } catch {
    return hold('invalid_registry_or_budget');
  }
}
