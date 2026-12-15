'use client';
import { useEffect, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import { isHardTransferBlocker, type JobReadiness as Readiness } from '@/app/lib/intelligence/owner-pilot/job-readiness';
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
  onReviewBatch?: (packetFingerprint: string, items: { taskId: string; actionId: string }[]) => void;
  openWorkspace?: () => void;
};

/**
 * Single consolidated, collapsed-by-default findings drawer (<details>).
 * Keeps precautions and optional scope exclusions in ONE place without
 * bombarding the roofer, with multi-select checkboxes to dismiss/exclude in bulk.
 */
export function JobReadiness({
  readiness: r,
  packet,
  busy,
  onReview,
  onReviewBatch,
  openWorkspace,
}: Props) {
  const findings = [...r.required, ...r.suggested];
  const hardBlockers = r.required.filter(isHardTransferBlocker);
  const optionalFindings = findings.filter((t) => !isHardTransferBlocker(t));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const packetFp = packet?.fingerprint ?? '';
  useEffect(() => {
    setSelectedIds([]);
  }, [packetFp]);

  const dismissible = optionalFindings.flatMap((task) => {
    const ignore =
      task.actions.find((a) => a.kind === 'ignore_check') ??
      task.actions.find((a) => a.kind === 'ignore_scope');
    return ignore ? [{ task, actionId: ignore.id }] : [];
  });
  const dismissibleIds = dismissible.map((d) => d.task.id);
  const selectedCount = selectedIds.filter((id) => dismissibleIds.includes(id)).length;
  const allSelected = dismissibleIds.length > 0 && selectedCount === dismissibleIds.length;

  const toggleId = (id: string, checked: boolean) => {
    setSelectedIds((old) => (checked ? [...new Set([...old, id])] : old.filter((x) => x !== id)));
  };
  const toggleAll = (checked: boolean) => {
    setSelectedIds(checked ? dismissibleIds : []);
  };
  const runBatchDismiss = () => {
    if (!packet || busy || !selectedCount || !onReviewBatch) return;
    const chosen = dismissible
      .filter((d) => selectedIds.includes(d.task.id))
      .map((d) => ({ taskId: d.task.id, actionId: d.actionId }));
    if (chosen.length) {
      setSelectedIds([]);
      onReviewBatch(packet.fingerprint, chosen);
    }
  };

  const act = (task: ReviewTask, actionId: string) => {
    if (packet && !busy) onReview({ packetFingerprint: packet.fingerprint, taskId: task.id, actionId });
  };

  const row = (task: ReviewTask) => {
    const ignore =
      task.actions.find((a) => a.kind === 'ignore_check') ??
      task.actions.find((a) => a.kind === 'ignore_scope');
    const primary = task.actions.find((a) => a !== ignore);
    const checked = selectedIds.includes(task.id);
    return (
      <li key={task.id} className="qc-owner-line">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          {ignore && packet && onReviewBatch && (
            <input
              type="checkbox"
              aria-label={`Select ${task.title} for bulk exclusion`}
              checked={checked}
              disabled={busy}
              onChange={(e) => toggleId(task.id, e.target.checked)}
              style={{ marginTop: 4 }}
            />
          )}
          <div>
            <strong>{task.title}</strong>
            <p style={{ margin: '2px 0 0', fontSize: 13 }}>{task.found}</p>
            <details>
              <summary style={{ fontSize: 12, padding: '4px 0' }}>Details</summary>
              <p style={{ fontSize: 13 }}>{task.reason}</p>
            </details>
          </div>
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
              {ignore.kind === 'ignore_scope' ? 'Exclude' : 'Dismiss'}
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

      {hardBlockers.length > 0 && (
        <div className="qc-intel-blocker-strip" role="alert">
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
            {hardBlockers.map((task) => {
              const primary = task.actions[0];
              return (
                <li key={task.id} className="qc-intel-blocker-row">
                  <div>
                    <strong>{task.title}</strong>
                    <span className="qc-intel-blocker-detail"> — {task.found}</span>
                  </div>
                  {primary && packet && (
                    <QcButton size="sm" variant="primary" disabled={busy} onClick={() => act(task, primary.id)}>
                      {primary.label}
                    </QcButton>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {(optionalFindings.length > 0 || r.recorded.length > 0 || r.missingPreparation.length > 0) && (
        <details style={{ borderTop: '1px solid var(--qc-border-divider)', paddingTop: 4 }}>
          <summary style={{ fontSize: 13 }}>
            {optionalFindings.length > 0
              ? `Optional checks & exclusions (${optionalFindings.length})`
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
            {dismissibleIds.length > 1 && packet && onReviewBatch && (
              <div
                className="qc-owner-actions"
                style={{
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--qc-bg-subtle)',
                  border: '1px solid var(--qc-border-divider)',
                }}
              >
                <label className="qc-owner-check" style={{ fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    disabled={busy}
                    onChange={(e) => toggleAll(e.target.checked)}
                  />
                  Select all ({dismissibleIds.length}) · Exclusions update scope; dismissals hide advice
                </label>
                <QcButton
                  size="sm"
                  variant="primary"
                  disabled={busy || selectedCount === 0}
                  onClick={runBatchDismiss}
                >
                  Exclude / dismiss selected ({selectedCount})
                </QcButton>
              </div>
            )}
            {optionalFindings.length > 0 && (
              <ul
                aria-label="Optional checks and unpriced items"
                className="qc-owner-form"
                style={{ listStyle: 'none', padding: 0, margin: 0 }}
              >
                {optionalFindings.map(row)}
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
