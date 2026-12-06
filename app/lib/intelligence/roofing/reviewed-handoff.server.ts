import 'server-only';
import { assertComponentCompatibleWithQuote } from '@/app/lib/trades/assertCompatible';
import { createQuoteAtomic } from '@/app/lib/billing/quote-creation';
import type { SupabaseClient } from '@supabase/supabase-js';
import { scopedImportContext } from '../../measurements-import/storage.server';
import { measurementLineSchema } from '../../measurements-import/domain';
import { ensure } from '../contracts/validation';
import { canonicalJson } from '../policy/approval';
import { isUuid, type Access } from '../../smart-assistant/v2/contracts';
import { isReservedPilotQuote } from '../quantities/pilot-takeoff-guard';
import { reviewedHandoff } from './reviewed-handoff';
import { nativeHandoffPlan, type CostLibrary, type CostPreview } from './native-cost-review';
import type { supportTrace } from '../owner-pilot/diagnostics';
const columns =
  'id,company_id,created_by_user_id,status,entry_mode,measurement_system,trade,currency,component_collection_id,customer_name,job_name,acceptance_token,accepted_at,withdrawn_at,declined_at';
type Draft = Record<string, unknown>;
const ALLOWED_SYSTEMS = ['metric', 'imperial_ft', 'imperial_rs'] as const;
function eligible(q: Draft, p: CostPreview, access: Access) {
  return (
    typeof q.id === 'string' &&
    !isReservedPilotQuote(q.id) &&
    q.company_id === access.companyId &&
    q.created_by_user_id === access.userId &&
    q.status === 'draft' &&
    q.entry_mode === 'manual' &&
    ALLOWED_SYSTEMS.includes(q.measurement_system as (typeof ALLOWED_SYSTEMS)[number]) &&
    q.trade === 'roofing' &&
    q.currency === p.currency &&
    (q.component_collection_id === p.collectionId || q.component_collection_id === null) &&
    q.acceptance_token == null &&
    q.accepted_at == null &&
    q.withdrawn_at == null &&
    q.declined_at == null
  );
}
async function context(access: Access, quoteId?: string) {
  ensure(
    access.permissions.draft_quotes === 'edit' && access.permissions.components === 'edit',
    'native draft edit permission',
  );
  const c = await scopedImportContext(quoteId);
  ensure(
    c.profile.company_id === access.companyId && c.profile.id === access.userId,
    'native import scope',
  );
  return c;
}
async function empty(db: SupabaseClient, quoteId: string) {
  const [c, a] = await Promise.all([
    db
      .from('quote_components')
      .select('id', { count: 'exact', head: true })
      .eq('quote_id', quoteId),
    db
      .from('quote_roof_areas')
      .select('id', { count: 'exact', head: true })
      .eq('quote_id', quoteId),
  ]);
  ensure(
    !c.error && !a.error && c.count !== null && a.count !== null,
    'native destination contents unavailable',
  );
  return c.count === 0 && a.count === 0;
}
export async function handoffDestinations(access: Access, p: CostPreview) {
  const { admin } = await context(access);
  const q = await admin
    .from('quotes')
    .select(columns)
    .eq('company_id', access.companyId)
    .eq('created_by_user_id', access.userId)
    .eq('status', 'draft')
    .eq('entry_mode', 'manual')
    .in('measurement_system', [...ALLOWED_SYSTEMS])
    .eq('trade', 'roofing')
    .eq('currency', p.currency)
    .order('created_at', { ascending: false })
    .limit(30);
  ensure(!q.error && q.data, 'native drafts unavailable');
  const drafts = [] as { id: string; label: string }[];
  for (const r of q.data) {
    if (!isUuid(r.id) || !eligible(r, p, access) || !(await empty(admin, r.id))) continue;
    drafts.push({
      id: r.id,
      label: [r.job_name, r.customer_name].filter(Boolean).join(' · ') || 'Untitled draft',
    });
  }
  return drafts;
}
/** Stage only after explicit confirmation. Existing native import remains the
 * sole writer of quote components, following its own separate user review.
 * Deterministic session identity prevents retry duplication; incomplete or
 * edited sessions are never overwritten or silently repaired. */
export async function stageReviewedHandoff(
  access: Access,
  p: CostPreview,
  quoteId: unknown,
  check: () => Promise<void>,
  trace?: ReturnType<typeof supportTrace>,
) {
  ensure(isUuid(quoteId), 'choose exact native draft');
  const { admin, user } = await context(access, quoteId);
  const plan = reviewedHandoff(p, quoteId);
  const read = async () => {
    const r = await admin
      .from('quotes')
      .select(columns)
      .eq('id', quoteId)
      .eq('company_id', access.companyId)
      .maybeSingle();
    ensure(
      !r.error && r.data && eligible(r.data, p, access),
      'current matching native draft required',
    );
  };
  await check();
  await read();
  const current = await admin
    .from('quote_measurement_imports')
    .select(
      'id,quote_id,company_id,user_id,source_kind,source_name,library_id,default_basis,extracted_count',
    )
    .eq('id', plan.id)
    .maybeSingle();
  ensure(!current.error, 'native import receipt unavailable');
  const session = {
    id: plan.id,
    quote_id: quoteId,
    company_id: access.companyId,
    user_id: access.userId,
    source_kind: 'text',
    source_name: plan.sourceName,
    library_id: p.collectionId,
    default_basis: 'actual',
    extracted_count: plan.lines.length,
  };
  if (current.data) {
    ensure(
      canonicalJson(current.data) === canonicalJson(session),
      'existing import differs; open native draft and review, do not duplicate',
    );
  } else {
    ensure(await empty(admin, quoteId), 'choose an empty native draft');
    // Do not stage alongside another import that could duplicate the work.
    const imports = await admin
      .from('quote_measurement_imports')
      .select('id', { count: 'exact', head: true })
      .eq('quote_id', quoteId);
    ensure(
      !imports.error && imports.count === 0,
      'existing native import; review it before staging',
    );
    await check();
    await read();
    const lines = plan.lines.map((l) => ({
      ...l,
      line_data: measurementLineSchema.parse(l.line_data),
      import_id: plan.id,
      company_id: access.companyId,
      user_id: access.userId,
    }));
    trace?.log('stage', 'start');
    const write = await admin.rpc('qc_stage_reviewed_roof_handoff', {
      p: { ...handoffIdentity(p, quoteId, access), session, lines },
    });
    if (write.error) {
      trace?.log('stage', 'error', write.error);
      throw Error('Native review could not be prepared. Refresh the draft before retrying.');
    }
    trace?.log('stage', 'ok');
  }
  const verifiedSession = await (user as unknown as SupabaseClient)
    .from('quote_measurement_imports')
    .select(
      'id,quote_id,company_id,user_id,source_kind,source_name,library_id,default_basis,extracted_count',
    )
    .eq('id', plan.id)
    .eq('company_id', access.companyId)
    .eq('user_id', access.userId)
    .maybeSingle();
  ensure(
    !verifiedSession.error && canonicalJson(verifiedSession.data) === canonicalJson(session),
    'native import session not independently visible',
  );
  const lines = await (user as unknown as SupabaseClient)
    .from('quote_measurement_import_lines')
    .select('source_index,source_excerpt,status,line_data,component_id')
    .eq('import_id', plan.id)
    .eq('company_id', access.companyId)
    .eq('user_id', access.userId)
    .order('source_index');
  ensure(
    !lines.error &&
      lines.data &&
      canonicalJson(lines.data) ===
        canonicalJson(
          plan.lines.map((l) => ({
            ...l,
            line_data: measurementLineSchema.parse(l.line_data),
            component_id: null,
          })),
        ),
    'native import differs or has already been edited; open the native draft and review',
  );
  await check();
  await read();
  return {
    quoteId,
    importId: plan.id,
    href: `/${access.workspaceSlug}/quotes/${quoteId}/measurements/import?import=${plan.id}`,
    count: plan.lines.length,
    unresolved: plan.unresolved,
    commercialAuthorized: false as const,
  };
}

function handoffIdentity(p: CostPreview, quoteId: string, access: Access) {
  return {
    permission_revision: access.permissionRevision,
    company_id: p.company,
    user_id: p.user,
    quote_id: quoteId,
    job_id: p.jobId,
    job_revision: p.jobRevision + 1,
    fingerprint: p.fingerprint,
    source: p.source,
    library_id: p.collectionId,
    currency: p.currency,
  };
}
const sessionColumns =
  'id,quote_id,company_id,user_id,source_kind,source_name,library_id,default_basis,extracted_count';
const lineColumns = 'id,source_index,source_excerpt,status,line_data,component_id';
type ReceiptLine = {
  id: string;
  source_index: number;
  source_excerpt: string;
  status: string;
  line_data: unknown;
  component_id: string | null;
};
type ComponentReceipt = { id: string; quote_id: string; measurement_import_line_id: string | null };
/** Native confirmation of the exact reviewed candidate, all-or-nothing.
 * Fresh server authorization/recalculation first; service-only SQL then locks
 * source, quote, selected native library, rules and import. No new pricing engine. */
export async function confirmReviewedHandoff(
  access: Access,
  p: CostPreview,
  quoteId: unknown,
  importId: unknown,
  lib: CostLibrary,
  rules: unknown[],
  check: () => Promise<void>,
  trace?: ReturnType<typeof supportTrace>,
) {
  ensure(isUuid(quoteId) && isUuid(importId), 'exact native review destination');
  const { admin, user } = await context(access, quoteId);
  const authenticated = user as unknown as SupabaseClient;
  const plan = reviewedHandoff(p, quoteId);
  ensure(plan.id === importId, 'native review identity changed');
  const expected = {
    id: plan.id,
    quote_id: quoteId,
    company_id: access.companyId,
    user_id: access.userId,
    source_kind: 'text',
    source_name: plan.sourceName,
    library_id: p.collectionId,
    default_basis: 'actual',
    extracted_count: plan.lines.length,
  };
  const read = async () => {
    const [session, lines] = await Promise.all([
      authenticated
        .from('quote_measurement_imports')
        .select(sessionColumns)
        .eq('id', importId)
        .eq('company_id', access.companyId)
        .eq('user_id', access.userId)
        .maybeSingle(),
      authenticated
        .from('quote_measurement_import_lines')
        .select(lineColumns)
        .eq('import_id', importId)
        .eq('company_id', access.companyId)
        .eq('user_id', access.userId)
        .order('source_index'),
    ]);
    ensure(
      !session.error &&
        canonicalJson(session.data) === canonicalJson(expected) &&
        !lines.error &&
        lines.data?.length === plan.lines.length,
      'native review changed; return to Intelligence and prepare again',
    );
    return lines.data as ReceiptLine[];
  };
  await check();
  const quote = await admin
    .from('quotes')
    .select(columns)
    .eq('id', quoteId)
    .eq('company_id', access.companyId)
    .maybeSingle();
  ensure(!quote.error && quote.data && eligible(quote.data, p, access), 'matching draft required');
  const lines = await read();
  for (let i = 0; i < lines.length; i++) {
    const actual = lines[i],
      expectedLine = plan.lines[i];
    ensure(
      isUuid(actual.id) &&
        actual.source_index === expectedLine.source_index &&
        actual.source_excerpt === expectedLine.source_excerpt &&
        canonicalJson(actual.line_data) ===
          canonicalJson(measurementLineSchema.parse(expectedLine.line_data)) &&
        ['candidate', 'selected', 'skipped', 'imported'].includes(actual.status),
      'native review was edited; return to Intelligence to change the estimate',
    );
  }
  const verify = async (rows: typeof lines) => {
    const imported = rows.filter((l) => l.status === 'imported');
    ensure(
      imported.length > 0 &&
        rows.every((l) => l.status === 'imported' || l.status === 'skipped') &&
        imported.every((l) => isUuid(l.component_id)),
      'native import result not confirmed',
    );
    const ids = imported.map((l) => l.component_id!);
    const readback = await authenticated
      .from('quote_components')
      .select('id,quote_id,measurement_import_line_id')
      .eq('quote_id', quoteId)
      .in('id', ids);
    ensure(
      !readback.error &&
        readback.data?.length === ids.length &&
        imported.every((l) =>
          (readback.data as ComponentReceipt[]).some(
            (c) =>
              c.id === l.component_id &&
              c.quote_id === quoteId &&
              c.measurement_import_line_id === l.id,
          ),
        ),
      'native quote components not independently visible; inspect draft before retrying',
    );
    await check();
    return {
      ok: true,
      imported: imported.length,
      total: rows.length,
      failures: [] as string[],
      quoteId,
    };
  };
  // A completed transfer is terminal. It is never replayed, even after editing
  // a native quote. Verify only identity, not a claim that prices remain locked.
  if (lines.some((l) => l.status === 'imported')) return verify(lines);
  ensure(
    lines.every((l) => l.component_id === null),
    'previous native component requires manual inspection',
  );
  const native = nativeHandoffPlan(p, lib);
  const components = lines.flatMap((l, i) =>
    l.status === 'selected' ? [{ line_id: l.id, ...native[i] }] : [],
  );
  ensure(components.length > 0, 'select the lines to add');
  for (const c of components)
    await assertComponentCompatibleWithQuote({
      quoteId,
      componentId: String(c.native.library_id),
      companyId: access.companyId,
    });
  await check();
  trace?.log('confirm', 'start');
  const result = await admin.rpc('qc_confirm_reviewed_roof_handoff', {
    p: {
      ...handoffIdentity(p, quoteId, access),
      approved: true,
      session: expected,
      lines,
      components,
      rules,
      collection: lib.collection,
    },
  });
  if (result.error) {
    trace?.log('confirm', 'error', result.error);
    throw Error(
      'Native confirmation could not be verified. Refresh the import or inspect the draft before retrying.',
    );
  }
  trace?.log('confirm', 'ok');
  trace?.log('readback', 'start');
  const saved = await read();
  const verified = await verify(saved);
  ensure(
    components.every((c) =>
      saved.some(
        (l) => l.id === c.line_id && l.status === 'imported' && l.component_id === c.native.id,
      ),
    ),
    'native confirmation readback changed',
  );
  trace?.log('readback', 'ok');
  return verified;
}

/**
 * 1-click Job Space draft creation (Sprint 3):
 * Creates a real QuoteCore+ draft quote (metric or imperial per company settings),
 * stages the reviewed Intelligence lines, and atomically commits them into
 * quote_components so the user lands directly in Job Space Quote Builder.
 * Falls back cleanly to the native measurement review URL if auto-commit holds.
 */
export async function createAndOpenReviewedDraft(
  access: Access,
  p: CostPreview,
  jobTitle: string,
  lib: CostLibrary,
  rules: unknown[],
  check: () => Promise<void>,
  trace?: ReturnType<typeof supportTrace>,
) {
  await check();
  const { admin } = await context(access);
  const { data: companyRow } = await admin
    .from('companies')
    .select('default_measurement_system, default_tax_rate')
    .eq('id', access.companyId)
    .maybeSingle();

  const rawSystem =
    (companyRow as { default_measurement_system?: string | null } | null)
      ?.default_measurement_system ?? 'metric';
  const measurementSystem: (typeof ALLOWED_SYSTEMS)[number] = ALLOWED_SYSTEMS.includes(
    rawSystem as (typeof ALLOWED_SYSTEMS)[number],
  )
    ? (rawSystem as (typeof ALLOWED_SYSTEMS)[number])
    : 'metric';
  const taxRate = Number(
    (companyRow as { default_tax_rate?: number | null } | null)?.default_tax_rate ?? 0,
  );
  const safeTitle = (jobTitle || 'Intelligence Estimate').trim().slice(0, 120);

  const quoteId = await createQuoteAtomic(access.companyId, access.userId, {
    customerName: safeTitle,
    jobName: safeTitle,
    trade: 'roofing',
    entryMode: 'manual',
    measurementSystem,
    currency: p.currency,
    taxRate: Number.isFinite(taxRate) ? taxRate : 0,
    componentCollectionId: p.collectionId,
  });

  const staged = await stageReviewedHandoff(access, p, quoteId, check, trace);

  try {
    const { data: lineRows, error: linesErr } = await admin
      .from('quote_measurement_import_lines')
      .select('id')
      .eq('import_id', staged.importId)
      .eq('company_id', access.companyId)
      .eq('user_id', access.userId)
      .order('source_index');

    if (!linesErr && lineRows && lineRows.length > 0) {
      for (const l of lineRows) {
        const sel = await admin.rpc('qc_change_reviewed_roof_import', {
          c: access.companyId,
          u: access.userId,
          i: staged.importId,
          l: l.id,
          new_status: 'selected',
        });
        if (sel.error) throw Error(sel.error.message);
      }
      await confirmReviewedHandoff(access, p, quoteId, staged.importId, lib, rules, check, trace);
      return {
        quoteId,
        importId: staged.importId,
        href: `/${access.workspaceSlug}/quotes/${quoteId}/build`,
        count: staged.count,
        unresolved: staged.unresolved,
        committed: true as const,
        commercialAuthorized: false as const,
      };
    }
  } catch (err) {
    trace?.log('quick-draft-commit-fallback', 'error', err);
  }

  return {
    ...staged,
    committed: false as const,
  };
}
