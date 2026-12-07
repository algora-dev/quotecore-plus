import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/app/lib/supabase/admin';
import { loadCompanyEntitlements } from '@/app/lib/billing/entitlements';
import type { State } from '@/app/lib/intelligence/owner-pilot/core';
import { MAX_MODEL } from '@/app/lib/intelligence/structured-geometry/core';
import {
  extractDossier,
  extractPdfPaths,
  geometryWorkerConfigured,
} from '@/app/lib/intelligence/structured-geometry/worker.server';
import {
  routeExtractedPage,
  routingReceipt,
  suggestedScanPage,
} from '@/app/lib/intelligence/structured-geometry/scan-routing';

export const runtime = 'nodejs';
export const maxDuration = 60;

const BUCKET = 'intelligence-owner-private';
const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_BATCH = 3;

type QueueRow = {
  id: string;
  company_id: string;
  user_id: string;
  job_id: string;
  source_kind: 'email' | 'upload';
  attempts: number;
  max_attempts: number;
};

type JobRow = {
  id: string;
  revision: number;
  state: State;
};

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function authorizeWorker(
  request: NextRequest,
): { ok: true } | { ok: false; status: number; error: string } {
  const secret =
    process.env.INTELLIGENCE_WORKER_SECRET?.trim() || process.env.CRON_SECRET?.trim() || '';
  if (secret.length < 16) {
    return { ok: false, status: 503, error: 'Background intake worker secret is not configured' };
  }
  const auth = request.headers.get('authorization') ?? '';
  if (!auth.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }
  const token = auth.slice(7).trim();
  if (!safeEqual(token, secret)) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }
  return { ok: true };
}

async function processClaimedJob(
  db: SupabaseClient,
  item: QueueRow,
): Promise<{
  queueId: string;
  jobId: string;
  status: 'ready' | 'requeued' | 'failed';
  detail: string;
}> {
  const failOrRequeue = async (message: string) => {
    const terminal = item.attempts >= item.max_attempts;
    const nextStatus = terminal ? 'failed' : 'queued';
    await db
      .from('intelligence_intake_queue')
      .update({
        status: nextStatus,
        last_error: message.slice(0, 500),
        updated_at: new Date().toISOString(),
        ...(terminal ? { completed_at: new Date().toISOString() } : {}),
      })
      .eq('id', item.id);
    return {
      queueId: item.id,
      jobId: item.job_id,
      status: (terminal ? 'failed' : 'requeued') as 'failed' | 'requeued',
      detail: message.slice(0, 200),
    };
  };

  try {
    const { data: jobData, error: jobErr } = await db
      .from('intelligence_owner_jobs')
      .select('id, revision, state')
      .eq('id', item.job_id)
      .eq('company_id', item.company_id)
      .maybeSingle();

    if (jobErr || !jobData) {
      return failOrRequeue('Associated Intelligence job not found');
    }

    const row = jobData as JobRow;
    const s = row.state;
    const ent = await loadCompanyEntitlements(item.company_id);
    if (ent.intelligenceJobsLimit > 0) {
      const { data: creditData } = await db.rpc('claim_intelligence_job_credit', {
        p_company_id: item.company_id,
        p_job_id: item.job_id,
        p_jobs_limit: ent.intelligenceJobsLimit,
      });
      const credit = (Array.isArray(creditData) ? creditData[0] : creditData) as
        | { allowed?: boolean; jobs_used?: number; jobs_limit?: number }
        | undefined;
      if (credit && credit.allowed === false) {
        return failOrRequeue(
          `Monthly Intelligence job allowance reached (${credit.jobs_used ?? ent.intelligenceJobsUsed}/${credit.jobs_limit ?? ent.intelligenceJobsLimit})`,
        );
      }
    }
    let nextState: State = s;
    let detail = 'ready';

    if (s.source && s.source.kind !== 'image' && !s.pdfEvidence) {
      if (!geometryWorkerConfigured() || s.source.bytes > MAX_MODEL) {
        nextState = {
          ...s,
          scanRouting: routingReceipt(
            s.source.hash,
            null,
            'native-unavailable',
            'worker-or-format-limit',
          ),
        };
        detail = 'worker-unavailable-kept-source';
      } else {
        const storagePath = `${item.company_id}/${item.user_id}/${item.job_id}/source.pdf`;
        const { data: blob, error: dlErr } = await db.storage.from(BUCKET).download(storagePath);
        if (dlErr || !blob) {
          return failOrRequeue('Could not download PDF from private storage');
        }
        const original = Buffer.from(await blob.arrayBuffer());
        const hash = createHash('sha256').update(original).digest('hex');
        if (hash !== s.source.hash) {
          return failOrRequeue('PDF integrity check failed');
        }

        const dossier =
          s.dossier?.sourceHash === s.source.hash
            ? s.dossier
            : await extractDossier(original, s.source.hash, undefined, 40000);

        const page = suggestedScanPage(dossier);
        if (page === null) {
          nextState = {
            ...s,
            dossier,
            scanRouting: routingReceipt(
              s.source.hash,
              null,
              'choose-page',
              'multiple-or-unknown-pages',
            ),
          };
          detail = 'dossier-extracted-choose-page';
        } else {
          const document = await extractPdfPaths(
            original,
            s.source.hash,
            page,
            undefined,
            true,
            40000,
          );
          const scanRouting = routeExtractedPage(document);
          nextState = {
            ...s,
            dossier,
            scanRouting,
            ...(scanRouting.status === 'native-review'
              ? { pdfNativePage: page, pdfEvidence: { document }, reviewedAt: null }
              : {}),
          };
          detail = `routed:${scanRouting.status}:p${page}`;
        }
      }

      if (nextState !== s) {
        const { error: saveErr } = await db
          .from('intelligence_owner_jobs')
          .update({
            state: nextState,
            revision: row.revision + 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', row.id)
          .eq('company_id', item.company_id)
          .eq('revision', row.revision);

        if (saveErr) {
          return failOrRequeue('Job revision conflict while saving extracted dossier');
        }
      }
    }

    await db
      .from('intelligence_intake_queue')
      .update({
        status: 'ready',
        last_error: null,
        updated_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
      })
      .eq('id', item.id);

    return { queueId: item.id, jobId: item.job_id, status: 'ready', detail };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected intake processing error';
    return failOrRequeue(msg);
  }
}

async function handleProcess(request: NextRequest) {
  const auth = authorizeWorker(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  }

  const db = createAdminClient() as unknown as SupabaseClient;
  const results: Array<{
    queueId: string;
    jobId: string;
    status: 'ready' | 'requeued' | 'failed';
    detail: string;
  }> = [];

  for (let i = 0; i < MAX_BATCH; i += 1) {
    const { data, error } = await db.rpc('claim_intelligence_intake_job', {
      p_stale_after_seconds: 300,
    });
    if (error) {
      return NextResponse.json(
        { error: 'Failed to claim queued intake job', processed: results.length, results },
        { status: 500, headers: NO_STORE },
      );
    }
    const rows = Array.isArray(data) ? (data as QueueRow[]) : [];
    const claimed = rows[0];
    if (!claimed) break;
    results.push(await processClaimedJob(db, claimed));
  }

  return NextResponse.json(
    { ok: true, processed: results.length, results },
    { status: 200, headers: NO_STORE },
  );
}

export async function POST(request: NextRequest) {
  return handleProcess(request);
}

export async function GET(request: NextRequest) {
  return handleProcess(request);
}
