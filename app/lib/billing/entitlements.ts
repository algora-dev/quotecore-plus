/**
 * Subscription entitlements: the only API the rest of the app should use to
 * answer "is this company allowed to do X today?".
 *
 * Loads in one cached DB read per request via React `cache()`. Wraps the
 * four SQL functions added by the 2026-05-15 subscription tiers migration:
 *
 *   - public.company_effective_plan_code(uuid)   -> text
 *   - public.company_effective_plan_active(uuid) -> boolean
 *   - public.company_has_feature(uuid, text)     -> boolean
 *   - public.create_quote_atomic(uuid, uuid, jsonb) -> uuid (in quote-actions, not here)
 *
 * Public surface:
 *   loadCompanyEntitlements(companyId)   -> full snapshot for UI/SSR rendering
 *   requireFeature(companyId, feature)   -> throws FeatureGatedError on miss
 *   requireActiveSubscription(companyId) -> throws SubscriptionInactiveError on suspended/canceled
 *   assertCanSendMessage(companyId, mode) -> covers manual + scheduled_dispatch
 *   assertCanUseStorage(companyId, additionalBytes) -> throws StorageQuotaExceededError
 *
 * Why not put these checks in the JWT or session: plan_code and status can
 * change mid-session (Stripe webhook, admin override, dunning cron). A JWT
 * claim would go stale instantly. Single cached DB read per request is the
 * right tradeoff.
 */

import 'server-only';
import { cache } from 'react';

import { createAdminClient } from '@/app/lib/supabase/admin';
import { customAccess, parsePurchasedLimits, ZERO_LIMITS, type AccessSnapshot } from './custom/contracts';
import { resolveBillingType } from './company-type';
import { readComponentCapacity } from './component-capacity';
import { loadCustomUsage } from './custom/usage/store';
import { customScope } from './custom/environment';
import {
  FEATURE_MIN_PLAN,
  isFeature,
  type Feature,
} from './features';
import {
  AttachmentLimitReachedError,
  CatalogLimitReachedError,
  ComponentLimitReachedError,
  FeatureGatedError,
  FlashingLimitReachedError,
  InvoiceLimitReachedError,
  OrderLimitReachedError,
  StorageQuotaExceededError,
  SubscriptionInactiveError,
} from './errors';

/**
 * Subscription lifecycle states. The shape matches the CHECK constraint on
 * `companies.subscription_status` added by the 2026-05-15 migration. Keep
 * synced.
 */
export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'grace'
  | 'pending_data_purge'
  | 'disputed'
  | 'cancellation_pending'
  | 'suspended'
  | 'canceled';

/**
 * Full entitlement snapshot for a company. Cached per request.
 */
export interface CompanyEntitlements {
  companyId: string;

  /**
   * Billing path discriminator: 'legacy' (plan_code + subscription_plans)
   * or 'custom_setup' (V5 calculator multi-item subscription, caps read from
   * the company_custom_billing snapshot).
   */
  billingModel: 'legacy' | 'custom_setup';
  /** Custom paid-period status. Missing/invalid billing data never falls back to a richer plan. */
  customAccessStatus: string | null;
  assistantTasksLimit: number | null;
  /** Accepted customer tasks in the current paid period. Legacy stays null. */
  assistantTasksUsed: number | null;
  /** Custom periods use Stripe anniversaries; legacy retains its existing calendar. */
  usagePeriodStart: string | null;
  usagePeriodEnd: string | null;
  storagePendingBytes: number;
  customTools: { roofScan: boolean; offcuts: boolean; smartAssistant: boolean } | null;

  /**
   * What Stripe says the company is paying for. NEVER overwritten by payment
   * failures; only changes on explicit plan switch or admin override. The
   * SQL "effective plan" functions compute the actually-allowed plan from
   * this PLUS subscription_status PLUS comp_until.
   */
  purchasedPlanCode: string;

  /**
   * What the company can actually use today. Collapses to "starter" while
   * the account is in grace / pending_data_purge / cancellation_pending /
   * trial-expired-without-sub. Equals purchasedPlanCode when healthy.
   */
  effectivePlanCode: string;

  subscriptionStatus: SubscriptionStatus;

  /**
   * True if the account is allowed to interact at all (read AND write paths).
   * False ONLY for suspended/canceled. Note: grace/pending_data_purge/
   * cancellation_pending are STILL active here - the user has read access
   * and can pay to recover. Feature gates handle the per-mutation refusal.
   */
  isActive: boolean;

  /**
   * Numeric caps from the effective plan. Storage limit is plan.storage_limit_bytes
   * + companies.storage_topup_bytes (top-up SKU is phase 2).
   */
  monthlyQuoteLimit: number;
  /**
   * Custom: every created quote, including drafts, in the purchased paid period.
   * Legacy: the existing calendar-month/status-transition counter is preserved.
   */
  monthlyQuoteUsed: number;
  /**
   * Lifetime cap on active component_library rows. NULL = unlimited.
   */
  componentLimit: number | null;
  componentCount: number;
  /**
   * Lifetime cap on flashing_library rows. NULL = unlimited.
   */
  flashingLimit: number | null;
  flashingCount: number;
  /**
   * Active-catalog cap. NULL = unlimited. Archived catalogs excluded from count.
   */
  catalogLimit: number | null;
  catalogCount: number;
  /**
   * Active (non-archived) company-attachment cap. NULL = unlimited.
   */
  attachmentLimit: number | null;
  attachmentCount: number;
  /**
   * Per-calendar-month invoice cap. NULL = unlimited. invoiceCount is the
   * number created so far this UTC month (cancelled excluded).
   */
  invoiceLimit: number | null;
  invoiceCount: number;
  /**
   * Per-calendar-month material-order cap. NULL = unlimited. orderCount is
   * the number created so far this UTC month.
   */
  orderLimit: number | null;
  orderCount: number;
  /**
   * Per-calendar-month AI assistant token budget. NULL = unlimited. Read by
   * costGuard per effective plan.
   */
  monthlyAiTokens: number | null;
  /**
   * AI Assist points: per-plan limit for the AI Takeoff feature.
   * NULL = blocked (plan doesn't include AI Assist).
   */
  aiAssistPointsLimit: number | null;
  /** AI Assist points used so far in the current billing period. */
  aiAssistPointsUsed: number;
  /** AI Assist points remaining (limit - used). 0 if blocked or exhausted. */
  aiAssistPointsRemaining: number;
  /** True when the plan doesn't include AI Assist at all (NULL limit). */
  aiAssistBlocked: boolean;
  /** Tier 3 Intelligence monthly jobs allowance (0 = not enabled on plan). */
  intelligenceJobsLimit: number;
  /** Tier 3 Intelligence jobs credited in the current UTC month. */
  intelligenceJobsUsed: number;
  storageLimitBytes: number;
  storageUsedBytes: number;
  storageTopupBytes: number;
  /**
   * True when storage_used_bytes exceeds the effective limit (plan + topup).
   * The company is "red": all FILE uploads are blocked (catalog/attachment/
   * quote files/logos) until they free space or upgrade. Non-file actions
   * (quotes, components, drawings) are governed by their own quotas and are
   * NOT affected. Set by Shaun's option-3 catalog-import policy + general
   * over-quota state. storageLimitBytes already includes topup.
   */
  isOverStorage: boolean;
  includedSeats: number;

  /**
   * One boolean per gated feature, computed from the effective plan.
   */
  features: Record<Feature, boolean>;

  /**
   * Timestamps the UI needs for banners / countdowns. Nullable when not set
   * (e.g. trial_ends_at, a legacy DB column, is null for most customers).
   */
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  firstPaymentFailureAt: string | null;
  compUntil: string | null;

  /**
   * True when an admin has manually paused the company. Access is fully
   * locked (read AND write). Separate from subscription_status / dunning.
   */
  adminPaused: boolean;

  /**
   * Plan code an admin has assigned as an override. Active when non-null
   * AND adminOverrideUntil > now(). The effective-plan SQL function
   * returns this over plan_code when active.
   */
  adminOverridePlanCode: string | null;

  /**
   * When the admin override expires. Nullable; the SQL function checks
   * admin_override_until > now().
   */
  adminOverrideUntil: string | null;
}

/**
 * Internal: row shape we read out of the `companies` + `subscription_plans`
 * join. Kept narrow so unrelated column drift doesn't churn this file.
 */
interface EntitlementRowRaw {
  billing_model: 'legacy' | 'custom_setup';
  stripe_mode: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  plan_code: string;
  subscription_status: string;
  trial_ends_at: string | null;
  current_period_end: string | null;
  first_payment_failure_at: string | null;
  comp_until: string | null;
  storage_used_bytes: number;
  storage_topup_bytes: number;
  seat_count: number;
  admin_paused: boolean;
  admin_override_plan_code: string | null;
  admin_override_until: string | null;
}

interface PlanRowRaw {
  code: string;
  monthly_quote_limit: number;
  storage_limit_bytes: number;
  included_seats: number;
  flashing_limit: number | null;
  catalog_limit: number | null;
  attachment_limit: number | null;
  monthly_invoice_limit: number | null;
  monthly_material_order_limit: number | null;
  monthly_ai_tokens: number | null;
  ai_assist_points_limit: number | null;
  feat_digital_takeoff: boolean;
  feat_flashings: boolean;
  feat_material_orders: boolean;
  feat_followups: boolean;
  feat_email_send: boolean;
  feat_activity_card: boolean;
  feat_catalogs: boolean;
  feat_attachment_library: boolean;
  feat_invoices: boolean;
  feat_message_center: boolean;
}

/** A purchased record is not an access grant without its authoritative company linkage. */
interface CustomSnapshotRow extends AccessSnapshot { monthly_cents: number }

/**
 * Load a company's full entitlement snapshot. Single DB round-trip (one
 * companies row + one subscription_plans row + three function calls bundled
 * into one query via SELECT FROM functions). Cached per request via React
 * `cache()` so multiple consumers in the same render share the result.
 *
 * Uses the admin (service-role) client so it works from anywhere - public
 * accept-token pages, webhooks, cron, server actions. Company authorisation
 * is the caller's responsibility; pass the right companyId.
 */
export const loadCompanyEntitlements = cache(
  async (companyId: string): Promise<CompanyEntitlements> => {
    const admin = createAdminClient();

    // Pull the companies row + the effective-plan results in one go via a
    // raw SQL select. We can't use the `.from()` builder for the function
    // calls cleanly, so we use admin.rpc for each then merge - three small
    // calls is fine since the helpers are STABLE and the company row pulls
    // the rest in a single select.
    const periodStart = new Date(Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      1,
    )).toISOString().slice(0, 10); // YYYY-MM-DD

    // Free Workspace grants roll monthly (2026-11-02): refresh before the
    // snapshot read so access gating and quota displays never see a stale
    // period. No-op for non-admin-free companies. Loose cast: the fn is
    // SQL-side only (not in generated types). try/catch (not .catch) so
    // test doubles without promise results stay happy.
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (admin as unknown as { rpc(fn: string, args?: unknown): Promise<unknown> })
        .rpc('qcp_admin_free_period_refresh', { p_company_id: companyId });
    } catch { /* best-effort refresh */ }

    const [
      companyResult,
      effCodeResult,
      effActiveResult,
      compCountResult,
      flashCountResult,
      catalogCountResult,
      attachmentCountResult,
      invoiceCountResult,
      orderCountResult,
      usageResult,
      aiPointsResult,
      customResult,
      intelUsageResult,
    ] = await Promise.all([
      // billing_model is not yet in the supplied generated DB types.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any)
        .from('companies')
        .select(
          'billing_model, stripe_mode, stripe_customer_id, stripe_subscription_id, plan_code, subscription_status, trial_ends_at, current_period_end, first_payment_failure_at, comp_until, storage_used_bytes, storage_topup_bytes, seat_count, admin_paused, admin_override_plan_code, admin_override_until',
        )
        .eq('id', companyId)
        .limit(1)
        .maybeSingle(),
      admin.rpc('company_effective_plan_code', { p_company_id: companyId }),
      admin.rpc('company_effective_plan_active', { p_company_id: companyId }),
      admin.rpc('company_component_count', { p_company_id: companyId }),
      admin.rpc('company_flashing_count',  { p_company_id: companyId }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any).rpc('company_catalog_count', { p_company_id: companyId }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any).rpc('company_attachment_count', { p_company_id: companyId }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any).rpc('company_invoice_count', { p_company_id: companyId }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any).rpc('company_order_count', { p_company_id: companyId }),
      admin
        .from('company_quote_usage')
        .select('quotes_created')
        .eq('company_id', companyId)
        .eq('period_start', periodStart)
        .maybeSingle(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any).rpc('get_ai_assist_points_status', { p_company_id: companyId }),
      // Custom-setup (V5) snapshot (service-role table, not in generated types).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any)
        .from('company_custom_billing')
        .select('stripe_account_id, stripe_mode, stripe_subscription_id, stripe_customer_id, purchased_entitlements, provider_status, monthly_cents, period_start, period_end')
        .eq('company_id', companyId)
        .maybeSingle(),
      // Tier 3 Intelligence monthly job usage (additive table, fail-safe read).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any)
        .from('intelligence_job_usage')
        .select('jobs_used, jobs_limit')
        .eq('company_id', companyId)
        .eq('period_start', periodStart)
        .maybeSingle()
        .then(
          (res: { data?: { jobs_used?: number; jobs_limit?: number } | null }) => res?.data ?? null,
          () => null,
        ),
    ]);

    if (companyResult.error) {
      throw new Error(`Failed to load company entitlements: ${companyResult.error.message}`);
    }
    if (!companyResult.data) {
      throw new Error(`Company ${companyId} not found while loading entitlements.`);
    }

    const company = companyResult.data as EntitlementRowRaw;
    const customSnap = (customResult?.data ?? null) as CustomSnapshotRow | null;
    if (company.billing_model === 'custom_setup' && customResult.error) {
      throw new Error(`Custom billing snapshot could not be loaded: ${customResult.error.message}`);
    }
    // Admin-granted setups (no Stripe linkage) must not depend on the custom
    // billing environment, deliberately held off production until the Stripe
    // live-switch (Roofline incident 2026-10-17): customAccess resolves them
    // from the granted snapshot and usage reconciliation is skipped.
    // Type decided by the single resolver (company-type.ts).
    const isAdminGrant = (await resolveBillingType(companyId)).kind === 'custom_admin_granted';
    const access = company.billing_model === 'custom_setup'
      ? customAccess({ ...company, admin_override_plan_code: null, admin_override_until: null, comp_until: null }, customSnap, isAdminGrant ? null : customScope())
      : { source: 'legacy' as const, limits: null, available: true, reason: 'legacy' };
    // Legacy admin overrides remain unchanged. A legacy override must not
    // silently turn purchased custom allowances into the pro_plus limits.
    const paidUsage = company.billing_model === 'custom_setup' && !isAdminGrant ? await loadCustomUsage(companyId) : null;
    if (paidUsage && customSnap && (Date.parse(paidUsage.periodStart) !== Date.parse(customSnap.period_start)
      || Date.parse(paidUsage.periodEnd) !== Date.parse(customSnap.period_end)
      || paidUsage.subscriptionId !== customSnap.stripe_subscription_id)) {
      throw new Error('Billing period changed during the request. Refresh to load the current usage.');
    }
    // During the bounded failed-renewal window, qcp_usage_context confirms that
    // the previous paid grant is still the authoritative grant. customAccess()
    // intentionally treats an expired timestamp as unavailable on its own, so
    // use the verified snapshot limits only when the DB read explicitly marks
    // paymentGrace. This does not create a new period or reset any counters.
    const paymentGraceLimits = company.billing_model === 'custom_setup' && paidUsage?.available && paidUsage.paymentGrace && customSnap
      ? parsePurchasedLimits(customSnap.purchased_entitlements) : null;
    const customRestricted = company.billing_model === 'custom_setup'
      && ((!access.available && !paymentGraceLimits) || (!isAdminGrant && !paidUsage?.available) || company.admin_paused);
    const customEnt = company.billing_model === 'custom_setup'
      ? (customRestricted ? { ...ZERO_LIMITS } : (paymentGraceLimits ?? access.limits)) : null;
    // Admin-granted setups have no usage-registry linkage by design (usage
    // metering deferred until the Stripe live-switch, 2026-10-17): count
    // admitted assistant runs in the paid period directly so the billing
    // meter reflects real usage against the granted allowance.
    let adminGrantAssistantUsed: number | null = null;
    if (isAdminGrant && !customRestricted && customSnap) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { count } = await (admin as any).from('smart_assistant_runs')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .gte('started_at', customSnap.period_start);
      adminGrantAssistantUsed = typeof count === 'number' ? count : 0;
    }
    if (effCodeResult.error || effActiveResult.error) {
      throw new Error('Effective billing access could not be verified.');
    }
    const effectivePlanCode = (effCodeResult.data as string | null) ?? 'starter';
    const isActive = (effActiveResult.data as boolean | null) ?? false;

    // Now resolve the effective plan row so we can read its feature flags
    // and numeric caps.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: planRowData, error: planErr } = await (admin as any)
      .from('subscription_plans')
      .select(
        'code, monthly_quote_limit, storage_limit_bytes, included_seats, flashing_limit, catalog_limit, attachment_limit, monthly_invoice_limit, monthly_material_order_limit, monthly_ai_tokens, ai_assist_points_limit, feat_digital_takeoff, feat_flashings, feat_material_orders, feat_followups, feat_email_send, feat_activity_card, feat_catalogs, feat_attachment_library, feat_invoices, feat_message_center',
      )
      .eq('code', effectivePlanCode)
      .limit(1)
      .maybeSingle();

    if (planErr) {
      throw new Error(`Failed to load plan row "${effectivePlanCode}": ${planErr.message}`);
    }
    if (!planRowData) {
      throw new Error(
        `Plan "${effectivePlanCode}" missing from subscription_plans. Seed migration may not be applied.`,
      );
    }

    const plan = planRowData as PlanRowRaw;

    // Legacy plan limits are retired. Custom capacity is read from the same
    // authority as the insert trigger; the legacy count RPC remains useful for onboarding.
    const capacity = company.billing_model === 'custom_setup' && !customResult.error && customSnap
      ? await readComponentCapacity(admin as unknown as Parameters<typeof readComponentCapacity>[0], companyId) : null;
    const componentCount = capacity?.used ?? (compCountResult.data as number | null) ?? 0;
    const componentLimit = capacity?.limit ?? null;

    const intelRow = intelUsageResult as { jobs_used?: number; jobs_limit?: number } | null;
    const pilotFallbackLimit =
      process.env.QC_INTELLIGENCE_OWNER_PILOT === 'true' &&
      process.env.QC_INTELLIGENCE_OWNER_COMPANY === companyId
        ? Math.max(1, Number(process.env.QC_INTELLIGENCE_MONTHLY_LIMIT ?? '50') || 50)
        : 0;
    const intelligenceJobsLimit = Math.max(Number(intelRow?.jobs_limit ?? 0), pilotFallbackLimit);
    const intelligenceJobsUsed = Math.max(0, Number(intelRow?.jobs_used ?? 0));

    return {
      companyId,
      billingModel: company.billing_model,
      customAccessStatus: company.billing_model === 'custom_setup' ? (customRestricted ? paidUsage?.reason ?? access.reason : 'paid_period') : null,
      assistantTasksLimit: customEnt ? customEnt.assistantTasks : null,
      assistantTasksUsed: paidUsage?.assistantTasksUsed ?? adminGrantAssistantUsed,
      usagePeriodStart: paidUsage?.periodStart ?? periodStart,
      usagePeriodEnd: paidUsage?.periodEnd ?? null,
      storagePendingBytes: paidUsage?.storagePendingBytes ?? 0,
      customTools: customEnt ? { roofScan: customEnt.scanTokens > 0, offcuts: customEnt.offcuts, smartAssistant: customEnt.assistantTasks > 0 } : null,
      purchasedPlanCode: company.plan_code,
      effectivePlanCode,
      subscriptionStatus: company.subscription_status as SubscriptionStatus,
      isActive,
      monthlyQuoteLimit: customEnt ? customEnt.quotes : plan.monthly_quote_limit,
      monthlyQuoteUsed: paidUsage?.quotesUsed ?? (usageResult.data?.quotes_created as number | undefined) ?? 0,
      // Smart Components use the custom total-row limit only; other slot quotas retain their existing rules.
      componentLimit,
      componentCount: componentCount,
      flashingLimit:  customEnt ? null : plan.flashing_limit,
      flashingCount:  (flashCountResult.data as number | null) ?? 0,
      catalogLimit:   customEnt ? null : plan.catalog_limit,
      catalogCount:   (catalogCountResult.data as number | null) ?? 0,
      attachmentLimit: customEnt ? null : plan.attachment_limit,
      attachmentCount: (attachmentCountResult.data as number | null) ?? 0,
      invoiceLimit: customEnt ? null : plan.monthly_invoice_limit,
      invoiceCount: (invoiceCountResult.data as number | null) ?? 0,
      orderLimit: customEnt ? null : plan.monthly_material_order_limit,
      orderCount: (orderCountResult.data as number | null) ?? 0,
      monthlyAiTokens: plan.monthly_ai_tokens,
      aiAssistPointsLimit: customEnt ? (customEnt.scanTokens || null) : plan.ai_assist_points_limit,
      aiAssistPointsUsed: paidUsage?.scanTokensUsed ?? ((aiPointsResult?.data as { used?: number }[] | null)?.[0]?.used) ?? 0,
      aiAssistPointsRemaining: customEnt
        ? Math.max(0, customEnt.scanTokens - (paidUsage?.scanTokensUsed ?? 0))
        : ((aiPointsResult?.data as { remaining?: number }[] | null)?.[0]?.remaining) ?? 0,
      aiAssistBlocked: customEnt ? (customRestricted || customEnt.scanTokens === 0) : ((aiPointsResult?.data as { is_blocked?: boolean }[] | null)?.[0]?.is_blocked) ?? true,
      intelligenceJobsLimit,
      intelligenceJobsUsed,
      storageLimitBytes: (customEnt ? customEnt.storageBytes : plan.storage_limit_bytes) + company.storage_topup_bytes,
      storageUsedBytes: paidUsage?.storageUsedBytes ?? company.storage_used_bytes,
      storageTopupBytes: company.storage_topup_bytes,
      isOverStorage:
        (paidUsage?.storageUsedBytes ?? company.storage_used_bytes) > (customEnt ? customEnt.storageBytes : plan.storage_limit_bytes) + company.storage_topup_bytes,
      includedSeats: Math.max(plan.included_seats, company.seat_count),
      features: {
        digital_takeoff: customEnt ? customEnt.digitalTakeoff : plan.feat_digital_takeoff,
        flashings: !customRestricted && plan.feat_flashings,
        material_orders: !customRestricted && plan.feat_material_orders,
        followups: !customRestricted && plan.feat_followups,
        email_send: !customRestricted && plan.feat_email_send,
        activity_card: !customRestricted && plan.feat_activity_card,
        catalogs: !customRestricted && plan.feat_catalogs,
        attachment_library: !customRestricted && plan.feat_attachment_library,
        invoices: !customRestricted && plan.feat_invoices,
        message_center: !customRestricted && plan.feat_message_center,
      },
      trialEndsAt: company.trial_ends_at,
      currentPeriodEnd: company.billing_model === 'custom_setup' && customSnap ? customSnap.period_end : company.current_period_end,
      // grace_ends_at is computed from first_payment_failure_at + 24 days on
      // read (not stored separately on the row). The dunning cron is the
      // source of truth for advancing status; this column lets the UI render
      // a countdown.
      graceEndsAt: null,
      firstPaymentFailureAt: company.first_payment_failure_at,
      compUntil: company.comp_until,
      adminPaused: company.admin_paused,
      adminOverridePlanCode: company.admin_override_plan_code,
      adminOverrideUntil: company.admin_override_until,
    };
  },
);

/**
 * Require that the company's effective plan includes a given feature.
 * Throws FeatureGatedError if not.
 *
 * Use as the second line of any server action that performs a gated
 * mutation:
 *
 *   const profile = await requireCompanyContext();
 *   await requireFeature(profile.company_id, 'material_orders');
 *
 * For numeric limits (quotes/month, storage bytes) DO NOT call this -
 * those are enforced at the DB layer via `create_quote_atomic` and the
 * upload finaliser respectively.
 */
export async function requireFeature(
  companyId: string,
  feature: Feature,
): Promise<void> {
  if (!isFeature(feature)) {
    throw new Error(`requireFeature called with unknown feature "${feature}".`);
  }
  const ent = await loadCompanyEntitlements(companyId);
  if (!ent.isActive) {
    throw new SubscriptionInactiveError(ent.subscriptionStatus);
  }
  if (!ent.features[feature]) {
    throw new FeatureGatedError({
      feature,
      currentPlan: ent.effectivePlanCode,
      requiredPlan: FEATURE_MIN_PLAN[feature],
    });
  }
}

/**
 * Require that the subscription is in a state that allows mutations at all.
 * False ONLY for `suspended` / `canceled`. Useful as a coarse precheck on
 * actions that don't fit a specific feature flag (e.g. updating the company
 * profile).
 */
export async function requireActiveSubscription(companyId: string): Promise<void> {
  const ent = await loadCompanyEntitlements(companyId);
  if (!ent.isActive) {
    throw new SubscriptionInactiveError(ent.subscriptionStatus);
  }
}

/**
 * Message send gate. Covers manual user-initiated sends AND the scheduled
 * dispatch cron path (H-04). The `mode` argument distinguishes them only
 * for logging; both require `feat_email_send`.
 *
 * The scheduled dispatch caller MUST gate AT FIRE TIME (not just at
 * scheduling time) so a Pro user who downgrades before their queued
 * follow-up fires doesn't get free email sends.
 */
export async function assertCanSendMessage(
  companyId: string,
  mode: 'manual' | 'scheduled_dispatch',
): Promise<void> {
  // Suppress unused-arg lint; `mode` is preserved for future per-mode rules
  // (e.g. "manual ok but scheduled denied on past_due") and for log lines.
  void mode;
  await requireFeature(companyId, 'email_send');
}

/**
 * Storage quota gate. Reads the cached entitlements snapshot and refuses
 * the upload if the new bytes would push the company over its effective
 * limit (plan limit + topup).
 *
 * This is the source of truth for storage gating. The legacy
 * `checkStorageQuota()` helper in storage-actions.ts will continue to work
 * for backward compatibility, but new code should use this so we get the
 * effective-limit math right (plan + topup, not just the column value).
 *
 * The upload finaliser pattern: call this AFTER the upload but BEFORE
 * inserting the metadata row, so we have the actual storage.objects.size
 * to assert against. If it throws, delete the just-uploaded object.
 */
export async function assertCanUseStorage(
  companyId: string,
  additionalBytes: number,
): Promise<void> {
  if (!Number.isSafeInteger(additionalBytes) || additionalBytes < 0) {
    throw new Error('assertCanUseStorage requires a non-negative integer byte count');
  }
  const ent = await loadCompanyEntitlements(companyId);
  if (!ent.isActive) {
    throw new SubscriptionInactiveError(ent.subscriptionStatus);
  }
  if (ent.storageUsedBytes + additionalBytes > ent.storageLimitBytes) {
    throw new StorageQuotaExceededError({
      usedBytes: ent.storageUsedBytes,
      limitBytes: ent.storageLimitBytes,
      attemptedBytes: additionalBytes,
    });
  }
}

/**
 * Convenience: returns a serialisable subset of the entitlements snapshot
 * suitable for shipping to a client component (e.g. an upgrade banner).
 * Strips nothing sensitive but flattens the shape and is JSON-safe.
 */
export async function entitlementsForClient(
  companyId: string,
): Promise<{
  effectivePlanCode: string;
  subscriptionStatus: SubscriptionStatus;
  isActive: boolean;
  features: Record<Feature, boolean>;
  monthlyQuoteLimit: number;
  monthlyQuoteUsed: number;
  componentLimit: number | null;
  componentCount: number;
  flashingLimit: number | null;
  flashingCount: number;
  catalogLimit: number | null;
  catalogCount: number;
  invoiceLimit: number | null;
  invoiceCount: number;
  orderLimit: number | null;
  orderCount: number;
  monthlyAiTokens: number | null;
  aiAssistPointsLimit: number | null;
  aiAssistPointsUsed: number;
  aiAssistPointsRemaining: number;
  aiAssistBlocked: boolean;
  storageUsedBytes: number;
  storageLimitBytes: number;
  isOverStorage: boolean;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  firstPaymentFailureAt: string | null;
  compUntil: string | null;
  adminPaused: boolean;
  adminOverridePlanCode: string | null;
  adminOverrideUntil: string | null;
}> {
  const ent = await loadCompanyEntitlements(companyId);
  return {
    effectivePlanCode: ent.effectivePlanCode,
    subscriptionStatus: ent.subscriptionStatus,
    isActive: ent.isActive,
    features: ent.features,
    monthlyQuoteLimit: ent.monthlyQuoteLimit,
    monthlyQuoteUsed: ent.monthlyQuoteUsed,
    componentLimit: ent.componentLimit,
    componentCount: ent.componentCount,
    flashingLimit: ent.flashingLimit,
    flashingCount: ent.flashingCount,
    catalogLimit: ent.catalogLimit,
    catalogCount: ent.catalogCount,
    invoiceLimit: ent.invoiceLimit,
    invoiceCount: ent.invoiceCount,
    orderLimit: ent.orderLimit,
    orderCount: ent.orderCount,
    monthlyAiTokens: ent.monthlyAiTokens,
    aiAssistPointsLimit: ent.aiAssistPointsLimit,
    aiAssistPointsUsed: ent.aiAssistPointsUsed,
    aiAssistPointsRemaining: ent.aiAssistPointsRemaining,
    aiAssistBlocked: ent.aiAssistBlocked,
    storageUsedBytes: ent.storageUsedBytes,
    storageLimitBytes: ent.storageLimitBytes,
    isOverStorage: ent.isOverStorage,
    trialEndsAt: ent.trialEndsAt,
    currentPeriodEnd: ent.currentPeriodEnd,
    firstPaymentFailureAt: ent.firstPaymentFailureAt,
    compUntil: ent.compUntil,
    adminPaused: ent.adminPaused,
    adminOverridePlanCode: ent.adminOverridePlanCode,
    adminOverrideUntil: ent.adminOverrideUntil,
  };
}

/** Subscription and custom capacity preflight. No legacy numerical limit.
 * Not a reservation: actual writes are serialized by the DB capacity trigger. */
export async function requireComponentSlot(companyId: string): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.rpc('require_component_slot', { p_company_id: companyId });
  if (!error) return;
  // PostgREST surfaces RAISE EXCEPTION SQLSTATE as error.code.
  const code = (error as { code?: string }).code;
  if (code === 'P0001') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new SubscriptionInactiveError(ent.subscriptionStatus);
  }
  if (code === 'P0010') {
    const [ent, capacity] = await Promise.all([loadCompanyEntitlements(companyId), readComponentCapacity(admin as unknown as Parameters<typeof readComponentCapacity>[0], companyId)]);
    if (capacity.limit === null) throw Error('Component capacity changed. Retry.');
    throw new ComponentLimitReachedError({ used: capacity.used, limit: capacity.limit, planCode: ent.effectivePlanCode });
  }
  throw new Error(`require_component_slot failed: ${error.message}`);
}

/**
 * Acquire one flashing-library slot for the given company. Wraps
 * `require_flashing_slot`. Throws FeatureGatedError if the plan doesn't
 * include flashings at all, otherwise FlashingLimitReachedError on cap.
 */
/**
 * Acquire one catalog slot for the given company. Wraps
 * `require_catalog_slot`. Throws FeatureGatedError if the plan doesn't
 * include catalogs at all, or CatalogLimitReachedError on cap.
 */
export async function requireCatalogSlot(companyId: string): Promise<void> {
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (admin as any).rpc('require_catalog_slot', { p_company_id: companyId });
  if (!error) return;
  const code = (error as { code?: string }).code;
  if (code === 'P0001') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new SubscriptionInactiveError(ent.subscriptionStatus);
  }
  if (code === 'P0013') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new CatalogLimitReachedError({
      used:     ent.catalogCount,
      limit:    ent.catalogLimit ?? 0,
      planCode: ent.effectivePlanCode,
    });
  }
  if (code === 'P0012') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new FeatureGatedError({
      feature: 'catalogs',
      currentPlan: ent.effectivePlanCode,
      requiredPlan: FEATURE_MIN_PLAN.catalogs,
    });
  }
  throw new Error(`require_catalog_slot failed: ${error.message}`);
}

/**
 * Acquire one attachment-library slot for the given company. Wraps
 * `require_attachment_slot`. Throws FeatureGatedError if the plan doesn't
 * include the attachment library at all, or AttachmentLimitReachedError on cap.
 */
export async function requireAttachmentSlot(companyId: string): Promise<void> {
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (admin as any).rpc('require_attachment_slot', { p_company_id: companyId });
  if (!error) return;
  const code = (error as { code?: string }).code;
  if (code === 'P0001') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new SubscriptionInactiveError(ent.subscriptionStatus);
  }
  if (code === 'P0014') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new AttachmentLimitReachedError({
      used:     ent.attachmentCount,
      limit:    ent.attachmentLimit ?? 0,
      planCode: ent.effectivePlanCode,
    });
  }
  if (code === 'P0012') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new FeatureGatedError({
      feature: 'attachment_library',
      currentPlan: ent.effectivePlanCode,
      requiredPlan: FEATURE_MIN_PLAN.attachment_library,
    });
  }
  throw new Error(`require_attachment_slot failed: ${error.message}`);
}

export async function requireFlashingSlot(companyId: string): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.rpc('require_flashing_slot', { p_company_id: companyId });
  if (!error) return;
  const code = (error as { code?: string }).code;
  if (code === 'P0001') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new SubscriptionInactiveError(ent.subscriptionStatus);
  }
  if (code === 'P0011') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new FlashingLimitReachedError({
      used:     ent.flashingCount,
      limit:    ent.flashingLimit ?? 0,
      planCode: ent.effectivePlanCode,
    });
  }
  if (code === 'P0012') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new FeatureGatedError({
      feature: 'flashings',
      currentPlan: ent.effectivePlanCode,
      requiredPlan: FEATURE_MIN_PLAN.flashings,
    });
  }
  throw new Error(`require_flashing_slot failed: ${error.message}`);
}

/**
 * Acquire one invoice slot for the current calendar month. Wraps
 * `require_invoice_slot`. Throws FeatureGatedError if the plan doesn't
 * include invoices at all (P0012), or InvoiceLimitReachedError on the
 * monthly cap (P0015). Call immediately before the invoice INSERT.
 */
export async function requireInvoiceSlot(companyId: string): Promise<void> {
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (admin as any).rpc('require_invoice_slot', { p_company_id: companyId });
  if (!error) return;
  const code = (error as { code?: string }).code;
  if (code === 'P0001') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new SubscriptionInactiveError(ent.subscriptionStatus);
  }
  if (code === 'P0015') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new InvoiceLimitReachedError({
      used:     ent.invoiceCount,
      limit:    ent.invoiceLimit ?? 0,
      planCode: ent.effectivePlanCode,
    });
  }
  if (code === 'P0012') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new FeatureGatedError({
      feature: 'invoices',
      currentPlan: ent.effectivePlanCode,
      requiredPlan: FEATURE_MIN_PLAN.invoices,
    });
  }
  throw new Error(`require_invoice_slot failed: ${error.message}`);
}

/**
 * Atomic invoice creation (H-03). Calls the `create_invoice_atomic` RPC which
 * takes a per-company advisory lock, runs the active/feature/monthly-cap
 * checks AND inserts the invoices row in ONE transaction - closing the
 * count-then-insert race that `requireInvoiceSlot` + a separate INSERT left
 * open.
 *
 * Maps the RPC's SQLSTATEs to the same typed billing errors the UI already
 * pattern-matches (identical to requireInvoiceSlot):
 *   P0001 -> SubscriptionInactiveError
 *   P0012 -> FeatureGatedError(invoices)
 *   P0015 -> InvoiceLimitReachedError
 *
 * Returns the new invoice id. Callers do line imports + activity logging
 * AFTER this resolves (those are not cap-sensitive).
 */
export async function createInvoiceAtomic(
  companyId: string,
  userId: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (admin as any).rpc('create_invoice_atomic', {
    p_company_id: companyId,
    p_user_id: userId,
    p_payload: payload,
  });
  if (!error) {
    if (!data) throw new Error('create_invoice_atomic returned no id');
    return data as string;
  }
  const code = (error as { code?: string }).code;
  if (code === 'P0001') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new SubscriptionInactiveError(ent.subscriptionStatus);
  }
  if (code === 'P0015') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new InvoiceLimitReachedError({
      used:     ent.invoiceCount,
      limit:    ent.invoiceLimit ?? 0,
      planCode: ent.effectivePlanCode,
    });
  }
  if (code === 'P0012') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new FeatureGatedError({
      feature: 'invoices',
      currentPlan: ent.effectivePlanCode,
      requiredPlan: FEATURE_MIN_PLAN.invoices,
    });
  }
  throw new Error(`create_invoice_atomic failed: ${error.message}`);
}

/**
 * Central gate for MUTATIONS on EXISTING invoices (H-02).
 *
 * Invoice CREATION is gated by `requireInvoiceSlot` (feature + monthly cap).
 * But every mutation on an already-created invoice (edit lines/meta, reset,
 * mark-paid, change status, save payment details, mark-sent-by-link) and
 * invoice-template create/update previously had NO feature gate - only an
 * ownership (company_id) check. That let a company that dropped to Free
 * (incl. expired-trial) keep fully operating a paid feature on its existing
 * invoices indefinitely.
 *
 * This throws the same typed `FeatureGatedError` / `SubscriptionInactiveError`
 * the UI already pattern-matches into an upgrade prompt. Use as the gate on
 * every value-extracting invoice mutation.
 *
 * NOT gated by this (intentional wind-down / read paths): listing, viewing,
 * PDF export, cancel, draft-delete, and resolving a customer dispute - those
 * only let a downgraded user read history and wind down cleanly.
 */
export async function requireInvoiceFeature(companyId: string): Promise<void> {
  await requireFeature(companyId, 'invoices');
}

/**
 * Acquire one material-order slot for the current calendar month. Wraps
 * `require_order_slot`. Throws FeatureGatedError if the plan doesn't
 * include material orders (P0012), or OrderLimitReachedError on the
 * monthly cap (P0016). Call immediately before the material_orders INSERT.
 */
export async function requireOrderSlot(companyId: string): Promise<void> {
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (admin as any).rpc('require_order_slot', { p_company_id: companyId });
  if (!error) return;
  const code = (error as { code?: string }).code;
  if (code === 'P0001') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new SubscriptionInactiveError(ent.subscriptionStatus);
  }
  if (code === 'P0016') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new OrderLimitReachedError({
      used:     ent.orderCount,
      limit:    ent.orderLimit ?? 0,
      planCode: ent.effectivePlanCode,
    });
  }
  if (code === 'P0012') {
    const ent = await loadCompanyEntitlements(companyId);
    throw new FeatureGatedError({
      feature: 'material_orders',
      currentPlan: ent.effectivePlanCode,
      requiredPlan: FEATURE_MIN_PLAN.material_orders,
    });
  }
  throw new Error(`require_order_slot failed: ${error.message}`);
}

// Re-export the surface the rest of the app should import from one path.
// Resist the urge to deep-link into errors.ts / features.ts from random
// callsites; centralise here so we can refactor the internals later.
export { FEATURES, FEATURE_LABELS, FEATURE_MIN_PLAN, isFeature } from './features';
export type { Feature } from './features';
export {
  BillingError,
  FeatureGatedError,
  SubscriptionInactiveError,
  QuoteLimitReachedError,
  ComponentLimitReachedError,
  FlashingLimitReachedError,
  CatalogLimitReachedError,
  AttachmentLimitReachedError,
  InvoiceLimitReachedError,
  OrderLimitReachedError,
  StorageQuotaExceededError,
  isBillingError,
} from './errors';

// We do NOT extend createSupabaseServerClient or requireCompanyContext from
// here to keep this module pure data. Call sites that want both the
// company context AND its entitlements should:
//
//   const profile = await requireCompanyContext();
//   const ent = await loadCompanyEntitlements(profile.company_id);
//
// React `cache()` ensures the entitlement DB read happens at most once
// per request even when called from multiple places.
