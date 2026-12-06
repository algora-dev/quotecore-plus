/** A work product is not a new job or an approved business fact. Route useful
 * reasoning into existing private job storage; no write, credentials or ACL
 * claims here. A server adapter must recheck exact scope, versions, authority,
 * idempotency and storage entitlement before applying a proposal. */
import { type JobScope, parseScope, sameScope } from '../../intelligence/contracts/evidence';
import { digest } from '../../intelligence/policy/approval';
import {
  ensure,
  hash,
  id,
  text,
  unique,
  record,
  list,
  choice,
} from '../../intelligence/contracts/validation';
export type WorkProduct = {
  scope: JobScope;
  sourceRevision: string;
  title: string;
  body: string;
  kind: 'analysis' | 'recommendation' | 'research' | 'calculation_candidate';
  evidenceIds: string[];
  limitations: string[];
};
export function prepareWorkProduct(expected: JobScope, product: WorkProduct) {
  record(product, 'work product', [
    'scope',
    'sourceRevision',
    'title',
    'body',
    'kind',
    'evidenceIds',
    'limitations',
  ]);
  const scope = parseScope(product.scope);
  ensure(sameScope(scope, parseScope(expected)), 'work product scope');
  hash(product.sourceRevision, 'source revision');
  const title = text(product.title, 'title', 100).trim(),
    body = text(product.body, 'body', 100000).trim();
  choice(product.kind, 'kind', [
    'analysis',
    'recommendation',
    'research',
    'calculation_candidate',
  ] as const);
  list(product.evidenceIds, 'evidence', id, 100);
  unique(product.evidenceIds, (x) => x, 'evidence');
  list(product.limitations, 'limitations', (v, f) => text(v, f, 500), 20);
  // Never put unverified reasoning into pricing rows, approved memory, or a customer document.
  const canonical = {
    scope,
    sourceRevision: product.sourceRevision,
    title,
    body,
    kind: product.kind,
    evidenceIds: [...product.evidenceIds].sort(),
    limitations: [...product.limitations],
  };
  const key = digest(canonical);
  const note = `Intelligence ${product.kind.replace('_', ' ')} — not commercially verified.\nRevision: ${product.sourceRevision}\nEvidence: ${canonical.evidenceIds.join(', ') || 'none supplied'}\n${body}${product.limitations.length ? '\nLimitations: ' + product.limitations.join('; ') : ''}`;
  const target: 'intake_private_artifact' | 'quote_note' | 'quote_supporting_artifact' =
    scope.kind === 'intake'
      ? 'intake_private_artifact'
      : note.length <= 2000
        ? 'quote_note'
        : 'quote_supporting_artifact';
  return {
    ...canonical,
    key,
    target,
    note: target === 'quote_note' ? { title, body: note } : null,
    writeAuthorized: false as const,
    commerciallyVerified: false as const,
  };
}
