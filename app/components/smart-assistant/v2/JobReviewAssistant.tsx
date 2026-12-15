'use client';
import { useEffect, useRef, useState } from 'react';
import { QcButton, QcLinkButton } from '@/app/components/ui/v2/QcButton';
import type { JobAnswer, JobQuestion } from '@/app/lib/intelligence/owner-pilot/job-assistant';
import type { ReviewTask, ReviewTaskPacket } from '@/app/lib/intelligence/owner-pilot/review-tasks';
import { checkedJobAnswer, reviewEditor } from '@/app/lib/smart-assistant/v2/job-review-wire';
import { request } from './client';

type Props = {
  packet: ReviewTaskPacket;
  taskId: string | null;
  workspaceSlug?: string;
  busy: boolean;
  focusFinding: (task: ReviewTask) => void;
  openEditor: (task: ReviewTask, actionId: string) => void;
  openMeasurements?: () => void;
  close: () => void;
  refresh?: () => void;
};

export function JobReviewAssistant({ packet, taskId, workspaceSlug, busy, focusFinding, openEditor, openMeasurements, close, refresh }: Props) {
  const [answer, setAnswer] = useState<JobAnswer>();
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const panel = useRef<HTMLElement>(null);
  const pending = useRef<AbortController | null>(null);
  const context = packet.assistant!;
  const selected = packet.tasks.find(t => t.id === taskId);
  const loading = !error && !answer;
  async function ask(intent: JobQuestion) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setAnswer(undefined);
    setError('');
    try {
      const result = await request('/api/smart-assistant/v2/job-review', {
        context, taskId, intent, ...(intent === 'ask' ? { question: question.trim() } : {}),
      }, controller.signal);
      if (!controller.signal.aborted) setAnswer(checkedJobAnswer(packet, taskId, result.answer));
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Refresh the job and try again.');
    }
  }
  useEffect(() => {
    panel.current?.focus();
    void ask(taskId ? 'explain' : 'inspect');
    return () => pending.current?.abort();
  }, [packet.fingerprint, taskId]);
  return (
    <section className="qc-owner-card qc-owner-form" aria-label="Smart Assistant for this job"
      tabIndex={-1} ref={panel} onKeyDown={event => { if (event.key === 'Escape') close(); }}>
      <div className="qc-owner-head">
        <div>
          <h3>Smart Assistant · {selected?.title ?? 'This job'}</h3>
          <p>Review {context.revision} · Active drawing{context.page ? ' · Page ' + context.page : ''}</p>
        </div>
        <QcButton size="sm" onClick={close}>Close</QcButton>
      </div>
      <p>Questions are matched to the saved review without an AI call. Asking changes nothing and leaves no chat history.</p>
      {loading && <p role="status">Checking the current drawing and review…</p>}
      {error && <div role="alert">
        <p>{error}</p>
        {refresh && <QcButton disabled={busy} onClick={refresh}>Refresh this job</QcButton>}
      </div>}
      {answer && <div className="qc-owner-form" aria-live="polite">
        <p>{answer.summary}</p>
        {answer.measurements && <div>
          <strong>Candidate areas · Before approval</strong>
          {answer.measurements.map(q => <p key={q.basis}>
            {q.basis === 'projected-area' ? 'Plan area before pitch' : q.basis === 'gross-surface' ? 'Gross roof surface' : 'Modelled net surface'}
            {' · '}{q.value === null ? 'Unknown' : q.value.toLocaleString(undefined, { maximumFractionDigits: 3 }) + ' m²'}
          </p>)}
          {openMeasurements && <QcButton size="sm" onClick={openMeasurements}>Show measurements</QcButton>}
        </div>}
        {answer.references.map(ref => {
          const task = packet.tasks.find(t => t.id === ref.taskId)!;
          const editor = ref.editor ? reviewEditor(task) : undefined;
          return <article key={ref.taskId} className="qc-owner-form">
            <strong>{task.title} · {ref.status === 'held' ? 'Needs information' : ref.status === 'resolved' ? 'Recorded' : 'Review'}</strong>
            <p>{ref.found} {ref.reason}</p>
            {!!ref.next.length && <ol className="list-decimal pl-5">{ref.next.map((step, i) => <li key={i}>{step}</li>)}</ol>}
            <div className="qc-owner-actions">
              <QcButton size="sm" onClick={() => focusFinding(task)}>Show finding</QcButton>
              {editor && <QcButton disabled={busy} size="sm" variant="secondary"
                onClick={() => openEditor(task, editor.id)}>{editor.label}</QcButton>}
            </div>
          </article>;
        })}
        {answer.interview && workspaceSlug && <div className="qc-owner-actions">
          <QcLinkButton href={`/${encodeURIComponent(workspaceSlug)}/assistant?bip=interview&topic=quantity-column`}>
            Review personal quote preference
          </QcLinkButton>
        </div>}
      </div>}
      {!error && <>
        <div className="qc-owner-actions">
          <QcButton size="sm" disabled={busy || loading} onClick={() => void ask('explain')}>Why does this need review?</QcButton>
          <QcButton size="sm" disabled={busy || loading} onClick={() => void ask('correction')}>How can I fix this?</QcButton>
          <QcButton size="sm" disabled={busy || loading} onClick={() => void ask('teaching')}>Preferences for future quotes</QcButton>
        </div>
        <form className="qc-owner-actions" onSubmit={e => { e.preventDefault(); if (question.trim() && !busy && !loading) void ask('ask'); }}>
          <label className="flex-1">Ask about {selected ? 'this finding' : 'current checks'}
            <input className="qc-owner-input text-base md:text-sm" maxLength={480} value={question}
              onChange={e => setQuestion(e.target.value)} placeholder="What is blocking pricing?" />
          </label>
          <QcButton type="submit" variant="primary" disabled={busy || loading || !question.trim()}>Ask</QcButton>
        </form>
      </>}
    </section>
  );
}
