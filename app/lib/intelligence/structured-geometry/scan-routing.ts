/** Bounded vector-first intake. This module never renders, calls an LLM, or approves geometry. */
import type { Dossier } from './roof-recognition';
import { pdfCandidates, type PdfPaths } from './pdf-evidence';
import { planSuggestions } from './roof-plan-review';
export type ScanRouting = {
  schemaVersion: 1;
  sourceHash: string;
  page: number | null;
  status: 'choose-page' | 'native-review' | 'image-review' | 'native-unavailable';
  reason:
    | 'multiple-or-unknown-pages'
    | 'vector-candidates'
    | 'limited-vector-candidates'
    | 'no-supported-roof-cells'
    | 'worker-or-format-limit';
};
export function suggestedScanPage(d: Dossier): number | null {
  // Never select a page solely because it contains more lines than other pages.
  // A single page is a candidate even if its title is absent; the roofer still checks its scope.
  if (d.truncated) return null;
  if (d.pageCount === 1 && d.pages[0]?.status !== 'unreadable') return 1;
  const likely = d.pages.filter(
    (p) => p.status === 'text' && p.roles.includes('roof-plan') && !p.roles.includes('reference'),
  );
  return likely.length === 1 ? likely[0].page : null;
}
export function routingReceipt(
  hash: string,
  page: number | null,
  status: ScanRouting['status'],
  reason: ScanRouting['reason'],
): ScanRouting {
  if (
    !/^[a-f0-9]{64}$/.test(hash) ||
    (page !== null && (!Number.isInteger(page) || page < 1 || page > 60))
  )
    throw Error('Invalid drawing route identity');
  return { schemaVersion: 1, sourceHash: hash, page, status, reason };
}
export function routeExtractedPage(p: PdfPaths): ScanRouting {
  // Annotation rectangles may be valid polygons; this is a proposal, not roof recognition.
  const usable = pdfCandidates(p).length > 0 && planSuggestions(p).length > 0;
  if (!usable)
    return routingReceipt(p.sourceHash, p.page, 'image-review', 'no-supported-roof-cells');
  const limited =
    p.truncated ||
    p.topology?.held ||
    p.topology?.unclosed ||
    Object.values(p.omitted).some((v) => v > 0);
  return routingReceipt(
    p.sourceHash,
    p.page,
    'native-review',
    limited ? 'limited-vector-candidates' : 'vector-candidates',
  );
}
