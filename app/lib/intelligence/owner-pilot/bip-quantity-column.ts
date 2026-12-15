/** A private answer can prepare a proposal. Only the independently approved
 * native record is effective, through resolveQuotePreferences at creation. */
import { ensure } from '../contracts/validation';
import type { MemoryRecord } from '../contracts/memory';
import { canonicalJson, digest } from '../policy/approval';
import { interviewState } from './bip-interview';
import type { BipRow, BipState } from './bip';
import type { RuleRow } from './company-defaults';
import {
  businessPreferenceSlot, makeBusinessPreference, prepareBusinessMemory,
  type QuantityColumnPreference,
} from './business-memory';
import { quantityColumnStatus } from './quote-preferences';

export type QuantityPorts = {
  rules: () => Promise<RuleRow[]>;
  insert: (rule: MemoryRecord) => Promise<void>;
};

export function reviewQuantityColumn(row: BipRow, company: string, user: string, rules: RuleRow[]) {
  const answer = interviewState(row, company, user).entries.find(
    entry => entry.key === 'quantity-column' && entry.state === 'confirmed',
  );
  const memory = prepareBusinessMemory(rules, { companyId: company, userId: user, nowMs: Date.now() });
  const status = quantityColumnStatus(memory);
  if (!answer || status.active || status.conflict || status.personalQuoteSetting)
    return { ...status, proposal: null };
  const preference: QuantityColumnPreference = {
    kind: 'quantity-column', showQuantities: answer.value === 'Show quantities',
    trigger: 'new-intelligence-quote', consumer: 'show_quantity_column',
    answerRevision: answer.profileRevision, profileRevision: row.revision,
    sourceDigest: digest({ profile: row.id, answer }),
  };
  const ruleId = businessPreferenceSlot(rules, company, user, preference, 'user');
  const fingerprint = digest({
    namespace: 'qc.bip.quantity-column.v1', company, user, scope: 'user',
    ruleId, preference, currentRules: memory.revision,
  });
  return { ...status, proposal: { preference, ruleId, fingerprint } };
}
export type QuantityReview = ReturnType<typeof reviewQuantityColumn>;

export async function approveQuantityColumn(
  row: BipRow, company: string, user: string, fingerprint: unknown,
  ports: QuantityPorts & {
    authorize: () => Promise<void>;
    read: (id: string) => Promise<BipRow | null>;
    cas: (row: BipRow, next: BipState) => Promise<BipRow | null>;
  },
) {
  const preview = async () => reviewQuantityColumn(row, company, user, await ports.rules()).proposal;
  const proposal = await preview();
  ensure(proposal && proposal.fingerprint === fingerprint, 'quantity preference changed, refresh the interview');
  ensure(row.state.stage === 'interview' && row.state.events.length < 1000, 'interview approval capacity');
  // Reserve this exact profile revision first. An interrupted write leaves only
  // an attempt in the private audit journal, never proof of an active rule.
  const next: BipState = {
    ...row.state,
    events: [...row.state.events, {
      actor: user, at: new Date().toISOString(), action: 'interview-quantity-approval-attempt',
      target: proposal.ruleId, revision: row.revision + 1,
    }],
  };
  await ports.authorize();
  const captured = await ports.cas(row, next);
  ensure(captured && captured.id === row.id && captured.revision === row.revision + 1 &&
    canonicalJson(captured.state) === canonicalJson(next), 'quantity approval snapshot not verified');
  const current = await ports.read(row.id);
  ensure(current && current.id === row.id && current.revision === captured.revision &&
    canonicalJson(current.state) === canonicalJson(next) && (await preview())?.fingerprint === fingerprint,
    'interview or rules changed, refresh before approving');
  await ports.authorize();
  const rule = makeBusinessPreference(company, user, proposal.ruleId, proposal.preference, 'user', Date.now());
  await ports.insert(rule);
  await ports.authorize();
  const rules = await ports.rules();
  const saved = rules.find(item => !item.revokedAt && item.record.id === rule.id);
  ensure(saved && canonicalJson(saved.record) === canonicalJson(rule) &&
    reviewQuantityColumn(current, company, user, rules).active?.ruleId === rule.id,
    'personal preference readback not verified, refresh before retrying');
  return current;
}
