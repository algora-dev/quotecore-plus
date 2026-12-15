'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import {
  REVIEW_DEPTHS, defaultReviewLayout, readReviewLayout, reviewLayoutKeys, reviewModules,
  type ReviewDepth, type ReviewLayout, type ReviewModule,
} from '@/app/lib/intelligence/owner-pilot/review-layout';
import type { ReviewStage } from '@/app/lib/intelligence/owner-pilot/review-stages';
import type { ReviewTaskPacket } from '@/app/lib/intelligence/owner-pilot/review-tasks';

export function useReviewLayout(workspace: string | undefined, packet: ReviewTaskPacket | null, firstJob?: boolean) {
  const keys = reviewLayoutKeys(workspace, packet?.actorId, packet?.jobId);
  const [layout, setLayout] = useState(() => defaultReviewLayout(firstJob));
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!keys) return;
    let saved: ReviewLayout | null = null;
    try { saved = readReviewLayout(sessionStorage.getItem(keys.job)); } catch {}
    try { saved ??= readReviewLayout(localStorage.getItem(keys.personal)); } catch {}
    setLayout(saved ?? defaultReviewLayout(firstJob));
  }, [keys?.job, firstJob]);

  function update(next: ReviewLayout) {
    setLayout(next);
    setNotice('');
    if (keys) {
      try { sessionStorage.setItem(keys.job, JSON.stringify(next)); }
      catch { setNotice('Browser storage is unavailable. This layout lasts until you leave the page.'); }
    }
  }

  function remember() {
    if (!keys) return;
    try {
      localStorage.setItem(keys.personal, JSON.stringify(layout));
      setNotice('Saved for your other jobs in this workspace on this browser.');
    } catch { setNotice('Browser storage is unavailable. Your default could not be saved.'); }
  }
  function change(depth: ReviewDepth) {
    update({ ...layout, depth, collapsed: depth === 'Detailed' ? [] : layout.collapsed });
  }
  function toggle(field: 'pinned' | 'collapsed', id: ReviewModule) {
    const list = layout[field];
    update({ ...layout, [field]: list.includes(id) ? list.filter(item => item !== id) : [id, ...list] });
  }
  return { layout, change, toggle, remember: keys ? remember : undefined, notice };
}

type LayoutControls = ReturnType<typeof useReviewLayout>;

export function ReviewHeader({ controls }: { controls: LayoutControls }) {
  const { layout, change, remember, notice } = controls;
  return (
    <header className="qc-owner-head qc-review-header">
      <div>
        <h2>Review results</h2>
        <p>Changing the view keeps your quantities, prices and approvals.</p>
      </div>
      <div>
        <div className="qc-owner-actions">
          <div className="qc-owner-actions qc-review-depth" role="group" aria-label="Review detail">
            {REVIEW_DEPTHS.map(depth => (
              <QcButton key={depth} size="sm" variant={layout.depth === depth ? 'secondary' : 'ghost'}
                aria-pressed={layout.depth === depth} onClick={() => change(depth)}>{depth}</QcButton>
            ))}
          </div>
          {remember && <QcButton size="sm" onClick={remember}>Remember for me</QcButton>}
        </div>
        <small role="status">{notice || 'This job only until you save a default on this browser.'}</small>
      </div>
    </header>
  );
}

type SectionContent = { summary: string; action: string; body?: ReactNode };
type Props = {
  controls: LayoutControls;
  candidate: boolean;
  packet: ReviewTaskPacket | null;
  sections: Record<ReviewModule, SectionContent>;
  open: (target: ReviewStage) => void;
};

/** Cards link to the existing editors. Only cheap evidence is expanded here.
 * Required findings and unpriced quantities live outside these controls. */
export function ReviewResults({ controls, candidate, sections, open, packet }: Props) {
  const { layout, change, toggle } = controls;
  const minimal = layout.depth === 'Minimal';
  const modules = reviewModules(layout, candidate);
  return (
    <section aria-label="Result sections" className="qc-review-modules">
      {modules.filter(module => !minimal || module.pinned).map(module => {
        const content = sections[module.id];
        const checks = packet?.tasks.filter(t => t.status !== 'resolved' && module.tasks.some(kind => kind === t.kind) && t.id !== 'estimate:review').length;
        const detailed = layout.depth === 'Detailed';
        return (
          <article key={module.id} className="qc-owner-card qc-review-module">
            <div className="qc-owner-head">
              <h3>{module.title}</h3>
              <div className="qc-owner-actions">
                <QcButton size="sm" aria-pressed={module.pinned} aria-label={(module.pinned ? 'Unpin ' : 'Pin ') + module.title}
                  onClick={() => toggle('pinned', module.id)}>{module.pinned ? 'Unpin' : 'Pin'}</QcButton>
                <QcButton size="sm" aria-expanded={!module.collapsed} aria-label={(module.collapsed ? 'Expand ' : 'Collapse ') + module.title}
                  onClick={() => toggle('collapsed', module.id)}>{module.collapsed ? 'Expand' : 'Collapse'}</QcButton>
              </div>
            </div>
            {!module.collapsed && <>
              <p>{content.summary}{checks ? ' · ' + checks + (checks === 1 ? ' check' : ' checks') : ''}</p>
              {detailed && content.body}
              <div className="qc-owner-actions">
                <QcButton size="sm" onClick={() => open(module.target)}>{content.action}</QcButton>
              </div>
            </>}
          </article>
        );
      })}
      {minimal && <div className="qc-owner-actions">
        <QcButton onClick={() => change('Detailed')}>Show all details</QcButton>
        <QcButton onClick={() => open('quote')}>Go to quote actions</QcButton>
      </div>}
    </section>
  );
}
