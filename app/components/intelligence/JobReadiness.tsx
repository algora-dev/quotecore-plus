'use client';
import { QcButton } from '../ui/v2/QcButton';
import type { JobReadiness as Readiness } from '@/app/lib/intelligence/owner-pilot/job-readiness';
import type {
  ReviewTask,
  ReviewTaskActionRequest,
  ReviewTaskPacket,
} from '@/app/lib/intelligence/owner-pilot/review-tasks';

type Props = {
  readiness: Readiness;
  packet: ReviewTaskPacket | null;
  expanded: boolean;
  busy: boolean;
  onOverview: () => void;
  onReview: (request: ReviewTaskActionRequest) => void;
  openWorkspace?: () => void;
};

/**
 * Single consolidated, collapsed-by-default findings drawer (<details>).
 * Keeps precautions and optional scope exclusions in ONE place without
 * bombarding the roofer, while allowing 1-click Exclude / Dismiss / Restore.
 */
export function JobReadiness({
  readiness: r,
  packet,
  busy,
  onReview,
  openWorkspace,
}: Props) {
  const findings = [...r.required, ...r.suggested];
  const act = (task: ReviewTask, actionId: string) => {
    if (packet && !busy) onReview({ packetFingerprint: packet.fingerprint, taskId: task.id, actionId });
  };

  const row = (task: ReviewTask) => {
    const ignore = task.actions.find((a) => a.kind === 'ignore_scope' || a.kind === 'ignore_check');
    const primary = task.actions.find((a) => a !== ignore);
    return (
      <li key={task.id} className="qc-owner-line">
        <div>
          <strong>{task.title}</strong>
          <p style={{ margin: '2px 0 0', fontSize: 13 }}>{task.found}</p>
          <details>
            <summary style={{ fontSize: 12, padding: '4px 0' }}>Details</summary>
            <p style={{ fontSize: 13 }}>{task.reason}</p>
          </details>
        </div>
        <div className="qc-owner-finding-actions">
          {primary && packet && (
            <QcButton size="sm" disabled={busy} onClick={() => act(task, primary.id)}>
              {primary.label}
            </QcButton>
          )}
          {ignore && packet && (
            <QcButton
              size="sm"
              variant="ghost"
              disabled={busy}
              aria-label={`${ignore.label}: ${task.title}`}
              onClick={() => act(task, ignore.id)}
            >
              {ignore.kind === 'ignore_scope' ? 'Exclude from quote' : 'Dismiss'}
            </QcButton>
          )}
        </div>
      </li>
    );
  };

  const statusTone =
    r.status === 'ready'
      ? 'success'
      : r.status === 'preparing'
        ? 'accent'
        : r.canPrepareEstimate
          ? 'success'
          : 'warning';

  const conciseStatus =
    r.status === 'preparing'
      ? 'Preparing measurements…'
      : r.canPrepareEstimate
        ? 'Ready for quotation'
        : r.required.length > 0
          ? `${r.required.length} item${r.required.length === 1 ? '' : 's'} to confirm or exclude`
          : r.title;

  return (
    <section
      className="qc-owner-card qc-owner-readiness"
      aria-label="Job status and optional checks"
      data-readiness={r.status}
      style={{ padding: '14px 20px', gap: 8 }}
    >
      <div className="qc-owner-head" style={{ alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="qc-intel-pill" data-tone={statusTone}>
            {conciseStatus}
          </span>
        </div>
        {openWorkspace && (
          <QcButton disabled={busy} onClick={openWorkspace}>
            Open job workspace
          </QcButton>
        )}
      </div>

      {(findings.length > 0 || r.recorded.length > 0 || r.missingPreparation.length > 0) && (
        <details style={{ borderTop: '1px solid var(--qc-border-divider)', paddingTop: 4 }}>
          <summary style={{ fontSize: 13 }}>
            {findings.length > 0
              ? `Optional checks & exclusions (${findings.length})`
              : `Excluded & dismissed items (${r.recorded.length})`}
          </summary>
          <div className="qc-owner-form" style={{ marginTop: 10 }}>
            {r.missingPreparation.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                {r.missingPreparation.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            )}
            {findings.length > 0 && (
              <ul
                aria-label="Optional checks and unpriced items"
                className="qc-owner-form"
                style={{ listStyle: 'none', padding: 0, margin: 0 }}
              >
                {findings.map(row)}
              </ul>
            )}
            {r.recorded.length > 0 && (
              <details className="qc-owner-recorded-checks">
                <summary style={{ fontSize: 13 }}>
                  Excluded &amp; dismissed items ({r.recorded.length})
                </summary>
                <ul>
                  {r.recorded.map((task) => {
                    const restore = task.actions.find(
                      (a) => a.kind === 'restore_check' || a.kind === 'restore_scope',
                    );
                    return (
                      <li key={task.id} className="qc-owner-line">
                        <div>
                          <strong>{task.title}</strong>
                          <p style={{ fontSize: 13 }}>{task.resolutionSummary ?? task.found}</p>
                        </div>
                        {restore && (
                          <QcButton
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            aria-label={`Restore: ${task.title}`}
                            onClick={() => act(task, restore.id)}
                          >
                            Restore
                          </QcButton>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </details>
            )}
          </div>
        </details>
      )}
    </section>
  );
}
