/** Server-derived visibility only. Dedicated host and exact tenant, no prod app. */
export function ownerPilotEnabled(
  companyId: string,
  host: string,
  env: Record<string, string | undefined> = process.env,
) {
  const expected = env.QC_INTELLIGENCE_OWNER_HOST?.toLowerCase();
  if (
    !expected ||
    !companyId ||
    env.QC_INTELLIGENCE_OWNER_PILOT !== 'true' ||
    env.QC_INTELLIGENCE_ENVIRONMENT !== 'isolated' ||
    host.toLowerCase() !== expected ||
    companyId !== env.QC_INTELLIGENCE_OWNER_COMPANY
  )
    return false;
  // An explicit port or DNS trailing dot must not turn a production host into an isolated host.
  if (!/^[a-z0-9.-]+(?::[0-9]{1,5})?$/.test(expected)) return false;
  const hostname = expected.replace(/:[0-9]+$/, '').replace(/\.+$/, '');
  return (
    !!hostname &&
    hostname !== 'app.quote-core.com' &&
    hostname !== 'quote-core.com' &&
    hostname !== 'www.quote-core.com'
  );
}
