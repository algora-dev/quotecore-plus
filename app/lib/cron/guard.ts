import { NextResponse } from 'next/server';

/**
 * Skip scheduled cron execution on isolated feature deployments
 * (e.g. quotecore-plus-intelligence sharing the production DB).
 * Production (`main`) does not set QC_INTELLIGENCE_ENVIRONMENT='isolated'.
 */
export function skipIsolatedCron(): NextResponse | null {
  if (process.env.QC_INTELLIGENCE_ENVIRONMENT === 'isolated') {
    return new NextResponse(null, {
      status: 204,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
  return null;
}
