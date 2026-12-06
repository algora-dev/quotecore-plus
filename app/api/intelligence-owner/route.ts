import { download } from '@/app/lib/downloads/tabular';
import { NextRequest, NextResponse } from 'next/server';
import { authorize, execute } from '@/app/lib/intelligence/owner-pilot/server';
import { supportTrace } from '@/app/lib/intelligence/owner-pilot/diagnostics';
import { body } from '@/app/lib/smart-assistant/v2/http.server';
export const runtime = 'nodejs';
export const maxDuration = 120;
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) {
  const host = request.headers.get('host') ?? '';
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
  if (
    request.headers.get('origin') !== `https://${host}` &&
    !(process.env.NODE_ENV === 'development' && request.headers.get('origin') === `http://${host}`)
  )
    return NextResponse.json({ error: 'Origin not allowed' }, { status: 403, headers });
  let access;
  try {
    access = await authorize(host);
  } catch {
    return NextResponse.json(
      { error: 'Intelligence access unavailable' },
      { status: 403, headers },
    );
  }
  let trace = supportTrace(access.company, host, 'invalid');
  try {
    const input = await body(request, 30000);
    if (input.action === 'support-report') {
      if (
        Object.keys(input).length !== 2 ||
        !['client-upload', 'client-source-open'].includes(String(input.operation))
      )
        throw Error('Invalid support report');
      trace = supportTrace(access.company, host, input.operation);
      trace.log('execute', 'error', Error('storage client operation failed'));
      return NextResponse.json({ ok: true }, { headers: { ...headers, ...trace.headers() } });
    }
    trace = supportTrace(access.company, host, input.action);
    trace.log('request', 'start');
    const result = await execute(access, host, input, trace);
    trace.log('complete', 'ok');
    if ('download' in result && result.download)
      return download(result.download.sheets, result.download.format, trace.headers());
    return NextResponse.json(result, { headers: { ...headers, ...trace.headers() } });
  } catch (e) {
    trace.log('execute', 'error', e);
    return NextResponse.json(
      {
        error: e instanceof Error ? e.message : 'Operation unavailable',
        ...(trace.ref ? { supportRef: trace.ref } : {}),
      },
      { status: 400, headers: { ...headers, ...trace.headers() } },
    );
  }
}
