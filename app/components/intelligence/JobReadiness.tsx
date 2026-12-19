'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import { JobReviewAssistant } from '../smart-assistant/v2/JobReviewAssistant';
import { onActiveSource } from '@/app/lib/smart-assistant/v2/job-review-wire';
import type { JobReadiness as Readiness } from '@/app/lib/intelligence/owner-pilot/job-readiness';
import type {
  ReviewTask,
  ReviewTaskActionRequest,
  ReviewTaskPacket,
} from '@/app/lib/intelligence/owner-pilot/review-tasks';

type Props = {
  readiness: Readiness;
  actionRequest?: number;
  packet: ReviewTaskPacket | null;
  expanded: boolean;
  busy: boolean;
  openCalibration?: () => void;
  onReview: (request: ReviewTaskActionRequest) => void;
  onReviewBatch?: (packetFingerprint: string, items: { taskId: string; actionId: string }[]) => void;
  openWorkspace?: () => void;
  takeoffAction?: React.ReactNode;
  saveForLater?: () => void;
  refresh?: () => void;
  workspaceSlug?: string;
  openMeasurements?: () => void;
  openPricing?: () => void;
};

type ReviewPanel = 'action' | 'suggested' | 'evidence';
export function JobReadiness({
  readiness: r,
  actionRequest = 0,
  packet,
  expanded,
  busy,
  onReview,
  onReviewBatch,
  openCalibration,
  openWorkspace,
  takeoffAction,
  saveForLater,
  refresh,
  workspaceSlug,
  openMeasurements,
  openPricing,
}: Props) {
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [assistant, setAssistant] = useState<{ packet: string; task: string | null; turn: number }>();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const findingRows = useRef(new Map<string, HTMLLIElement>());
  const scopeChecks=r.scopeChecks??[];
  const secondary=[...scopeChecks,...r.suggested];
  const suggestedCount = secondary.length + Number(r.pricingNotice);
  const preparation = r.status === 'preparing' ? [] : r.missingPreparation;
  const criticalCount = r.required.length + preparation.length;
  const criticalKey = actionRequest + ':' + r.required.map(task => task.id).join(',') + '|' + preparation.join('|');
  const [selection, setSelection] = useState<{key: string; panel: ReviewPanel | null}>();
  const requestedPanel = selection?.key === criticalKey ? selection.panel : criticalCount ? 'action' : null;
  const panel = requestedPanel === 'action' && !criticalCount || requestedPanel === 'suggested' && !suggestedCount ? null : requestedPanel;
  const [focusTask, setFocusTask] = useState<{id: string}>();
  useEffect(() => {
    if (focusTask) findingRows.current.get(focusTask.id)?.focus();
  }, [focusTask]);
  const tabs: {id: ReviewPanel; label: string; tone: string; count?: number}[] = [
    {id:'action', label:'Needs action', tone:criticalCount ? 'danger' : 'neutral', count:criticalCount},
    {id:'suggested', label:'Suggested checks', tone:'warning', count:suggestedCount},
    {id:'evidence', label:'Evidence & notes', tone:'neutral'},
  ];
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const packetFp = packet?.fingerprint ?? '';
  useEffect(() => {
    setSelectedIds([]);
    setNotes({});
    setAssistant(undefined);
  }, [packetFp]);

  const ask = (task?: ReviewTask) => packet?.assistant && (!task || onActiveSource(task, packet.assistant)) && (
    <QcButton size="sm" disabled={busy} aria-label={task ? 'Ask Smart Assistant about ' + task.title : 'Ask Smart Assistant'}
      onClick={event => {
        trigger.current = event.currentTarget;
        setAssistant(old => ({ packet: packetFp, task: task?.id ?? null, turn: (old?.turn ?? 0) + 1 }));
      }}>Ask Smart Assistant</QcButton>
  );
  function focusFinding(task: ReviewTask) {
    const destination = r.required.some(item => item.id === task.id) ? 'action'
      : r.recorded.some(item => item.id === task.id) ? 'evidence' : 'suggested';
    setSelection({key: criticalKey, panel: destination});
    setFocusTask({id: task.id});
  }

  const dismissible = secondary.flatMap((task) => {
    const ignore = task.actions.find((a) => a.kind === 'ignore_check') ?? task.actions.find((a) => a.kind === 'ignore_scope');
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
    if (packet && !busy) onReview({ packetFingerprint: packet.fingerprint, taskId: task.id, actionId, ...(actionId === 'not_applicable' ? { note: notes[task.id]?.trim() } : {}) });
  };

  const row = (task: ReviewTask) => {
    const ignore = task.actions.find((a) => a.kind === 'ignore_check') ?? task.actions.find((a) => a.kind === 'ignore_scope');
    const primary = task.actions.find((a) => a !== ignore);
    const checked = selectedIds.includes(task.id);
    const alternatives = task.actions.filter(action => action !== primary && action !== ignore);
    const visible = panel === 'action' ? r.required : secondary;
    const next = visible[visible.indexOf(task) + 1];
    return (
      <li key={task.id} className="qc-owner-line" tabIndex={-1} ref={node => { if(node) findingRows.current.set(task.id,node); else findingRows.current.delete(task.id); }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          {ignore && packet && onReviewBatch && dismissibleIds.includes(task.id) && (
            <input
              type="checkbox"
              aria-label={`Select ${task.title} to ${ignore.kind === "ignore_scope" ? "exclude" : "dismiss"}`}
              checked={checked}
              disabled={busy}
              onChange={(e) => toggleId(task.id, e.target.checked)}
              style={{ marginTop: 4 }}
            />
          )}
          <div>
            <strong>{task.title}</strong>
            <p style={{ margin: '2px 0 0', fontSize: 13 }}>{task.found}</p>
            <details open={expanded || undefined}>
              <summary style={{ fontSize: 12 }}>Evidence and actions</summary>
              <p style={{ fontSize: 13 }}>{task.reason}</p>
              {task.evidence.map((e, i) => <p key={i}>{e.label}</p>)}
              <ol>{task.how.map((step, i) => <li key={i}>{step}</li>)}</ol>
              {alternatives.some(a => a.kind === 'not_applicable') && (
                <label>Why this does not apply
                  <input className="qc-owner-input" maxLength={1000} value={notes[task.id] ?? ''}
                    onChange={e => setNotes(old => ({...old, [task.id]: e.target.value}))} />
                </label>
              )}
              <div className="qc-owner-actions">
                {alternatives.map(a => <QcButton key={a.id} size="sm" disabled={busy || a.kind === 'not_applicable' && !notes[task.id]?.trim()}
                  onClick={() => act(task,a.id)}>{a.label}</QcButton>)}
              </div>
            </details>
          </div>
        </div>
        <div className="qc-owner-finding-actions">
          {ask(task)}
          {expanded && next && <QcButton size="sm" onClick={() => focusFinding(next)}>Next check</QcButton>}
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

  const statusTone = r.status === 'preparing' ? 'accent' : r.partialDraft ? 'warning'
    : r.canPrepareEstimate ? 'success' : 'warning';
  const conciseStatus = r.status === 'preparing' ? 'Preparing measurements…'
    : r.partialDraft && openWorkspace ? 'Partial draft ready'
    : r.canPrepareEstimate ? 'Draft ready' : r.title;

  return (
    <section
      className="qc-owner-card qc-owner-readiness"
      aria-label="Job status and review checks"
      data-readiness={r.status}
      style={{ padding: '14px 20px', gap: 8 }}
    >
      <div className="qc-owner-head" style={{ alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="qc-intel-pill" data-tone={statusTone}>
            {conciseStatus}
          </span>
        </div>
        <div className="qc-owner-actions">
          {ask()}
          {saveForLater && <QcButton disabled={busy} onClick={saveForLater}>Save for later</QcButton>}
          {takeoffAction}
          {openWorkspace && <QcButton variant="primary" disabled={busy} onClick={openWorkspace}>Open editable draft</QcButton>}
        </div>
      </div>
      {packet?.assistant && assistant?.packet === packetFp && (
        <JobReviewAssistant key={assistant.turn} taskId={assistant.task} packet={packet}
          workspaceSlug={workspaceSlug} busy={busy} focusFinding={focusFinding}
          openEditor={act} openMeasurements={openMeasurements}
          close={() => { setAssistant(undefined); trigger.current?.focus(); }}
          refresh={refresh && (() => { setAssistant(undefined); refresh(); })} />
      )}
      <div className="qc-owner-actions qc-review-filter" role="group" aria-label="Review views">
        {tabs.filter(tab => tab.count === undefined || tab.count > 0).map(tab => <button key={tab.id} type="button" id={panelId + '-' + tab.id + '-toggle'}
          className="qc-intel-pill" data-tone={tab.tone} aria-expanded={panel === tab.id}
          aria-controls={panelId + '-' + tab.id}
          onClick={() => setSelection({key: criticalKey, panel: panel === tab.id ? null : tab.id})}>
          {tab.label}{!!tab.count && <span> ({tab.count})</span>}
        </button>)}
      </div>
      <div className="qc-review-findings" id={panelId + '-action'} hidden={panel !== 'action'}>
        {preparation.length > 0 && <ul className="qc-owner-form">
          {preparation.map(text => <li key={text}>{text}</li>)}
        </ul>}
        {r.required.length > 0 && <ul aria-label="Required checks" className="qc-owner-form">{r.required.map(row)}</ul>}
        {!criticalCount && <p>No action needed right now.</p>}
      </div>
      <div className="qc-review-findings" id={panelId + '-suggested'} hidden={panel !== 'suggested'}>
        <div className="qc-owner-form">
            {r.pricingNotice && <div className="qc-owner-line">
              <p>Review products and prices before preparing an estimate. You can open your draft now.</p>
              {openPricing && <QcButton size="sm" disabled={busy} onClick={openPricing}>Review products and prices</QcButton>}
            </div>}
            {r.suggested.length > 0 && <ul aria-label="Suggested checks" className="qc-owner-form">{r.suggested.map(row)}</ul>}
            {scopeChecks.length > 0 && <div className="qc-owner-form">
              <h3>Scope and measurement details</h3>
              <ul aria-label="Scope and measurement details" className="qc-owner-form">{scopeChecks.map(row)}</ul>
            </div>}
            {selectedCount > 0 && packet && onReviewBatch && (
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
                  Select all ({dismissibleIds.length}) · Exclusions change scope. Dismissals only hide advice.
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
        </div>
      </div>
      <div className="qc-review-findings" id={panelId + '-evidence'} hidden={panel !== 'evidence'}>
        <div className="qc-owner-actions">
          {openCalibration && <QcButton size="sm" onClick={openCalibration}>Drawing and scale evidence</QcButton>}
          {openMeasurements && <QcButton size="sm" onClick={openMeasurements}>Measured features</QcButton>}
        </div>
            {r.recorded.length > 0 && (
              <section className="qc-owner-recorded-checks">
                <h3>Recorded decisions ({r.recorded.length})</h3>
                <ul>
                  {r.recorded.map((task) => {
                    const restore = task.actions.find(
                      (a) => a.kind === 'restore_check' || a.kind === 'restore_scope',
                    );
                    return (
                      <li key={task.id} className="qc-owner-line" tabIndex={-1}
                        ref={node => { if (node) findingRows.current.set(task.id, node); else findingRows.current.delete(task.id); }}>
                        <div>
                          <strong>{task.title}</strong>
                          <p style={{ fontSize: 13 }}>{task.resolutionSummary ?? task.found}</p>
                        </div>
                        {ask(task)}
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
              </section>
            )}
      </div>
    </section>
  );
}
