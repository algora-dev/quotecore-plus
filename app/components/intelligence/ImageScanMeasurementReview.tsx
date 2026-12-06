'use client';
import { useMemo } from 'react';
import { RoofMeshViewer } from './RoofMeshViewer';
import { imageScanReview } from '@/app/lib/intelligence/structured-geometry/image-scan-review';
import type { State } from '@/app/lib/intelligence/owner-pilot/core';
export function ImageScanMeasurementReview({ state }: { state: State }) {
  const review = useMemo(() => {
    try {
      return { result: imageScanReview(state), error: '' };
    } catch {
      return {
        result: null,
        error: 'Image geometry could not be validated. Inspect the 2D overlay.',
      };
    }
  }, [state]);
  const r = review.result;
  return (
    <section className="qc-owner-card" id="qc-image-3d">
      <h2>3D Measurement Review — image scan</h2>
      <p>
        Uses the same first current calibrated scan as roofing requirements. This is a visual
        candidate only; it does not change the measurements, price or source. No extra AI request.
      </p>
      {review.error && <p className="qc-owner-warning">{review.error}</p>}
      {!r && !review.error && (
        <p>
          Complete the image scan and confirm a known dimension to preview supported roof geometry.
        </p>
      )}
      {r && (
        <>
          <p>
            {r.document?.faces.length ?? 0} / {r.plan.faces.length} identified faces reconstructed.
            Projected {r.projected.toFixed(3)} m² · scan gross{' '}
            {r.gross === null ? 'Not established' : `${r.gross.toFixed(3)} m²`}. No assurance of
            undiscovered roof sections.
          </p>
          <p className="qc-owner-warning">
            Common relative eave is a modelling hypothesis, not a measured elevation. Unknown lower
            roofs and concealed areas cannot be invented. Inspect the original plan and any
            elevations.
          </p>
          {r.reason && (
            <p role="status" className="qc-owner-warning">
              {r.reason}
            </p>
          )}
          {r.document && (
            <RoofMeshViewer
              document={r.document}
              held
              reference={(id) =>
                r.document!.faces.find((f) => f.id === id)?.sourceRefs.join(' · ') ??
                'Not established'
              }
            />
          )}
          <a href="#qc-image-plan" className="underline">
            Check original overlay and scale
          </a>{' '}
          ·{' '}
          <a href="#qc-roof-review" className="underline">
            Review measured requirements
          </a>
        </>
      )}
    </section>
  );
}
