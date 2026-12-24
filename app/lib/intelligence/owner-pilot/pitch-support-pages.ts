import {MAX_PNG, type Plan, type Source, type State} from './core';
import {currentPageScan,currentPageAttempts,retainedPageImages} from './page-image-binding';

export const PITCH_SUPPORT_LIMIT = 2;

/** Only route sheets identified in this same PDF. Elevation includes sections
 * in the native dossier. Literal pitch hits are routing hints, never matches. */
export function pitchSupportPages(s: State): number[] {
  const {source, plan, dossier, pdfEvidence} = s;
  if (!source || source.kind === 'image' || !plan) return [];
  const currentDossier = dossier?.sourceHash === source.hash ? dossier : undefined;
  const agent = s.estimatingAgent?.sourceHash === source.hash ? s.estimatingAgent : undefined;
  const pageCount = currentDossier?.pageCount ?? agent?.triage?.pageCount ?? 0;
  const document = pdfEvidence?.document;
  const labelled = new Set(document?.sourceHash === source.hash && document.page === plan.page
    ? document.footprintProposal?.pitchEvidence.map(hit => hit.page) : []);
  const inventory = currentDossier?.pages ?? [];
  const score = (p: typeof inventory[number]) =>
    (p.roles.includes('elevation') ? 4 : 0) + (labelled.has(p.page) || p.hits.some(hit => hit.kind === 'pitch' && hit.degrees.length) ? 2 : 0)
    + (p.hits.some(hit => hit.kind === 'elevation' && /\bproposed\b/i.test(hit.excerpt)) ? 1 : 0);
  const ranked = inventory
    .filter(p => p.page !== plan.page && p.page >= 1 && p.page <= Math.min(500, pageCount)
      && !p.drawingIndex && p.status !== 'unreadable' && !p.roles.includes('reference')
      && (p.roles.includes('elevation') || labelled.has(p.page)))
    .sort((a, b) => score(b) - score(a) || Math.abs(a.page - plan.page) - Math.abs(b.page - plan.page) || a.page - b.page)
    .slice(0, PITCH_SUPPORT_LIMIT).map(p => p.page);
  // A small scanned set may have no searchable titles. Inspect its other
  // unreadable-to-text sheets as candidates within the same two-image bound.
  if (pageCount <= PITCH_SUPPORT_LIMIT + 1) {
    for (let page = 1; page <= pageCount && ranked.length < PITCH_SUPPORT_LIMIT; page++) {
      const entry = inventory.find(p => p.page === page);
      if (page !== plan.page && !ranked.includes(page) && (!entry || entry.status === 'no-text' || entry.status === 'partial') &&
        !entry?.drawingIndex && !entry?.roles.includes('reference')) ranked.push(page);
    }
  }
  return ranked;
}

export function validPitchPlan(source: Source, primary: Plan, plan: Plan) {
  const frame = plan.renderFrame;
  return source.kind !== 'image' && plan.page !== primary.page && Number.isSafeInteger(plan.page) && plan.page > 0 && plan.page <= 500
    && /^[a-f0-9]{64}$/.test(plan.hash) && Number.isSafeInteger(plan.bytes) && plan.bytes >= 1 && plan.bytes <= MAX_PNG
    && Number.isSafeInteger(plan.width) && Number.isSafeInteger(plan.height) && plan.width >= 200 && plan.height >= 200
    && plan.width * plan.height <= 16_000_000 && frame?.sourceHash === source.hash && frame.page === plan.page
    && frame.width >= 1 && frame.width <= 20_000 && frame.height >= 1 && frame.height <= 20_000
    && [0, 90, 180, 270].includes(frame.rotation) && Math.abs(plan.width / plan.height / (frame.width / frame.height) - 1) <= .005;
}

export function retainedPitchPlans(s: State): Plan[] {
  const {source, plan} = s;
  if (!source || !plan || source.kind === 'image') return [];
  const pages = pitchSupportPages(s);
  if (!pages.length) return [];
  let images;
  try { images = [...retainedPageImages(s)].reverse(); }
  catch { return []; } // Ignore stale support. The selected plan is validated separately.
  return pages.flatMap(page => {
    const image = images.find(item => item.page === page && item.status === 'ready' && item.plan && validPitchPlan(source, plan, item.plan));
    return image?.plan ? [image.plan] : [];
  });
}

/** Additional evidence stays beside the scan so its measurement fingerprint remains stable. */
export function currentPitchRefresh(s: State) {
  const scan=currentPageScan(s);
  return scan ? currentPageAttempts(s).find(attempt=>attempt.scan?.requestId===scan.requestId)?.pitchRefresh : undefined;
}

export function pendingPitchPages(s: State): number[] {
  const checked = currentPitchRefresh(s)?.pages ?? currentPageScan(s)?.pitchReview?.pages ?? [];
  return pitchSupportPages(s).filter(page => !checked.includes(page));
}
