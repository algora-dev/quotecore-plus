'use client';
import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { QcButton } from '../ui/v2/QcButton';
import { QcIcon } from '../ui/v2/QcIcon';
import type { State } from '@/app/lib/intelligence/owner-pilot/core';

export type DashboardJobRow = {
  id: string;
  revision: number;
  state: State;
  updated_at: string;
};

type FilterKey = 'all' | 'ready' | 'in_progress' | 'needs_drawing';
type SortKey = 'updated' | 'oldest' | 'name';

function jobStage(job: DashboardJobRow): {
  bucket: Exclude<FilterKey, 'all'>;
  label: string;
  tone: 'neutral' | 'success' | 'warning' | 'accent';
  detail: string;
} {
  const s = job.state;
  const hasCostReview =
    !!s.roofCostReview &&
    !s.roofCostReview.revokedAt &&
    s.roofCostReview.jobRevision + 1 === job.revision;
  const hasMeasurements = !!(
    s.pdfEvidence?.selection ||
    s.structured?.document?.faces.length ||
    s.calibration
  );
  const hasDrawing = !!(s.source || s.structured);

  if (hasCostReview) {
    return {
      bucket: 'ready',
      label: 'Ready for Job Space',
      tone: 'success',
      detail: 'Pricing reviewed — ready to open as a draft quote',
    };
  }
  if (hasMeasurements) {
    return {
      bucket: 'in_progress',
      label: 'Measurements ready',
      tone: 'accent',
      detail: s.roofScopeHistory?.length
        ? 'Scope reviewed — ready for pricing'
        : 'Plan measured — ready for scope & pricing',
    };
  }
  if (hasDrawing) {
    return {
      bucket: 'in_progress',
      label: 'Drawing uploaded',
      tone: 'warning',
      detail: s.source?.name
        ? `${s.source.name} — select roof plan`
        : 'Model uploaded — inspect geometry',
    };
  }
  return {
    bucket: 'needs_drawing',
    label: 'Awaiting drawings',
    tone: 'neutral',
    detail: 'Upload a PDF plan or image to start extraction',
  };
}

function relativeTime(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 60_000) return 'Just now';
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

interface Props {
  workspaceSlug: string;
  jobs: DashboardJobRow[];
  busy: boolean;
  newJobOpen: boolean;
  onToggleNewJob: (open: boolean) => void;
  title: string;
  scope: string;
  onTitleChange: (v: string) => void;
  onScopeChange: (v: string) => void;
  onCreateJob: () => void;
  onOpenJob: (id: string) => void;
  onRefresh: () => void;
  onOpenKnowledge: () => void;
  onOpenBip: () => void;
  monthlyUsage?: { used: number; limit: number } | null;
}

/**
 * Job-Spaces-style Intelligence Dashboard covering all active Intelligence
 * jobs, summary stats, search/status filtering, and quick creation.
 */
export function IntelligenceDashboard({
  workspaceSlug,
  jobs,
  busy,
  newJobOpen,
  onToggleNewJob,
  title,
  scope,
  onTitleChange,
  onScopeChange,
  onCreateJob,
  onOpenJob,
  onRefresh,
  onOpenKnowledge,
  onOpenBip,
  monthlyUsage,
}: Props) {
  const id = useId();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [sort, setSort] = useState<SortKey>('updated');

  const counts = useMemo(() => {
    let ready = 0;
    let inProgress = 0;
    let needsDrawing = 0;
    for (const j of jobs) {
      const b = jobStage(j).bucket;
      if (b === 'ready') ready++;
      else if (b === 'in_progress') inProgress++;
      else needsDrawing++;
    }
    return { total: jobs.length, ready, inProgress, needsDrawing };
  }, [jobs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = jobs.filter((j) => {
      const stage = jobStage(j);
      if (filter !== 'all' && stage.bucket !== filter) return false;
      if (!q) return true;
      return (
        j.state.title.toLowerCase().includes(q) ||
        j.state.scope.toLowerCase().includes(q) ||
        (j.state.source?.name ?? '').toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sort === 'name') return a.state.title.localeCompare(b.state.title);
      if (sort === 'oldest') return Date.parse(a.updated_at) - Date.parse(b.updated_at);
      return Date.parse(b.updated_at) - Date.parse(a.updated_at);
    });
  }, [jobs, search, filter, sort]);

  return (
    <section className="qc-intel-dashboard" aria-labelledby={`${id}-dash`}>
      <div className="qc-intel-stats" aria-label="Intelligence summary">
        <button
          type="button"
          className={`qc-intel-stat${filter === 'all' ? ' is-active' : ''}`}
          onClick={() => setFilter('all')}
        >
          <span className="qc-intel-stat-label">All jobs</span>
          <strong className="qc-intel-stat-value">{counts.total}</strong>
        </button>
        <button
          type="button"
          className={`qc-intel-stat${filter === 'ready' ? ' is-active' : ''}`}
          onClick={() => setFilter('ready')}
        >
          <span className="qc-intel-stat-label">Ready for Job Space</span>
          <strong className="qc-intel-stat-value" data-tone="success">
            {counts.ready}
          </strong>
        </button>
        <button
          type="button"
          className={`qc-intel-stat${filter === 'in_progress' ? ' is-active' : ''}`}
          onClick={() => setFilter('in_progress')}
        >
          <span className="qc-intel-stat-label">In progress</span>
          <strong className="qc-intel-stat-value" data-tone="accent">
            {counts.inProgress}
          </strong>
        </button>
        <button
          type="button"
          className={`qc-intel-stat${filter === 'needs_drawing' ? ' is-active' : ''}`}
          onClick={() => setFilter('needs_drawing')}
        >
          <span className="qc-intel-stat-label">Awaiting drawings</span>
          <strong className="qc-intel-stat-value">{counts.needsDrawing}</strong>
        </button>
      </div>

      <div className="qc-owner-card">
        <div className="qc-owner-line">
          <div>
            <h2 id={`${id}-dash`}>
              Intelligence jobs{' '}
              {monthlyUsage && monthlyUsage.limit > 0 && (
                <span
                  className="qc-intel-pill"
                  data-tone={monthlyUsage.used >= monthlyUsage.limit ? 'warning' : 'accent'}
                  style={{ verticalAlign: 'middle', marginLeft: 6 }}
                >
                  {monthlyUsage.used} / {monthlyUsage.limit} jobs this month
                </span>
              )}
            </h2>
            <p>
              Upload plans, confirm measurements &amp; pricing, then open directly in Job Space.
            </p>
          </div>
          <div className="qc-owner-actions">
            <Link
              href={`/${workspaceSlug}/job-spaces`}
              prefetch={false}
              className="qc-button"
              data-qc-variant="ghost"
            >
              <QcIcon name="folder" />
              Job Spaces
            </Link>
            <QcButton disabled={busy} onClick={onRefresh}>
              Refresh
            </QcButton>
            <QcButton variant="primary" disabled={busy} onClick={() => onToggleNewJob(!newJobOpen)}>
              {newJobOpen ? 'Cancel' : '+ New Intelligence job'}
            </QcButton>
          </div>
        </div>

        {newJobOpen && (
          <form
            className="qc-intel-new-job"
            onSubmit={(e) => {
              e.preventDefault();
              onCreateJob();
            }}
          >
            <h3>Start a new Intelligence job</h3>
            <label>
              Job name / address
              <input
                required
                maxLength={120}
                className="qc-owner-input"
                value={title}
                onChange={(e) => onTitleChange(e.target.value)}
                placeholder="e.g. Lot 7 — 42 Ocean View Rd"
              />
            </label>
            <label>
              What should Intelligence measure and price?
              <textarea
                required
                maxLength={4000}
                className="qc-owner-input"
                rows={2}
                value={scope}
                onChange={(e) => onScopeChange(e.target.value)}
              />
            </label>
            <div className="qc-owner-actions">
              <QcButton type="submit" variant="primary" disabled={busy || !title.trim()}>
                Create &amp; upload drawings
              </QcButton>
              <QcButton type="button" disabled={busy} onClick={() => onToggleNewJob(false)}>
                Cancel
              </QcButton>
            </div>
          </form>
        )}

        <div className="qc-intel-toolbar">
          <input
            type="search"
            className="qc-owner-input qc-intel-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by job name, scope, or drawing filename…"
            aria-label="Search Intelligence jobs"
          />
          <select
            className="qc-owner-input qc-intel-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            aria-label="Sort jobs"
          >
            <option value="updated">Recently updated</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Job name (A–Z)</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="qc-intel-empty">
            <strong>{jobs.length === 0 ? 'No Intelligence jobs yet' : 'No matching jobs'}</strong>
            <p>
              {jobs.length === 0
                ? 'Start a job and drag in your PDF drawings to extract roof measurements and pricing.'
                : 'Try clearing your search or choosing a different status filter.'}
            </p>
            {jobs.length === 0 ? (
              <QcButton variant="primary" disabled={busy} onClick={() => onToggleNewJob(true)}>
                + New Intelligence job
              </QcButton>
            ) : (
              <QcButton
                onClick={() => {
                  setSearch('');
                  setFilter('all');
                }}
              >
                Clear filters
              </QcButton>
            )}
          </div>
        ) : (
          <ul className="qc-intel-job-list" aria-label="Intelligence jobs">
            {filtered.map((j) => {
              const stage = jobStage(j);
              return (
                <li key={j.id}>
                  <button
                    type="button"
                    className="qc-intel-job-row"
                    disabled={busy}
                    onClick={() => onOpenJob(j.id)}
                  >
                    <div className="qc-intel-job-main">
                      <strong>{j.state.title}</strong>
                      <span>{stage.detail}</span>
                    </div>
                    <span className="qc-intel-pill" data-tone={stage.tone}>
                      {stage.label}
                    </span>
                    <span className="qc-intel-job-time">{relativeTime(j.updated_at)}</span>
                    <span className="qc-intel-chevron" aria-hidden="true">
                      →
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="qc-intel-quick-links">
        <button type="button" className="qc-intel-quick-card" onClick={onOpenBip}>
          <strong>Business Intelligence Profile (BIP)</strong>
          <span>
            Upload past quotes &amp; supplier price sheets so Intelligence learns how you price.
          </span>
        </button>
        <button type="button" className="qc-intel-quick-card" onClick={onOpenKnowledge}>
          <strong>Teach Intelligence</strong>
          <span>Add company quoting rules and roofing preferences for future jobs.</span>
        </button>
      </div>
    </section>
  );
}
