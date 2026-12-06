import { NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { getAdminSignupsApiKey } from '@/app/lib/marketing/adminSecrets';
import { getCurrentProfile } from '@/app/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/key-check - admin-only diagnostics for the signups API key.
 *
 * Returns a fingerprint (first 12 hex of SHA256) of the ACTIVE key for
 * verified site admins only. 200 = key resolvable, 503 = nothing configured.
 */
export async function GET() {
  const profile = await getCurrentProfile().catch(() => null);
  if (!profile?.is_admin) {
    return NextResponse.json(
      { error: 'Forbidden' },
      { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  const expected = await getAdminSignupsApiKey();
  if (!expected) {
    return NextResponse.json(
      { error: 'API key not configured on server' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
  const fingerprint = createHash('sha256').update(expected).digest('hex').slice(0, 12);
  return NextResponse.json(
    { fingerprint, source: 'app_runtime_config or env fallback' },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
