/** Optional fixed-category support report, no file, URL, message or identifiers. */
export async function clientSupportError(
  operation: 'client-upload' | 'client-source-open',
  message: string,
): Promise<Error> {
  let ref: string | null = null;
  try {
    const response = await fetch('/api/intelligence-owner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'support-report', operation }),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) ref = response.headers.get('X-QC-Support-Ref');
  } catch {
    /* An offline browser cannot deliver diagnostics; retain useful local error. */
  }
  return Error(message + (ref ? ` (Support: ${ref})` : ''));
}
