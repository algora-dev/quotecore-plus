/** A candidate entry for the EXISTING createV2Scope tools map. The real server
 * integration binds resolved scope and a fresh authorized snapshot loader.
 * No new registry or planner, no model-supplied tenant, rates or verification.
 * Do not register until these server adapters and rollout are implemented. */
import { type JobScope, parseScope } from '../../intelligence/contracts/evidence';
import { previewVerifiedEstimate, type EstimateInput } from './estimate-preview';
export function verifiedEstimateTool(
  scope: JobScope,
  ports: { guard: () => Promise<void>; load: () => Promise<EstimateInput> },
) {
  const bound = parseScope(scope);
  return {
    schema: {
      name: 'preview_verified_estimate',
      description:
        'Calculate a direct-cost preview for the currently resolved job, using authorized verified measurements and approved component mapping rules. Does not save, create or send a quote; incomplete scope or costs are not a quotation total.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
    handler: async (
      args: Record<string, unknown>,
      context: { companyId: string; signal?: AbortSignal },
    ) => {
      if (
        context.companyId !== bound.companyId ||
        context.signal?.aborted ||
        Object.keys(args).length
      )
        return {
          state: 'refused' as const,
          reason: 'invalid_or_unavailable_scope',
          writeAuthorized: false as const,
        };
      await ports.guard();
      const snapshot = await ports.load();
      if (context.signal?.aborted)
        return { state: 'refused' as const, reason: 'cancelled', writeAuthorized: false as const };
      const result = previewVerifiedEstimate(bound, snapshot);
      await ports.guard();
      if (context.signal?.aborted)
        return { state: 'refused' as const, reason: 'cancelled', writeAuthorized: false as const };
      return result;
    },
  };
}
