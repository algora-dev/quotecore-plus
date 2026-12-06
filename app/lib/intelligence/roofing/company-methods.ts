/** Company-level reusable mapping, not a rate, quantity, scope approval or model prompt.
 * Existing owner rule store is authoritative; one active mapping per requirement. */
import { activeMemory, parseMemory } from '../contracts/memory';
import { ensure, record, text, hash, integer, choice } from '../contracts/validation';
import { canonicalJson, digest } from '../policy/approval';
import type { RuleRow } from '../owner-pilot/company-defaults';
import type { CostSelection } from './native-cost-contract';
const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const METHOD_PREFIX = 'qc.native.roof-method.v1.';
export const isRoofMethod = (subject: string) =>
  subject.trim().normalize('NFKC').toLowerCase().startsWith(METHOD_PREFIX);
export const methodRequirements = [
  'covering',
  'underlay',
  'insulation',
  'ridge',
  'hip',
  'valley',
  'labour',
] as const;
export type MethodRequirement = (typeof methodRequirements)[number];
export type MethodSettings = {
  schemaVersion: 1;
  requirement: MethodRequirement;
  libraryId: string;
  libraryRevision: string;
  collectionRevision: string;
  currency: string;
  applicability: string;
  source: {
    jobId: string;
    jobRevision: number;
    sourceHash: string;
    sourceFingerprint: string;
    costFingerprint: string;
  };
};
export type MethodRef = { id: string; revision: string };
export type ApprovedMethod = {
  ref: MethodRef;
  settings: MethodSettings;
  actor: string;
  atMs: number;
};
export function parseMethod(raw: unknown): MethodSettings {
  const r = record(raw, 'company roof method', [
    'schemaVersion',
    'requirement',
    'libraryId',
    'libraryRevision',
    'collectionRevision',
    'currency',
    'applicability',
    'source',
  ]);
  const s = record(r.source, 'method source', [
    'jobId',
    'jobRevision',
    'sourceHash',
    'sourceFingerprint',
    'costFingerprint',
  ]);
  ensure(
    r.schemaVersion === 1 &&
      isUuid(r.libraryId) &&
      isUuid(s.jobId) &&
      typeof r.currency === 'string' &&
      /^[A-Z]{3}$/.test(r.currency),
    'method identity, version and currency',
  );
  return {
    schemaVersion: 1,
    requirement: choice(r.requirement, 'method requirement', methodRequirements),
    libraryId: String(r.libraryId),
    libraryRevision: hash(r.libraryRevision, 'method component revision'),
    collectionRevision: hash(r.collectionRevision, 'method collection revision'),
    currency: r.currency,
    applicability: text(r.applicability, 'company method applicability and evidence', 500).trim(),
    source: {
      jobId: String(s.jobId),
      jobRevision: integer(s.jobRevision, 'method job revision', 1),
      sourceHash: hash(s.sourceHash, 'method source hash'),
      sourceFingerprint: hash(s.sourceFingerprint, 'method source fingerprint'),
      costFingerprint: hash(s.costFingerprint, 'method cost fingerprint'),
    },
  };
}
export function methodStatus(rows: readonly RuleRow[], company: string, user: string, now: number) {
  const reserved = rows.filter((r) => isRoofMethod(r.record.subject));
  const active: ApprovedMethod[] = reserved
    .filter((r) => !r.revokedAt)
    .map((r) => {
      const m = parseMemory(r.record);
      const settings = parseMethod(JSON.parse(m.content));
      ensure(
        m.scope.kind === 'company' &&
          m.scope.companyId === company &&
          m.kind === 'rule' &&
          m.subject === METHOD_PREFIX + settings.requirement &&
          activeMemory(m, { companyId: company, userId: user, nowMs: now }) &&
          m.sourceIds.includes(settings.source.jobId) &&
          m.sourceIds.includes(settings.libraryId),
        'invalid active roof method',
      );
      return {
        ref: { id: m.id, revision: digest(m) },
        settings,
        actor: m.approval!.actorId,
        atMs: m.approval!.atMs,
      };
    });
  const conflicts = methodRequirements.filter(
    (k) => active.filter((m) => m.settings.requirement === k).length > 1,
  );
  return {
    active,
    conflicts,
    revision: digest({
      company,
      records: [...reserved].sort((a, b) => a.record.id.localeCompare(b.record.id)),
    }),
  };
}
export function proposeMethod(
  rows: readonly RuleRow[],
  company: string,
  user: string,
  raw: unknown,
  now: number,
) {
  const settings = parseMethod(raw),
    status = methodStatus(rows, company, user, now);
  ensure(
    !status.active.some((m) => m.settings.requirement === settings.requirement),
    'revoke existing method for this requirement before replacement',
  );
  const h = digest({
    namespace: METHOD_PREFIX,
    company,
    requirement: settings.requirement,
    revision: digest(
      rows
        .filter((r) => r.record.subject === METHOD_PREFIX + settings.requirement)
        .sort((a, b) => a.record.id.localeCompare(b.record.id)),
    ),
  });
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
  ensure(!rows.some((r) => r.record.id === id), 'method approval slot used');
  return {
    id,
    settings,
    fingerprint: digest({ company, user, id, settings, revision: status.revision }),
  };
}
export function approveMethod(
  rows: readonly RuleRow[],
  company: string,
  user: string,
  raw: unknown,
  fingerprint: unknown,
  approved: unknown,
  now: number,
) {
  const p = proposeMethod(rows, company, user, raw, now);
  ensure(approved === true && p.fingerprint === fingerprint, 'exact method confirmation required');
  return parseMemory({
    id: p.id,
    scope: { kind: 'company', companyId: company },
    kind: 'rule',
    subject: METHOD_PREFIX + p.settings.requirement,
    content: canonicalJson(p.settings),
    sourceIds: [p.settings.source.jobId, p.settings.libraryId],
    version: 1,
    state: 'active',
    approval: { actorId: user, version: 1, atMs: now },
  });
}
export function parseMethodRef(raw: unknown): MethodRef {
  const r = record(raw, 'method reference', ['id', 'revision']);
  ensure(isUuid(r.id), 'method id');
  return { id: String(r.id), revision: hash(r.revision, 'method revision') };
}
export function resolveMethod(
  selection: CostSelection,
  status: ReturnType<typeof methodStatus>,
  collectionRevision: string,
  currency: string,
) {
  if (!selection.method) return;
  const m = status.active.find((x) => x.ref.id === selection.method!.id);
  ensure(
    m &&
      m.ref.revision === selection.method.revision &&
      !status.conflicts.includes(m.settings.requirement) &&
      m.settings.requirement === selection.requirement &&
      m.settings.libraryId === selection.libraryId &&
      m.settings.libraryRevision === selection.libraryRevision &&
      m.settings.collectionRevision === collectionRevision &&
      m.settings.currency === currency,
    'current unconflicted approved company method and native library revision',
  );
  return m;
}
