/** Reserve the isolated test quote from the ordinary commercial takeoff path.
 * This is an application guard, NOT a DB policy or global quote-write lock.
 * Deliberately independent of snapshot validity: misconfigured review must not
 * accidentally reopen the ordinary save workflow for the reserved quote. */
export const PILOT_TAKEOFF_HOLD =
  'This isolated Intelligence test job uses review-only measurements. Ordinary takeoff saves are disabled.';
export function isReservedPilotQuote(
  quoteId: string,
  env: Record<string, string | undefined> = process.env,
) {
  const reserved = env.QC_INTELLIGENCE_QUOTE;
  return (
    env.QC_INTELLIGENCE_NATIVE_REVIEW === 'true' &&
    env.QC_INTELLIGENCE_ENVIRONMENT === 'isolated' &&
    env.VERCEL_ENV !== 'production' &&
    typeof reserved === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reserved) &&
    typeof quoteId === 'string' &&
    quoteId.toLowerCase() === reserved.toLowerCase()
  );
}
