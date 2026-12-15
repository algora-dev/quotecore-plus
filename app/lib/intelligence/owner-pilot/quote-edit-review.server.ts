import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MemoryRecord } from '../contracts/memory';
import { choice, ensure, hash, integer, record } from '../contracts/validation';
import { canonicalJson, digest } from '../policy/approval';
import { isUuid } from '../../smart-assistant/v2/contracts';
import {
  businessPreferenceSlot, makeBusinessPreference, nativeQuoteStatuses, prepareBusinessMemory,
  PROFILE_PRICES_PREFIX, BUSINESS_PREFERENCE_PREFIX, type ProfileLinePricesPreference,
} from './business-memory';
import type { RuleRow } from './company-defaults';
import type { WorkspaceJob } from './native-workspace.server';
import { resolveSelectedPlanSelection } from './native-workspace-helpers';
import {
  profilePriceStatus, quotePreferenceReceipt, quoteProfileScope, type QuotePreferenceApplication,
} from './quote-preferences';

type Scope = { companyId: string; userId: string; permissionRevision: number };
type Ports = {
  client: SupabaseClient;
  authorize: () => Promise<void>;
  rules: () => Promise<RuleRow[]>;
  insert: (rule: MemoryRecord) => Promise<void>;
};
type Preference = ProfileLinePricesPreference;
export type QuoteEditReviewResult = {
  profileFamily: Preference['profileFamily'];
  quoteUpdatedAt: string;
  beforeHidden: boolean;
  currentHidden: boolean;
  status: Preference['status'];
  applied: boolean;
  reason: string | null;
  fingerprint: string | null;
} | { profileFamily: null; reason: string; fingerprint: null };

type Review = {
  view: QuoteEditReviewResult;
  proposal?: { preference: Preference; ruleId: string };
};
const unavailable = (reason: string): Review => ({
  view: { profileFamily: null, reason, fingerprint: null },
});

/** A comparison is read-only. The immutable creation binding plus this current
 * native setting are the evidence. Never infer the contents of a delivered
 * version or the identity of the person who changed the quote. */
async function compare(
  scope: Scope, job: WorkspaceJob, quoteId: string, ports: Ports,
): Promise<Review> {
  const { companyId, userId } = scope;
  const link = await ports.client.from('intelligence_native_workspaces')
    .select('job_id,company_id,user_id,quote_id,created_revision,preference_receipt,preference_snapshot')
    .eq('company_id', companyId).eq('user_id', userId).eq('job_id', job.id).eq('quote_id', quoteId)
    .maybeSingle();
  const row = link.data;
  ensure(!link.error && row && row.job_id === job.id && row.quote_id === quoteId &&
    row.company_id === companyId && row.user_id === userId, 'current linked Job Space required');
  const snapshot = row.preference_snapshot as QuotePreferenceApplication | null;
  const profile = quoteProfileScope(job.state, resolveSelectedPlanSelection(job.state));
  const beforeHidden = snapshot?.defaults?.hide_line_prices;
  if (!profile || !snapshot?.profile || typeof beforeHidden !== 'boolean' ||
      canonicalJson(profile) !== canonicalJson(snapshot.profile)) {
    return unavailable('Comparison needs the original price setting and the same identified roof covering on the primary PDF. This quote keeps its saved settings.');
  }
  const createdRevision = integer(row.created_revision, 'creation revision', 1, job.revision);
  ensure(quotePreferenceReceipt(snapshot) === row.preference_receipt, 'quote creation receipt changed');
  const { profileFamily } = profile;
  const [native, rows] = await Promise.all([
    ports.client.from('quotes')
      .select('id,company_id,created_by_user_id,trade,entry_mode,status,updated_at,hide_line_prices')
      .eq('company_id', companyId).eq('created_by_user_id', userId).eq('id', quoteId).maybeSingle(),
    ports.rules(),
  ]);
  const quote = native.data;
  ensure(!native.error && quote && quote.id === quoteId && quote.company_id === companyId &&
    quote.created_by_user_id === userId && quote.trade === 'roofing' && quote.entry_mode === 'manual' &&
    typeof quote.hide_line_prices === 'boolean' && typeof quote.updated_at === 'string' &&
    Number.isFinite(Date.parse(quote.updated_at)), 'current saved quote unavailable');
  const status = choice(quote.status, 'saved quote status', nativeQuoteStatuses);
  const quoteUpdatedAt: string = quote.updated_at;
  const currentHidden: boolean = quote.hide_line_prices;
  const applied = snapshot.linePriceRule?.profileFamily === profileFamily && beforeHidden;
  const view = { profileFamily, beforeHidden, currentHidden, quoteUpdatedAt, status, applied };
  const relevant = rows.filter(r => r.record.subject === BUSINESS_PREFERENCE_PREFIX + 'quote' ||
    r.record.subject === PROFILE_PRICES_PREFIX + profileFamily);
  const memory = prepareBusinessMemory(relevant, { companyId, userId, nowMs: Date.now() });
  const prices = profilePriceStatus(memory, profileFamily);
  const reason = beforeHidden === currentHidden ? 'Line price visibility has not changed since creation.'
    : !currentHidden ? 'Showing line prices stays on this quote. Manage any saved hiding preference in Teach.'
    : prices.conflict ? 'Resolve the conflicting quote preferences in Teach before saving a new preference.'
    : prices.explicit ? 'A saved quote preference already controls line prices. Review it in Teach.'
    : prices.current ? 'You already have a personal preference for this roof profile. Review it in Teach.'
    : null;
  if (reason || beforeHidden || !currentHidden) return { view: { ...view, reason, fingerprint: null } };
  const sourceDigest = digest({
    ...scope, jobId: job.id, jobRevision: job.revision, quoteId, createdRevision,
    receipt: row.preference_receipt, ...view,
  });
  const preference: Preference = {
    kind: 'profile-line-prices', profileFamily, trigger: 'new-intelligence-quote', consumer: 'hide_line_prices',
    beforeHidden, hideLinePrices: currentHidden, jobId: job.id, quoteId, createdRevision,
    jobRevision: job.revision, quoteUpdatedAt, status, sourceDigest,
  };
  const ruleId = businessPreferenceSlot(relevant, companyId, userId, preference, 'user');
  const fingerprint = digest({
    namespace: 'qc.reviewed-quote.line-prices.v1', scope: 'user', ruleId, preference, rules: memory.revision,
  });
  return { view: { ...view, reason: null, fingerprint }, proposal: { preference, ruleId } };
}

/** The only mutation is a single insert under the existing unique preference
 * slot. No approval writes the source job, native quote, BIP or customer data. */
export async function executeQuoteEditReview(
  scope: Scope, job: WorkspaceJob, raw: Record<string, unknown>, ports: Ports,
) {
  const approve = raw.action === 'native-quote-edit-approve';
  const body = record(raw, 'quote comparison', [
    'action', 'id', 'quoteId', 'revision', ...(approve ? ['approved', 'scope', 'fingerprint'] : []),
  ]);
  ensure((approve || body.action === 'native-quote-edit-review') && body.id === job.id &&
    body.revision === job.revision && isUuid(body.quoteId) && !job.state.archivedAt, 'current linked quote review');
  if (approve) {
    ensure(body.approved === true && body.scope === 'user', 'explicit personal approval required');
    hash(body.fingerprint, 'reviewed change fingerprint');
  }
  await ports.authorize();
  const review = await compare(scope, job, body.quoteId, ports);
  await ports.authorize();
  if (!approve) return { quoteEditReview: review.view };
  if (!review.proposal || review.view.fingerprint !== body.fingerprint)
    throw Error('The quote, source or preferences changed. Review saved quote changes again.');
  // Re-read after checking current access. A concurrent save during that
  // check must not turn an old preview into a standing preference.
  const latest = await compare(scope, job, body.quoteId, ports);
  const proposal = latest.proposal;
  if (!proposal || latest.view.fingerprint !== body.fingerprint)
    throw Error('The quote, source or preferences changed. Review saved quote changes again.');
  const rule = makeBusinessPreference(scope.companyId, scope.userId, proposal.ruleId, proposal.preference, 'user', Date.now());
  await ports.insert(rule);
  await ports.authorize();
  const saved = await ports.rules();
  const verified = saved.find(r => !r.revokedAt && r.record.id === rule.id);
  const memory = prepareBusinessMemory(saved, { ...scope, nowMs: Date.now() });
  ensure(verified && canonicalJson(verified.record) === canonicalJson(rule) &&
    profilePriceStatus(memory, proposal.preference.profileFamily).active?.ruleId === rule.id,
    'approval not verified, check Saved preferences before retrying');
  return { quoteEditApproved: true as const };
}
