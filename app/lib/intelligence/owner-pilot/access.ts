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

/**
 * Entitlement-driven Tier 3 Intelligence access gate.
 * Preserves the owner isolated pilot override AND unlocks Intelligence for any
 * paying company whose entitlement includes a monthly Intelligence job allowance.
 */
export function intelligenceAccessEnabled(
  companyId: string,
  host: string,
  intelligenceJobsLimit: number,
  env: Record<string, string | undefined> = process.env,
) {
  if (ownerPilotEnabled(companyId, host, env)) return true;
  if (!companyId || intelligenceJobsLimit <= 0) return false;
  return env.QC_INTELLIGENCE_ENABLED === 'true' || env.QC_INTELLIGENCE_OWNER_PILOT === 'true';
}
