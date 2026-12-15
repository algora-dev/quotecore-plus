'use client';
import {QcButton} from '../ui/v2/QcButton';

interface IntelligenceLoadingOverlayProps {
  message: string;
  saveForLater?: () => void;
}

/**
 * Visible, reassuring loading screen whenever Intelligence is uploading,
 * extracting drawings, analysing geometry, pricing, or creating a Job Space draft.
 */
export function IntelligenceLoadingOverlay({ message, saveForLater }: IntelligenceLoadingOverlayProps) {
  if (!message) return null;

  return (
    <div className="qc-intel-loader-backdrop" role="status" aria-live="polite" aria-busy="true">
      <div className="qc-intel-loader-card">
        <div className="qc-intel-spinner" aria-hidden="true" />
        <div className="qc-intel-loader-copy">
          <strong>{message}</strong>
          <p>
            Intelligence is working on your job. This may take a few seconds—please keep this tab
            open.
          </p>
        </div>
        <div className="qc-intel-progress-track" aria-hidden="true">
          <div className="qc-intel-progress-bar" />
        </div>
        {saveForLater && <QcButton onClick={saveForLater}>Save for later</QcButton>}
      </div>
    </div>
  );
}
