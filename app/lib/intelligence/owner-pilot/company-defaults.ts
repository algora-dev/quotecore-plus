/** B391b: typed, explicitly approved native defaults, stored in existing isolated
 * rule records. Not historical learning, not AI instructions, no commercial rates. */
import { activeMemory, parseMemory, type MemoryRecord } from '../contracts/memory';
import { record, ensure, finite, text, hash, integer } from '../contracts/validation';
import { digest, canonicalJson } from '../policy/approval';
import { parseRescanPolicy, type RescanPolicy } from '../quantities/rescan-math';
import { makeRule, type State } from './core';
export const DEFAULTS_SUBJECT = 'qc.native.roof-defaults.v1';
export const isNativeDefaults = (subject: string) =>
  subject.trim().normalize('NFKC').toLowerCase() === DEFAULTS_SUBJECT;
export type CompanyDefaults = {
  schemaVersion: 1;
  policy: RescanPolicy;
  illustrativeWastePercent: number;
  reason: string;
  historicalEvidence?: { profileRevision: number; sampleJobs: number; sourceDigest: string };
};
export type DefaultsOrigin = {
  ruleId: string;
  actorId: string;
  approvedAtMs: number;
  settings: CompanyDefaults;
};
export type RuleRow = { record: MemoryRecord; revokedAt: string | null };
export function parseCompanyDefaults(raw: unknown): CompanyDefaults {
  const r = record(raw, 'roof defaults', [
    'schemaVersion',
    'policy',
    'illustrativeWastePercent',
    'reason',
    'historicalEvidence',
  ]);
  ensure(r.schemaVersion === 1 && r.policy !== undefined, 'roof defaults version and policy');
  const h =
    r.historicalEvidence === undefined
      ? undefined
      : record(r.historicalEvidence, 'historical provenance', [
          'profileRevision',
          'sampleJobs',
          'sourceDigest',
        ]);
  return {
    schemaVersion: 1,
    ...(h
      ? {
          historicalEvidence: {
            profileRevision: integer(h.profileRevision, 'profile revision', 1),
            sampleJobs: integer(h.sampleJobs, 'sample jobs', 3, 30),
            sourceDigest: hash(h.sourceDigest, 'source digest'),
          },
        }
      : {}),
    policy: parseRescanPolicy(r.policy),
    illustrativeWastePercent: finite(r.illustrativeWastePercent, 'illustrative waste', 0, 100),
    reason: text(r.reason, 'company defaults reason', 500).trim(),
  };
}
export function defaultsStatus(
  rows: readonly RuleRow[],
  companyId: string,
  userId: string,
  nowMs: number,
) {
  const reserved = rows.filter(
    (x) => x.record.scope.kind === 'company' && isNativeDefaults(x.record.subject),
  );
  const active = reserved
    .filter((x) => !x.revokedAt)
    .map((x) => {
      const m = parseMemory(x.record);
      ensure(
        m.subject === DEFAULTS_SUBJECT &&
          m.scope.kind === 'company' &&
          m.scope.companyId === companyId &&
          m.kind === 'rule' &&
          activeMemory(m, { companyId, userId, nowMs }),
        'invalid active native defaults',
      );
      return {
        ruleId: m.id,
        actorId: m.approval!.actorId,
        approvedAtMs: m.approval!.atMs,
        settings: parseCompanyDefaults(JSON.parse(m.content)),
      };
    });
  return {
    active,
    conflict: active.length > 1,
    revision: digest({
      companyId,
      records: [...reserved].sort((a, b) => a.record.id.localeCompare(b.record.id)),
    }),
  };
}
// One deterministic primary-key slot for each company knowledge revision. Two
// concurrent owners approving different settings against the same empty state
// race on the existing DB primary key, not on a process-local lock.
export function previewDefaults(
  rows: readonly RuleRow[],
  companyId: string,
  userId: string,
  raw: unknown,
  nowMs: number,
) {
  const status = defaultsStatus(rows, companyId, userId, nowMs);
  ensure(status.active.length === 0, 'revoke active company defaults before replacing');
  const h = digest({ namespace: DEFAULTS_SUBJECT, companyId, revision: status.revision });
  const proposalId = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
  ensure(!rows.some((x) => x.record.id === proposalId), 'proposal already used');
  const settings = parseCompanyDefaults(raw);
  return {
    id: proposalId,
    settings,
    fingerprint: digest({ companyId, userId, proposalId, revision: status.revision, settings }),
  };
}
export function approvedDefaults(
  rows: readonly RuleRow[],
  companyId: string,
  userId: string,
  proposalId: string,
  raw: unknown,
  fingerprint: unknown,
  approved: unknown,
  nowMs: number,
) {
  const p = previewDefaults(rows, companyId, userId, raw, nowMs);
  ensure(
    approved === true && p.id === proposalId && p.fingerprint === fingerprint,
    'company defaults changed or approval missing',
  );
  return makeRule(
    companyId,
    userId,
    p.id,
    DEFAULTS_SUBJECT,
    canonicalJson(p.settings),
    'company',
    nowMs,
  );
}
export function applyCompanyDefaults(
  state: State,
  rows: readonly RuleRow[],
  companyId: string,
  userId: string,
  nowMs: number,
): State {
  const status = defaultsStatus(rows, companyId, userId, nowMs);
  ensure(!status.conflict, 'conflicting company defaults; revoke conflicts before creating a job');
  const origin = status.active[0];
  if (!origin) return state;
  return {
    ...state,
    policy: origin.settings.policy,
    waste: origin.settings.illustrativeWastePercent,
    roofDefaultsOrigin: origin,
  };
}
