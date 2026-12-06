/** Review-only boundary. Scope and host come from the trusted installer, never the browser. */
import { record, hash, id, list, unique, ensure } from '../contracts/validation';
import { runUnifiedReview, type ReviewHost, type ReviewRequest } from './unified-review';
import type { JobScope } from '../contracts/evidence';
export function parseWorkstationRequest(value: unknown): ReviewRequest {
  const r = record(value, 'workstation request', ['library', 'method']);
  const result: ReviewRequest = {};
  if ('library' in r) {
    const l = record(r.library, 'library', ['context', 'choices']);
    const choices = list(
      l.choices,
      'library choices',
      (v) => {
        const x = record(v, 'library choice', [
          'requirementId',
          'libraryId',
          'itemId',
          'libraryRevision',
          'itemRevision',
        ]);
        return {
          requirementId: id(x.requirementId, 'requirement'),
          libraryId: id(x.libraryId, 'library'),
          itemId: id(x.itemId, 'item'),
          libraryRevision: id(x.libraryRevision, 'library revision'),
          itemRevision: id(x.itemRevision, 'item revision'),
        };
      },
      100,
    );
    unique(choices, (c) => c.requirementId, 'duplicate library choice');
    result.library = { context: hash(l.context, 'context'), choices };
  }
  if ('method' in r) {
    ensure(result.library, 'library decision required');
    const m = record(r.method, 'method', ['scenarioFingerprint', 'choices']);
    const choices = list(
      m.choices,
      'method choices',
      (v) => {
        const x = record(v, 'method choice', ['requirementId', 'methodId']);
        return {
          requirementId: id(x.requirementId, 'requirement'),
          methodId: id(x.methodId, 'method'),
        };
      },
      100,
    );
    unique(choices, (c) => c.requirementId, 'duplicate method choice');
    result.method = { scenarioFingerprint: hash(m.scenarioFingerprint, 'scenario'), choices };
  }
  return result;
}
/** Per-instance single-flight admission; no queue, retry, approval or write. */
export function createWorkstation(scope: JobScope, host: ReviewHost) {
  const bound = structuredClone(scope);
  let busy = false;
  return async (payload: unknown) => {
    const request = parseWorkstationRequest(payload);
    ensure(!busy, 'review already running');
    busy = true;
    try {
      return await runUnifiedReview(bound, host, request);
    } finally {
      busy = false;
    }
  };
}
