import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/app/lib/supabase/admin';
import { isDemoCompany } from '@/app/lib/demo/context';
import { loadCompanyEntitlements } from '@/app/lib/billing/entitlements';
import { parseMemory } from '@/app/lib/intelligence/contracts/memory';
import { applyCompanyDefaults } from '@/app/lib/intelligence/owner-pilot/company-defaults';
import {
  boundedText,
  initialState,
  MAX_PDF,
  MAX_PNG,
  type State,
} from '@/app/lib/intelligence/owner-pilot/core';

export const runtime = 'nodejs';
export const maxDuration = 60;

const BUCKET = 'intelligence-owner-private';
const NO_STORE = { 'Cache-Control': 'no-store' };

type RawAttachment = {
  filename?: unknown;
  name?: unknown;
  Name?: unknown;
  contentType?: unknown;
  content_type?: unknown;
  ContentType?: unknown;
  content?: unknown;
  Content?: unknown;
};

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function verifyWebhookAuth(
  request: NextRequest,
  rawBody: string,
): { ok: true } | { ok: false; status: number; error: string } {
  const secret = process.env.INTELLIGENCE_INBOUND_WEBHOOK_SECRET?.trim() ?? '';
  if (secret.length < 24) {
    return { ok: false, status: 503, error: 'Inbound intake webhook is not configured' };
  }

  const authHeader = request.headers.get('authorization') ?? '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (safeEqual(token, secret)) return { ok: true };
  }

  const secretHeader = request.headers.get('x-intelligence-webhook-secret')?.trim() ?? '';
  if (secretHeader && safeEqual(secretHeader, secret)) {
    return { ok: true };
  }

  const sigHeader = request.headers.get('x-intelligence-signature')?.trim() ?? '';
  if (sigHeader) {
    const provided = sigHeader.startsWith('sha256=') ? sigHeader.slice(7) : sigHeader;
    const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
    if (safeEqual(provided.toLowerCase(), expected)) return { ok: true };
  }

  return { ok: false, status: 401, error: 'Unauthorized webhook request' };
}

function extractEmailAddresses(value: unknown): string[] {
  if (typeof value === 'string') {
    return value
      .split(/[,;]/)
      .map((s) => {
        const match = s.match(/<([^>]+)>/);
        return (match ? match[1] : s).trim().toLowerCase();
      })
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value.flatMap((entry) => {
      if (typeof entry === 'string') return extractEmailAddresses(entry);
      if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        return extractEmailAddresses(obj.email ?? obj.Email ?? obj.address ?? '');
      }
      return [];
    });
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return extractEmailAddresses(obj.email ?? obj.Email ?? obj.address ?? '');
  }
  return [];
}

function extractWorkspaceSlug(payload: Record<string, unknown>): string | null {
  if (typeof payload.workspaceSlug === 'string' && payload.workspaceSlug.trim()) {
    return payload.workspaceSlug.trim().toLowerCase();
  }
  const recipients = [
    ...extractEmailAddresses(payload.to),
    ...extractEmailAddresses(payload.To),
    ...extractEmailAddresses(payload.ToFull),
    ...extractEmailAddresses(payload.delivered_to),
  ];
  for (const addr of recipients) {
    const localPart = addr.split('@')[0] ?? '';
    const plusIdx = localPart.indexOf('+');
    if (plusIdx >= 0) {
      const slug = localPart
        .slice(plusIdx + 1)
        .trim()
        .toLowerCase();
      if (/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) return slug;
    }
  }
  return null;
}

function pickSupportedAttachment(payload: Record<string, unknown>): {
  name: string;
  contentType: string;
  bytes: Buffer;
} | null {
  const rawList = Array.isArray(payload.attachments)
    ? payload.attachments
    : Array.isArray(payload.Attachments)
      ? payload.Attachments
      : [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const att = item as RawAttachment;
    const rawName = String(att.filename ?? att.name ?? att.Name ?? '').trim();
    const contentType = String(
      att.contentType ?? att.content_type ?? att.ContentType ?? '',
    ).toLowerCase();
    const b64 =
      typeof att.content === 'string'
        ? att.content
        : typeof att.Content === 'string'
          ? att.Content
          : '';
    if (!b64) continue;
    const lowerName = rawName.toLowerCase();
    const isPdf = contentType.includes('pdf') || lowerName.endsWith('.pdf');
    const isImage =
      contentType.startsWith('image/') ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg') ||
      lowerName.endsWith('.webp');
    if (!isPdf && !isImage) continue;

    const bytes = Buffer.from(b64, 'base64');
    if (!bytes.length) continue;
    return {
      name: rawName || (isPdf ? 'forwarded-plan.pdf' : 'forwarded-plan.png'),
      contentType: isPdf ? 'application/pdf' : contentType || 'image/png',
      bytes,
    };
  }
  return null;
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const auth = verifyWebhookAuth(request, rawBody);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  }

  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: 'Invalid JSON payload' },
        { status: 400, headers: NO_STORE },
      );
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400, headers: NO_STORE });
  }

  const slug = extractWorkspaceSlug(payload);
  if (!slug) {
    return NextResponse.json(
      { error: 'Unable to resolve workspace slug from recipient address (use quotes+<slug>@...)' },
      { status: 400, headers: NO_STORE },
    );
  }

  const db = createAdminClient() as unknown as SupabaseClient;

  const { data: company, error: companyError } = await db
    .from('companies')
    .select('id, name, slug')
    .eq('slug', slug)
    .maybeSingle();

  if (companyError || !company?.id) {
    return NextResponse.json({ error: 'Workspace not found' }, { status: 404, headers: NO_STORE });
  }

  if (await isDemoCompany(company.id)) {
    return NextResponse.json(
      { error: 'Demo workspace cannot receive inbound intake' },
      { status: 403, headers: NO_STORE },
    );
  }

  const entitlements = await loadCompanyEntitlements(company.id);
  if (!entitlements.isActive) {
    return NextResponse.json(
      { error: 'Workspace subscription is not active' },
      { status: 403, headers: NO_STORE },
    );
  }

  const { data: members, error: memberError } = await db
    .from('users')
    .select('id, role')
    .eq('company_id', company.id)
    .in('role', ['owner', 'admin'])
    .order('created_at', { ascending: true })
    .limit(10);

  if (memberError || !members?.length) {
    return NextResponse.json(
      { error: 'No owner or admin found for workspace' },
      { status: 422, headers: NO_STORE },
    );
  }

  const ownerUser = members.find((m) => m.role === 'owner') ?? members[0];
  const userId = String(ownerUser.id);

  const sender = extractEmailAddresses(payload.from ?? payload.From)[0] ?? null;
  const rawSubject = String(payload.subject ?? payload.Subject ?? '').trim();
  const rawBodyText = String(payload.text ?? payload.TextBody ?? payload.body ?? '').trim();

  const safeTitle = boundedText(
    (rawSubject || (sender ? `Email from ${sender}` : 'Forwarded roofing job')).slice(0, 120),
    120,
  );
  const scopePrefix = sender ? `Forwarded email from ${sender}\n\n` : 'Forwarded email intake\n\n';
  const safeScope = boundedText(
    `${scopePrefix}${rawBodyText || rawSubject || 'No message body included.'}`.slice(0, 4000),
    4000,
  );

  // Load company defaults so emailed jobs inherit workspace roof defaults immediately.
  const { data: ruleRows } = await db
    .from('intelligence_owner_rules')
    .select('id, user_id, record, revoked_at')
    .eq('company_id', company.id)
    .order('created_at', { ascending: false })
    .limit(300);

  const visibleRules = (ruleRows ?? []).flatMap(
    (r: { record: unknown; revoked_at: string | null }) => {
      try {
        const m = parseMemory(r.record);
        return m.scope.kind === 'company' ? [{ record: m, revokedAt: r.revoked_at }] : [];
      } catch {
        return [];
      }
    },
  );

  let state: State = applyCompanyDefaults(
    initialState(safeTitle, safeScope),
    visibleRules,
    company.id,
    userId,
    Date.now(),
  );

  // Generate a non-reserved UUID (v4: index 14 is '4', never '8').
  const jobId = randomUUID();
  const attachment = pickSupportedAttachment(payload);
  let attachmentMeta: Record<string, unknown> = { attached: false };

  if (attachment) {
    const isPdf =
      attachment.contentType.includes('pdf') || attachment.name.toLowerCase().endsWith('.pdf');

    if (isPdf) {
      if (
        attachment.bytes.length > MAX_PDF ||
        !attachment.bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))
      ) {
        return NextResponse.json(
          { error: 'PDF attachment is invalid or exceeds 50 MiB limit' },
          { status: 400, headers: NO_STORE },
        );
      }
      const hash = createHash('sha256').update(attachment.bytes).digest('hex');
      const storagePath = `${company.id}/${userId}/${jobId}/source.pdf`;
      const { error: uploadErr } = await db.storage
        .from(BUCKET)
        .upload(storagePath, attachment.bytes, { contentType: 'application/pdf', upsert: false });
      if (uploadErr) {
        return NextResponse.json(
          { error: 'Failed to store PDF attachment' },
          { status: 500, headers: NO_STORE },
        );
      }
      state = {
        ...state,
        source: {
          name: boundedText(attachment.name.slice(0, 250), 250),
          bytes: attachment.bytes.length,
          hash,
        },
      };
      attachmentMeta = {
        attached: true,
        kind: 'pdf',
        name: attachment.name.slice(0, 250),
        bytes: attachment.bytes.length,
        hash,
      };
    } else {
      let pngBuffer: Buffer;
      let width = 0;
      let height = 0;
      try {
        pngBuffer = await sharp(attachment.bytes, { limitInputPixels: 16_000_000 })
          .png()
          .toBuffer();
        const meta = await sharp(pngBuffer, { limitInputPixels: 16_000_000 }).metadata();
        width = meta.width ?? 0;
        height = meta.height ?? 0;
      } catch {
        return NextResponse.json(
          { error: 'Image attachment could not be decoded' },
          { status: 400, headers: NO_STORE },
        );
      }
      if (
        pngBuffer.length > MAX_PNG ||
        width < 200 ||
        height < 200 ||
        width * height > 16_000_000
      ) {
        return NextResponse.json(
          { error: 'Image attachment is outside supported dimensions or size' },
          { status: 400, headers: NO_STORE },
        );
      }
      const hash = createHash('sha256').update(pngBuffer).digest('hex');
      const storagePath = `${company.id}/${userId}/${jobId}/source.png`;
      const { error: uploadErr } = await db.storage
        .from(BUCKET)
        .upload(storagePath, pngBuffer, { contentType: 'image/png', upsert: false });
      if (uploadErr) {
        return NextResponse.json(
          { error: 'Failed to store image attachment' },
          { status: 500, headers: NO_STORE },
        );
      }
      state = {
        ...state,
        source: {
          kind: 'image',
          name: boundedText(attachment.name.slice(0, 250), 250),
          bytes: pngBuffer.length,
          hash,
        },
        plan: { page: 1, bytes: pngBuffer.length, hash, width, height },
      };
      attachmentMeta = {
        attached: true,
        kind: 'image',
        name: attachment.name.slice(0, 250),
        bytes: pngBuffer.length,
        hash,
        width,
        height,
      };
    }
  }

  const { error: jobInsertErr } = await db
    .from('intelligence_owner_jobs')
    .insert({ id: jobId, company_id: company.id, user_id: userId, state });

  if (jobInsertErr) {
    return NextResponse.json(
      { error: 'Could not create Intelligence job' },
      { status: 500, headers: NO_STORE },
    );
  }

  const { data: queueRow, error: queueErr } = await db
    .from('intelligence_intake_queue')
    .insert({
      company_id: company.id,
      user_id: userId,
      job_id: jobId,
      source_kind: 'email',
      sender_email: sender,
      subject: rawSubject.slice(0, 250) || null,
      body_text: rawBodyText.slice(0, 4000) || null,
      attachment_meta: attachmentMeta,
      status: attachment ? 'queued' : 'ready',
      completed_at: attachment ? null : new Date().toISOString(),
    })
    .select('id, status')
    .single();

  if (queueErr || !queueRow) {
    return NextResponse.json(
      { error: 'Job created but queueing failed', jobId },
      { status: 500, headers: NO_STORE },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      jobId,
      queueId: queueRow.id,
      status: queueRow.status,
      workspaceSlug: slug,
      attachment: attachmentMeta,
    },
    { status: 202, headers: NO_STORE },
  );
}
