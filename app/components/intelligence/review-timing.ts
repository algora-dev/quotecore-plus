import type { State } from '@/app/lib/intelligence/owner-pilot/core';
import { coveringProfileEvidence } from '@/app/lib/intelligence/roofing/component-vocabulary';

type Event = 'upload-complete' | 'first-result' | 'first-input' | 'review-complete' |
  'draft-usable' | 'transfer-recovered';

/** Browser User Timing only. No IDs, names, page text, addresses, prices or
 * free-form labels. One sample per milestone and job opening in this tab. */
export function beginReviewTiming(origin: 'upload' | 'open') {
  const seen = new Set<Event>();
  const started = typeof performance === 'undefined' ? 0 : performance.now();
  return (event: Event, state: State) => {
    if (seen.has(event) || typeof performance === 'undefined') return;
    seen.add(event);
    try {
      const bytes = state.source?.bytes ?? state.structured?.source.bytes;
      const pages = state.dossier?.pageCount;
      const detail = {
        origin,
        size: !bytes ? 'unknown' : bytes < 5 * 1048576 ? 'under-5MB' : bytes < 20 * 1048576 ? '5-20MB' : '20MB+',
        pages: !pages ? 'unknown' : pages === 1 ? 'single' : pages <= 10 ? '2-10' : '11+',
        extraction: state.estimatingAgent?.extraction === 'image' ? 'raster' :
          state.structured ? 'model' : state.pdfEvidence ? 'vector' : 'unknown',
        material: coveringProfileEvidence(state) ?? state.estimatingAgent?.prepared?.sheetProduct?.family ?? 'unknown',
      };
      const name = 'qc.intelligence.' + event;
      performance.mark(name, { detail });
      performance.measure(name + '.elapsed', { start: started, end: performance.now(), detail });
    } catch { /* Timing support never gates review or transfer. */ }
  };
}
