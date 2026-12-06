/** Server-derived historical evidence proposal; only existing company-defaults service can activate. */
import { isRoofMethod } from '../roofing/company-methods';
import { ensure, record, text, integer } from '../contracts/validation';
import { digest, canonicalJson } from '../policy/approval';
import { historicalAllowances } from './bip-learning';
import { bipId, bipFindings, type BipRow, type BipState } from './bip';
import {
  previewDefaults,
  approvedDefaults,
  type RuleRow,
  parseCompanyDefaults,
  defaultsStatus,
} from './company-defaults';
export function historicalDefaultsInput(row: BipRow, company: string, user: string, raw: unknown) {
  const r = record(raw, 'historical defaults review', ['revision', 'reason', 'confirmed']);
  ensure(
    row.id === bipId(company, user) &&
      row.state.kind === 'bip-v1' &&
      row.revision === integer(r.revision, 'profile revision', 1),
    'historical profile changed',
  );
  ensure(r.confirmed === true, 'confirm comparable jobs and current company practice');
  const f = historicalAllowances(row.state);
  ensure(f.candidatePercent !== null, 'no consistent historical candidate');
  // Private source references remain in the BIP; company record contains only an opaque digest and count.
  const evidence = f.jobs.map((j) => ({
    jobId: j.jobId,
    observations: j.observations.map((o) => ({
      id: o.id,
      documentId: o.documentId,
      sourceHash: o.sourceHash,
      location: o.location,
      physicalM2: o.physicalM2,
      materialM2: o.materialM2,
    })),
  }));
  return {
    schemaVersion: 1 as const,
    policy: { limitPercent: 1 },
    illustrativeWastePercent: f.candidatePercent,
    reason: text(r.reason, 'current company practice reason', 500).trim(),
    historicalEvidence: {
      profileRevision: row.revision,
      sampleJobs: f.comparableJobs,
      sourceDigest: digest(evidence),
    },
  };
}
export function historicalDefaultsPreview(
  row: BipRow,
  rows: readonly RuleRow[],
  company: string,
  user: string,
  raw: unknown,
  now: number,
) {
  return previewDefaults(
    rows,
    company,
    user,
    historicalDefaultsInput(row, company, user, raw),
    now,
  );
}
export function historicalDefaultsApprove(
  row: BipRow,
  rows: readonly RuleRow[],
  company: string,
  user: string,
  raw: unknown,
  proposalId: string,
  fingerprint: unknown,
  approved: unknown,
  now: number,
) {
  return approvedDefaults(
    rows,
    company,
    user,
    proposalId,
    historicalDefaultsInput(row, company, user, raw),
    fingerprint,
    approved,
    now,
  );
}

/** CAS this private receipt BEFORE the existing native rule insert. The captured evidence is an
 * immutable approval snapshot; later withdrawal does not revoke an already approved setting.
 * A receipt is only an attempt, never confirmation of a native rule write. */
export function historicalApprovalSnapshot(
  row: BipRow,
  company: string,
  user: string,
  raw: unknown,
  ruleId: string,
  fingerprint: string,
  settings: unknown,
  at: string,
): BipState {
  const expected = historicalDefaultsInput(row, company, user, raw),
    parsed = parseCompanyDefaults(settings);
  ensure(digest(expected) === digest(parsed), 'historical settings changed');
  const attempts = row.state.historicalApprovalAttempts ?? [];
  ensure(
    attempts.length < 30 && row.state.events.length < 1000,
    'historical approval audit capacity',
  );
  const observations = historicalAllowances(row.state).jobs.map((j) => ({
    jobId: j.jobId,
    observationIds: j.observations.map((o) => o.id),
  }));
  return {
    ...row.state,
    historicalApprovalAttempts: [
      ...attempts,
      {
        ruleId,
        fingerprint,
        sourceDigest: expected.historicalEvidence.sourceDigest,
        profileRevision: row.revision,
        actor: user,
        at,
        observations,
      },
    ],
    events: [
      ...row.state.events,
      { at, actor: user, action: 'historical-default-approval-attempt', target: ruleId },
    ],
  };
}

/** Host binds all ports to one authenticated account; the only company-wide output is an
 * explicitly approved native rule. The BIP snapshot CAS precedes rule insertion; on failure
 * the audit attempt remains and never implies activation. No automatic retries. */
export type HistoricalDefaultsPorts = {
  readProfile: (id: string) => Promise<BipRow | null>;
  casProfile: (row: BipRow, state: BipState) => Promise<BipRow | null>;
  readRules: () => Promise<RuleRow[]>;
  insertRule: (record: RuleRow['record']) => Promise<void>;
  authorize: () => Promise<void>;
  nativeEnabled: () => boolean;
  tablesEnabled?: () => boolean;
  workbooksEnabled?: () => boolean;
  deletionEnabled?: () => boolean;
};
export async function executeHistoricalDefaults(
  company: string,
  user: string,
  body: Record<string, unknown>,
  ports: HistoricalDefaultsPorts,
  now = Date.now(),
) {
  await ports.authorize();
  const profile = await ports.readProfile(bipId(company, user));
  ensure(profile, 'historical profile unavailable');
  ensure(
    !profile.state.jobs.some((j) =>
      j.documents.some(
        (d) => d.processing?.status === 'running' || d.deletion?.status === 'deleting',
      ),
    ),
    'historical processing or deletion in progress',
  );
  const rows = await ports.readRules();
  if (body.action === 'historical-defaults-preview')
    return {
      defaultsProposal: historicalDefaultsPreview(profile, rows, company, user, body.review, now),
    };
  ensure(body.action === 'historical-defaults-approve', 'historical approval action');
  const rule = historicalDefaultsApprove(
    profile,
    rows,
    company,
    user,
    body.review,
    text(body.proposalId, 'proposal id', 36),
    body.fingerprint,
    body.approved,
    now,
  );
  await ports.authorize();
  const next = historicalApprovalSnapshot(
    profile,
    company,
    user,
    body.review,
    rule.id,
    String(body.fingerprint),
    JSON.parse(rule.content),
    new Date(now).toISOString(),
  );
  const captured = await ports.casProfile(profile, next);
  ensure(
    captured &&
      captured.id === profile.id &&
      captured.revision === profile.revision + 1 &&
      canonicalJson(captured.state) === canonicalJson(next),
    'historical evidence changed or approval snapshot not verified',
  );
  await ports.authorize();
  await ports.insertRule(rule);
  const reread = await ports.readRules(),
    status = defaultsStatus(reread, company, user, now);
  ensure(
    !status.conflict &&
      status.active[0]?.ruleId === rule.id &&
      canonicalJson(status.active[0]) ===
        canonicalJson(
          defaultsStatus([{ record: rule, revokedAt: null }], company, user, now).active[0],
        ),
    'company defaults saved state not confirmed',
  );
  return {
    defaults: status,
    rules: reread.filter((r) => !isRoofMethod(r.record.subject)),
    bip: captured,
    findings: bipFindings(captured.state),
    bipNativeEnabled: ports.nativeEnabled(),
    bipTablesEnabled: !!ports.tablesEnabled?.(),
    bipWorkbooksEnabled: !!ports.workbooksEnabled?.(),
    bipDeletionEnabled: !!ports.deletionEnabled?.(),
  };
}
