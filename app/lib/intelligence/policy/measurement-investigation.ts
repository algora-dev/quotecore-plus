/** R6.5B3.6 experimental investigation sequencing. Pure, no provider dispatch,
 * reservation, persistence or approval. Trusted server must construct evidence,
 * admission and history; a model cannot provide its own authority or telemetry. */
import {
  chooseMeasurementReasoning,
  type Profile,
  type Request,
  type Stage,
} from './measurement-reasoning';
import { admit, type AuthoritySnapshot, type ActionRequest, type Spend } from './admission';
import { parsePolicy } from '../contracts/policy';
export type Evidence = {
  id: string;
  documentHash: string;
  pageIndex: number;
  revision: string;
  locator: string;
};
export type InvestigationScope = {
  revision: string;
  evidence: readonly Evidence[];
  nativeHeld: boolean;
  requiresIndependent: boolean;
  nativeFindings: readonly string[];
};
export type Attempt = {
  stage: Stage;
  profileId: string;
  providerModel: string;
  revision: string;
  outcome: 'suggested' | 'invalid' | 'failed' | 'disagrees' | 'agrees';
  evidenceIds: readonly string[];
};
export type ModelSuggestion = {
  revision: string;
  observations: {
    evidenceId: string;
    kind: 'recheck' | 'possible_fragment' | 'possible_conflict' | 'possible_omission';
    note: string;
  }[];
};
const hex = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const short = (s: unknown, max = 128): s is string =>
  typeof s === 'string' && s.trim().length > 0 && s.length <= max;
const exact = (x: unknown, keys: string[]) =>
  !!x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === keys.length &&
  keys.every((k) => Object.hasOwn(x, k));
function validScope(s: InvestigationScope) {
  return (
    short(s.revision) &&
    typeof s.nativeHeld === 'boolean' &&
    typeof s.requiresIndependent === 'boolean' &&
    Array.isArray(s.nativeFindings) &&
    s.nativeFindings.length <= 200 &&
    s.nativeFindings.every((x) => short(x, 256)) &&
    Array.isArray(s.evidence) &&
    s.evidence.length > 0 &&
    s.evidence.length <= 200 &&
    new Set(s.evidence.map((e) => e.id)).size === s.evidence.length &&
    s.evidence.every(
      (e) =>
        short(e.id) &&
        hex(e.documentHash) &&
        Number.isSafeInteger(e.pageIndex) &&
        e.pageIndex >= 0 &&
        e.revision === s.revision &&
        short(e.locator, 256),
    )
  );
}
/** Only an evidence-linked hypothesis, not a new measurement, source disposition,
 * trusted citation or instruction. Exact schema rejects extra write/approval fields. */
export function validateInvestigationSuggestion(
  raw: unknown,
  scope: InvestigationScope,
): ModelSuggestion | null {
  try {
    if (!validScope(scope) || !exact(raw, ['revision', 'observations'])) return null;
    const r = raw as ModelSuggestion;
    if (
      r.revision !== scope.revision ||
      !Array.isArray(r.observations) ||
      !r.observations.length ||
      r.observations.length > 50
    )
      return null;
    const seen = new Set<string>();
    for (const o of r.observations) {
      if (
        !exact(o, ['evidenceId', 'kind', 'note']) ||
        !scope.evidence.some((e) => e.id === o.evidenceId) ||
        !['recheck', 'possible_fragment', 'possible_conflict', 'possible_omission'].includes(
          o.kind,
        ) ||
        !short(o.note, 1000)
      )
        return null;
      const key = o.evidenceId + '\0' + o.kind;
      if (seen.has(key)) return null;
      seen.add(key);
    }
    return structuredClone(r);
  } catch {
    return null;
  }
}
export function nextMeasurementInvestigation(args: {
  policy: unknown;
  authority: AuthoritySnapshot;
  request: ActionRequest;
  scope: InvestigationScope;
  profiles: readonly Profile[];
  history: readonly Attempt[];
  job: Spend;
  company: Spend;
  elapsedMs: number;
  inputTokens: number;
  outputTokens: number;
  mode: Request['mode'];
}) {
  const hold = (reason: string) => ({ state: 'hold' as const, reason, approval: false as const });
  try {
    const { scope: s, history: h } = args,
      p = parsePolicy(args.policy);
    if (args.request.action !== 'prepare_measurements') return hold('wrong_action');
    const admission = admit(p, args.authority, args.request);
    if (!admission.allowed) return hold(admission.reason);
    if (
      !validScope(s) ||
      !Array.isArray(h) ||
      h.length > p.maxAttempts ||
      !Number.isSafeInteger(args.elapsedMs) ||
      args.elapsedMs < 0
    )
      return hold('invalid_scope_or_history');
    if (
      h.some(
        (a) =>
          a.revision !== s.revision ||
          !args.profiles.some(
            (p) =>
              p.registry.id === a.profileId &&
              p.providerModel === a.providerModel &&
              p.qualifiedStages.includes(a.stage),
          ) ||
          !['investigate', 'independent_review'].includes(a.stage) ||
          !(
            a.stage === 'investigate'
              ? ['suggested', 'invalid', 'failed']
              : ['invalid', 'failed', 'agrees', 'disagrees']
          ).includes(a.outcome) ||
          !Array.isArray(a.evidenceIds) ||
          a.evidenceIds.some((id: string) => !s.evidence.some((e) => e.id === id)) ||
          ((a.outcome === 'suggested' || a.outcome === 'agrees' || a.outcome === 'disagrees') &&
            !a.evidenceIds.length),
      ) ||
      new Set(h.map((a) => a.profileId)).size !== h.length
    )
      return hold('invalid_or_stale_history');
    // A disagreement cannot be overruled by more model agreement. Native replay
    // or authorized human investigation must supply a fresh scope/revision.
    if (h.some((a) => a.outcome === 'disagrees')) return hold('independent_disagreement');
    const primary = h.filter((a) => a.stage === 'investigate' && a.outcome === 'suggested');
    const reviews = h.filter((a) => a.stage === 'independent_review');
    if (
      reviews.some(
        (a) =>
          !primary.length ||
          primary.some((p) => p.providerModel === a.providerModel) ||
          h.indexOf(a) < h.indexOf(primary[0]),
      )
    )
      return hold('invalid_independent_history');
    if (!s.nativeHeld && !s.requiresIndependent)
      return { state: 'native_candidate' as const, approval: false as const };
    if (!s.nativeHeld && s.requiresIndependent && reviews.some((a) => a.outcome === 'agrees'))
      return { state: 'native_candidate' as const, approval: false as const };
    if (s.nativeHeld && primary.length) return hold('native_recheck_required'); // no loop that retries a successful proposal before native validation
    const stage: Stage = s.nativeHeld || !primary.length ? 'investigate' : 'independent_review';
    if (h.length >= p.maxAttempts || args.elapsedMs >= p.maxTaskMs)
      return hold('attempt_or_time_limit');
    const decision = chooseMeasurementReasoning(
      p,
      args.profiles,
      {
        stage,
        unresolved: true,
        needsVision: true,
        inputTokens: args.inputTokens,
        outputTokens: args.outputTokens,
        attempts: h.length,
        elapsedMs: args.elapsedMs,
        priorProfileIds: h.map((a) => a.profileId),
        priorProviderModels: h.map((a) => a.providerModel),
        mode: args.mode,
      },
      args.job,
      args.company,
    );
    if (decision.state !== 'route')
      return hold(decision.state === 'hold' ? decision.reason : 'unexpected_native_route');
    // Independent packet intentionally contains no primary result/history or
    // leading conclusion. Original source locators only; trusted loader supplies bytes.
    const packet = {
      revision: s.revision,
      stage,
      evidence: structuredClone(s.evidence),
      ...(stage === 'investigate' ? { findings: [...s.nativeFindings] } : {}),
    };
    return { state: 'proposed_route' as const, stage, decision, packet, approval: false as const };
  } catch {
    return hold('invalid_investigation_input');
  }
}
