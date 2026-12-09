/**
 * Atomic quote creation gateway. Custom setups use the paid-period creation
 * ledger in the same SQL transaction as INSERT, including drafts and clones.
 * Legacy accounts retain the installed gateway and status-based counter.
 * Cached UI usage is not an authoritative quota test.
 */

import 'server-only';
import { customUsageMeteringApplies, loadCustomUsage } from './custom/usage/store';
import { resolveBillingType } from './company-type';

import type { Json } from '@/app/lib/supabase/database.types';
import { createSupabaseServerClient } from '@/app/lib/supabase/server';
import { createAdminClient } from '@/app/lib/supabase/admin';
import { ensureCompanyHasCollection } from '@/app/lib/data/ensure-company-has-collection';
import {
  QuoteLimitReachedError,
  SubscriptionInactiveError,
} from './errors';
import { loadCompanyEntitlements } from './entitlements';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Internal, service-only binding for one native workspace per Intelligence
 * job. The database wrapper delegates to create_quote_atomic in the same
 * transaction. Ordinary callers and billing behaviour are unchanged. */
export type IntelligenceQuoteBinding={jobId:string;jobRevision:number;permissionRevision:number;context:Json;defaults:Json;preferenceReceipt:string;preferenceSnapshot:Json;rules:Json;template:Json|null};

/**
 * Payload accepted by create_quote_atomic. Only these columns are projected
 * server-side into the `quotes` insert; anything else is silently dropped.
 * If you need to set a new column at creation time, also widen the SQL
 * function's VALUES list (see 20260515160000_subscription_tiers_phase1.sql).
 */
export interface CreateQuotePayload {
  templateId?: string | null;
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  jobName?: string | null;
  siteAddress?: string | null;
  taxRate?: number;
  notesInternal?: string | null;
  globalPitchDegrees?: number | null;
  measurementSystem?: 'metric' | 'imperial_ft' | 'imperial_rs';
  cqCompanyName?: string | null;
  cqCompanyAddress?: string | null;
  cqCompanyPhone?: string | null;
  cqCompanyEmail?: string | null;
  cqCompanyLogoUrl?: string | null;
  cqFooterText?: string | null;
  currency?: string;
  entryMode?: 'manual' | 'digital' | 'blank';
  materialMarginPercent?: number | null;
  laborMarginPercent?: number | null;
  materialMarginEnabled?: boolean;
  laborMarginEnabled?: boolean;
  /**
   * Generic Trades Phase 4. When omitted, the RPC's column default
   * ('roofing') applies. The server-side feature flag
   * GENERIC_TRADES_V1_ENABLED can force this to be supplied (see
   * createQuoteAtomic body).
   */
  trade?: 'roofing' | 'cladding' | 'generic' | 'electrical' | 'plumbing' | 'landscaping' | 'flooring' | 'tiling' | 'foundations' | 'insulation' | 'painting' | 'fencing' | 'concrete' | 'construction';
  /**
   * Generic Trades Phase 4. The collection this quote draws components
   * from. When omitted, the column stays NULL. Composite FK
   * (company_id, component_collection_id) -> component_collections
   * (company_id, id) catches cross-company links at the constraint layer.
   */
  componentCollectionId?: string | null;
}

/**
 * Resolve sensible Phase-4 defaults for a quote-create call: 'roofing' as
 * the trade, and the company's bootstrap collection id. Safe to call from
 * any quote-create path - idempotent + concurrency-safe via the SECDEF RPC
 * (Gerald round-2 M-02).
 *
 * Returns `componentCollectionId: null` on failure rather than throwing, so
 * quote creation never blocks on a bootstrap glitch. Existing roofing flow
 * keeps working in that degraded case (the column stays NULL until Phase 5
 * tightens it).
 */
export async function resolveQuoteCreationDefaults(
  companyId: string,
): Promise<{ trade: 'roofing'; componentCollectionId: string | null }> {
  try {
    const id = await ensureCompanyHasCollection(companyId);
    return { trade: 'roofing', componentCollectionId: id };
  } catch (err) {
    console.error('[resolveQuoteCreationDefaults] bootstrap failed:', err);
    return { trade: 'roofing', componentCollectionId: null };
  }
}

/**
 * Atomically create a quote. Throws QuoteLimitReachedError or
 * SubscriptionInactiveError on policy refusals; throws a generic Error on
 * unexpected DB failures. Returns the new quote id.
 *
 * Callers should generally NOT catch these errors here \u2014 let them bubble
 * to the server action's outer try/catch where they get converted to a
 * structured `{ ok: false, code, ... }` response.
 *
 * Uses the admin client because the RPC is SECURITY DEFINER (so it can
 * touch subscription_plans / company_quote_usage regardless of caller),
 * AND because some callers (template clone, etc.) need to write related
 * rows in the same logical operation under the same security boundary.
 */
export async function createQuoteAtomic(
  companyId: string,
  userId: string,
  payload: CreateQuotePayload,
  intelligence?: IntelligenceQuoteBinding,
): Promise<string> {
  // Build the jsonb payload that create_quote_atomic projects from.
  // Field names mirror the column names exactly so the SQL function can
  // pluck them with p_payload->>'<column_name>'.
  // Typed as Json so the supabase-js RPC call accepts it without an `as`.
  const jsonbPayload: { [k: string]: Json } = {
    template_id: payload.templateId ?? null,
    customer_name: payload.customerName,
    customer_email: payload.customerEmail ?? null,
    customer_phone: payload.customerPhone ?? null,
    job_name: payload.jobName ?? null,
    site_address: payload.siteAddress ?? null,
    tax_rate: payload.taxRate ?? 0,
    notes_internal: payload.notesInternal ?? null,
    global_pitch_degrees: payload.globalPitchDegrees ?? null,
    measurement_system: payload.measurementSystem ?? 'metric',
    cq_company_name: payload.cqCompanyName ?? null,
    cq_company_address: payload.cqCompanyAddress ?? null,
    cq_company_phone: payload.cqCompanyPhone ?? null,
    cq_company_email: payload.cqCompanyEmail ?? null,
    cq_company_logo_url: payload.cqCompanyLogoUrl ?? null,
    cq_footer_text: payload.cqFooterText ?? null,
    currency: payload.currency ?? 'NZD',
    entry_mode: payload.entryMode ?? 'manual',
    material_margin_percent: payload.materialMarginPercent ?? null,
    labor_margin_percent: payload.laborMarginPercent ?? null,
    material_margin_enabled: payload.materialMarginEnabled ?? false,
    labor_margin_enabled: payload.laborMarginEnabled ?? false,
    // Phase 4: optional generic-trade fields. Default behaviour (both
    // undefined) produces a roofing quote with collection_id=NULL, identical
    // to pre-Phase-4. With the server flag on, the wrapper above this enforces
    // both being supplied; the RPC itself stays permissive.
    trade: payload.trade ?? null,
    component_collection_id: payload.componentCollectionId ?? null,
  } satisfies { [k: string]: Json };

  // Server-side feature flag enforcement. When GENERIC_TRADES_V1_ENABLED is
  // truthy, every quote-create call MUST supply trade + componentCollectionId
  // explicitly. This is the gate that flips the new behaviour on without
  // touching the RPC.
  if (
    (process.env.GENERIC_TRADES_V1_ENABLED ?? '').toLowerCase() === 'true'
  ) {
    if (!payload.trade) {
      throw new Error(
        'createQuoteAtomic: GENERIC_TRADES_V1_ENABLED is on; payload.trade is required.',
      );
    }
    if (!payload.componentCollectionId) {
      throw new Error(
        'createQuoteAtomic: GENERIC_TRADES_V1_ENABLED is on; payload.componentCollectionId is required.',
      );
    }
  }

  const admin = createAdminClient();

  // Verify the host account/mode without using a cached quota precheck.
  if (await customUsageMeteringApplies(companyId)) await loadCustomUsage(companyId);

  // Free Workspace (owner 2026-11-03): max 10 quotes in existence AT ONCE –
  // deleting a quote frees a slot. Paid builds create unlimited (sentinel
  // allowance in the ledger) and legacy keeps the installed gateway below.
  if ((await resolveBillingType(companyId)).kind === 'custom_admin_granted') {
    // Loose typing: company_custom_billing is a service-role table outside the
    // generated types (same pattern as admin-grant enforcement).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const loose = admin as unknown as { from(table: string): any };
    const grantRes = await loose.from('company_custom_billing')
      .select('purchased_entitlements')
      .eq('company_id', companyId)
      .maybeSingle();
    const limit = Number(
      ((grantRes?.data as { purchased_entitlements?: { quotes?: number } } | null)?.purchased_entitlements ?? {}).quotes ?? 10,
    );
    const { count } = await loose.from('quotes')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId);
    if ((count ?? 0) >= limit) {
      throw new QuoteLimitReachedError({ used: count ?? 0, limit, periodStart: '', planCode: 'free_workspace' });
    }
  }

  // P2: custom quota is enforced in the database transaction. Do not add a
  // cached precheck here: it can reject valid replays and races at period edges.
  const { data, error } = intelligence ? await (admin as unknown as SupabaseClient).rpc('qc_ensure_intelligence_native_workspace', {p:{company_id:companyId,user_id:userId,job_id:intelligence.jobId,job_revision:intelligence.jobRevision,permission_revision:intelligence.permissionRevision,payload:jsonbPayload,context:intelligence.context,defaults:intelligence.defaults,preference_receipt:intelligence.preferenceReceipt,preference_snapshot:intelligence.preferenceSnapshot,rules:intelligence.rules,template:intelligence.template}}) : await admin.rpc('create_quote_atomic', {
    p_company_id: companyId,
    p_user_id: userId,
    p_payload: jsonbPayload,
  });

  if (error) {
    // Map Postgres SQLSTATE codes back to typed billing errors. These codes
    // are defined in the RPC body itself (see migration \u00a79).
    //
    // P0001 = subscription_inactive
    // P0002 = quote_limit_reached (with DETAIL: used=N limit=N period_start=Y-m-d plan=...)
    // P0003 = unknown_company  /  plan_not_found
    //
    // PostgREST surfaces these via error.code, error.message, error.details.
    const code = (error as { code?: string }).code;
    if (code === 'P0001' || code === 'QCP01') {
      // Look up the current status for the error payload. Cheap; runs only
      // on the refusal path.
      const ent = await loadCompanyEntitlements(companyId).catch(() => null);
      throw new SubscriptionInactiveError(ent?.subscriptionStatus ?? 'unknown');
    }
    if (code === 'P0002') {
      // Parse the DETAIL string for used/limit/period/plan. Format:
      //   "used=N limit=N period_start=Y-m-d plan=<code>"
      const detail = (error as { details?: string }).details ?? '';
      const used = Number(detail.match(/used=(\d+)/)?.[1] ?? 0);
      const limit = Number(detail.match(/limit=(\d+)/)?.[1] ?? 0);
      const periodStart = detail.match(/period_start=(\S+)/)?.[1] ?? '';
      const planCode = detail.match(/plan=(\S+)/)?.[1] ?? 'unknown';
      throw new QuoteLimitReachedError({ used, limit, periodStart, planCode });
    }
    if (code === 'P0003') {
      throw new Error(`Unknown company or plan in create_quote_atomic: ${error.message}`);
    }
    throw new Error(`create_quote_atomic failed: ${error.message}`);
  }

  if (!data) {
    throw new Error('create_quote_atomic returned no quote id');
  }

  return data as string;
}

/**
 * Convenience helper for callers that already have a Supabase server client
 * open and want to refresh their copy of the just-created row. Reads the
 * `quotes` row by id WITH the caller's RLS so ownership is asserted.
 */
export async function refetchQuoteRow(quoteId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('quotes')
    .select('*')
    .eq('id', quoteId)
    .limit(1)
    .maybeSingle();
  if (error || !data) {
    throw new Error(error?.message ?? `Quote ${quoteId} not found after atomic create.`);
  }
  return data;
}
