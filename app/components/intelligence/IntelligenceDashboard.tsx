'use client';
import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { QcButton } from '../ui/v2/QcButton';
import { QcIcon } from '../ui/v2/QcIcon';
import { IntelligenceDropzone } from './IntelligenceDropzone';
import { roofScopeGroups, type RoofScopeGroup } from '@/app/lib/intelligence/roofing/intake-scope';
import type { State } from '@/app/lib/intelligence/owner-pilot/core';
import type { OwnerJobSummary } from '@/app/lib/intelligence/owner-pilot/client-result';
import type { LinkedWorkspaceSummary } from '@/app/lib/intelligence/owner-pilot/native-workspace';

export type DashboardJobRow = {
  id: string;
  revision: number;
  state: State;
  updated_at: string;
  summary?: OwnerJobSummary;
};

type FilterKey = 'active' | 'ready' | 'in_progress' | 'archived';
type SortKey = 'updated' | 'oldest' | 'name';

function jobStage(job: DashboardJobRow): {
  archived: boolean;
  ready: boolean;
  label: string;
  tone: 'neutral' | 'success' | 'warning' | 'accent';
  detail: string;
} {
  const s = job.state;
  const statusText = job.summary?.status ?? '';
  const isArchived = !!(s.archivedAt || job.summary?.archived || statusText === 'Archived');

  if (isArchived) {
    return {
      archived: true,
      ready: false,
      label: 'Archived',
      tone: 'neutral',
      detail: s.source?.name ?? 'Saved in archive',
    };
  }

  const isPrepared =
    statusText === 'Prepared for review' ||
    statusText === 'Review recorded' ||
    !!(
      s.roofCostReview &&
      !s.roofCostReview.revokedAt &&
      s.roofCostReview.jobRevision + 1 === job.revision
    );

  if (isPrepared) {
    return {
      archived: false,
      ready: true,
      label: 'Ready to review',
      tone: 'success',
      detail: s.source?.name ? `${s.source.name} · Measurements & pricing ready` : 'Measurements & pricing ready',
    };
  }

  if (statusText === 'Preparation saved in progress' || statusText === 'Preparation paused') {
    return {
      archived: false,
      ready: false,
      label: statusText === 'Preparation paused' ? 'Paused' : 'In progress',
      tone: 'accent',
      detail: s.source?.name ?? 'Click to resume preparation',
    };
  }

  if (s.source || s.structured || (job.summary?.sourceCount ?? 0) > 0) {
    return {
      archived: false,
      ready: false,
      label: 'In progress',
      tone: 'accent',
      detail: s.source?.name ?? `${job.summary?.sourceCount ?? 1} drawing(s) uploaded`,
    };
  }

  return {
    archived: false,
    ready: false,
    label: 'Needs drawings',
    tone: 'warning',
    detail: 'Open to upload roof plans',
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
  linkedWorkspaces?: Record<string, LinkedWorkspaceSummary>;
  busy: boolean;
  agentEnabled: boolean;
  agentLive: boolean;
  newJobOpen: boolean;
  onToggleNewJob: (open: boolean) => void;
  draftFiles: File[];
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (index: number) => void;
  title: string;
  scope: string;
  onTitleChange: (v: string) => void;
  onScopeChange: (v: string) => void;
  scopeGroups: RoofScopeGroup[];
  onToggleScopeGroup: (group: RoofScopeGroup, checked: boolean) => void;
  intakeMode: 'native' | 'agent';
  onIntakeModeChange: (mode: 'native' | 'agent') => void;
  intakeConsent: boolean;
  onIntakeConsentChange: (checked: boolean) => void;
  onSubmitNewJob: (saveOnly?: boolean) => void;
  onOpenJob: (id: string) => void;
  onArchiveJob: (job: DashboardJobRow, archived: boolean) => void;
  onDeleteJob: (job: DashboardJobRow) => void;
  onRefresh: () => void;
}

export function IntelligenceDashboard({
  workspaceSlug,
  jobs,
  linkedWorkspaces = {},
  busy,
  agentEnabled,
  agentLive,
  newJobOpen,
  onToggleNewJob,
  draftFiles,
  onAddFiles,
  onRemoveFile,
  title,
  scope,
  onTitleChange,
  onScopeChange,
  scopeGroups,
  onToggleScopeGroup,
  intakeMode,
  onIntakeModeChange,
  intakeConsent,
  onIntakeConsentChange,
  onSubmitNewJob,
  onOpenJob,
  onArchiveJob,
  onDeleteJob,
  onRefresh,
}: Props) {
  const id = useId();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKey>('active');
  const [sort, setSort] = useState<SortKey>('updated');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const counts = useMemo(() => {
    let active = 0;
    let ready = 0;
    let inProgress = 0;
    let archived = 0;
    for (const j of jobs) {
      const st = jobStage(j);
      if (st.archived) {
        archived++;
      } else {
        active++;
        if (st.ready) ready++;
        else inProgress++;
      }
    }
    return { active, ready, inProgress, archived };
  }, [jobs]);

  const showUploadBox = newJobOpen || counts.active === 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = jobs.filter((j) => {
      const st = jobStage(j);
      if (filter === 'archived') {
        if (!st.archived) return false;
      } else {
        if (st.archived) return false;
        if (filter === 'ready' && !st.ready) return false;
        if (filter === 'in_progress' && st.ready) return false;
      }
      if (!q) return true;
      return (
        j.state.title.toLowerCase().includes(q) ||
        (j.state.source?.name ?? '').toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sort === 'name') return a.state.title.localeCompare(b.state.title);
      if (sort === 'oldest') return Date.parse(a.updated_at) - Date.parse(b.updated_at);
      return Date.parse(b.updated_at) - Date.parse(a.updated_at);
    });
  }, [jobs, search, filter, sort]);

  const canSubmit =
    !busy &&
    draftFiles.length > 0 &&
    scopeGroups.length > 0 &&
    !(agentEnabled && agentLive && intakeMode === 'agent' && !intakeConsent);

  return (
    <section className="qc-intel-dashboard" aria-labelledby={`${id}-dash`}>
      {/* Step 1: Clean Drag-and-Drop Upload Front Door */}
      <div className="qc-owner-card">
        <div className="qc-owner-line" style={{ borderBottom: showUploadBox ? undefined : 0, paddingBottom: showUploadBox ? undefined : 0 }}>
          <div>
            <h2 id={`${id}-dash`}>Upload roof plans</h2>
            <p>Drop a PDF or drawing file to measure, price, and prepare your quote automatically.</p>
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
            {counts.active > 0 && (
              <QcButton
                variant={showUploadBox ? 'ghost' : 'primary'}
                disabled={busy}
                onClick={() => onToggleNewJob(!showUploadBox)}
              >
                {showUploadBox ? 'Hide upload' : '+ New job'}
              </QcButton>
            )}
          </div>
        </div>

        {showUploadBox && (
          <form
            className="qc-owner-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) onSubmitNewJob();
            }}
          >
            <IntelligenceDropzone
              label="Drop your roof plans or drawings here"
              hint="PDF building consent sets, roof plans, PNG/JPEG images, or DXF files"
              accept={
                agentEnabled
                  ? '.pdf,.png,.jpg,.jpeg,.dxf,.ifc,.txt,.csv,.docx,.xlsx'
                  : 'application/pdf,.pdf,image/png,image/jpeg,.png,.jpg,.jpeg'
              }
              multiple={agentEnabled}
              disabled={busy}
              onFiles={onAddFiles}
            />

            {draftFiles.length > 0 && (
              <div className="qc-intel-file-chips" aria-label="Selected files">
                {draftFiles.map((f, i) => (
                  <span className="qc-intel-file-chip" key={`${i}:${f.name}`}>
                    <strong>{f.name}</strong>
                    <small>({(f.size / 1048576).toFixed(1)} MB)</small>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Remove ${f.name}`}
                      onClick={() => onRemoveFile(i)}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}

            <details>
              <summary>Optional: job name, scope &amp; AI options</summary>
              <div className="qc-owner-form" style={{ marginTop: 10 }}>
                <label>
                  Job name (defaults to file name)
                  <input
                    maxLength={120}
                    className="qc-owner-input"
                    disabled={busy}
                    value={title}
                    onChange={(e) => onTitleChange(e.target.value)}
                    placeholder="e.g. Lot 7 Eccles Green"
                  />
                </label>
                <label>
                  Extra notes for this job
                  <textarea
                    maxLength={3000}
                    className="qc-owner-input"
                    rows={2}
                    disabled={busy}
                    value={scope}
                    onChange={(e) => onScopeChange(e.target.value)}
                    placeholder="Optional — e.g. exclude garage or use Colorsteel Endura 0.40mm"
                  />
                </label>
                <fieldset>
                  <legend style={{ fontSize: 13, marginBottom: 4 }}>Work to include</legend>
                  <div className="qc-owner-scope">
                    {roofScopeGroups.map(([gid, label]) => (
                      <label
                        key={gid}
                        className="qc-owner-scope-choice"
                        data-selected={scopeGroups.includes(gid)}
                      >
                        <input
                          type="checkbox"
                          checked={scopeGroups.includes(gid)}
                          disabled={busy}
                          onChange={(e) => onToggleScopeGroup(gid, e.target.checked)}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {agentEnabled && agentLive && (
                  <div className="qc-owner-form">
                    <label className="qc-owner-check">
                      <input
                        type="checkbox"
                        checked={intakeMode === 'agent' && intakeConsent}
                        disabled={busy}
                        onChange={(e) => {
                          onIntakeModeChange(e.target.checked ? 'agent' : 'native');
                          onIntakeConsentChange(e.target.checked);
                        }}
                      />
                      <span>
                        Also allow AI image scan fallback if the PDF has no vector roof lines
                      </span>
                    </label>
                  </div>
                )}
              </div>
            </details>

            {draftFiles.length > 0 && (
              <div className="qc-owner-actions">
                <QcButton type="submit" variant="primary" disabled={!canSubmit}>
                  Upload &amp; prepare estimate →
                </QcButton>
                {agentEnabled && (
                  <QcButton
                    type="button"
                    variant="ghost"
                    disabled={busy || !scopeGroups.length}
                    onClick={() => onSubmitNewJob(true)}
                  >
                    Save for later
                  </QcButton>
                )}
              </div>
            )}
          </form>
        )}
      </div>

      {/* Saved Jobs Dashboard */}
      {jobs.length > 0 && (
        <>
          <div className="qc-intel-stats" aria-label="Job filters">
            <button
              type="button"
              className={`qc-intel-stat${filter === 'active' ? ' is-active' : ''}`}
              onClick={() => setFilter('active')}
            >
              <span className="qc-intel-stat-label">Active jobs</span>
              <strong className="qc-intel-stat-value">{counts.active}</strong>
            </button>
            <button
              type="button"
              className={`qc-intel-stat${filter === 'ready' ? ' is-active' : ''}`}
              onClick={() => setFilter('ready')}
            >
              <span className="qc-intel-stat-label">Ready to review</span>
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
              className={`qc-intel-stat${filter === 'archived' ? ' is-active' : ''}`}
              onClick={() => setFilter('archived')}
            >
              <span className="qc-intel-stat-label">Archived</span>
              <strong className="qc-intel-stat-value">{counts.archived}</strong>
            </button>
          </div>

          <div className="qc-owner-card">
            <div className="qc-intel-toolbar">
              <input
                type="search"
                className="qc-owner-input qc-intel-search"
                placeholder="Search jobs…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search jobs"
              />
              <select
                className="qc-owner-input qc-intel-sort"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                aria-label="Sort jobs"
              >
                <option value="updated">Recently updated</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Name (A–Z)</option>
              </select>
              <QcButton disabled={busy} onClick={onRefresh}>
                Refresh
              </QcButton>
            </div>

            {filtered.length === 0 ? (
              <div className="qc-intel-empty">
                <p>No jobs match this view.</p>
              </div>
            ) : (
              <ul className="qc-intel-job-list" aria-label="Saved Intelligence jobs">
                {filtered.map((j) => {
                  const st = jobStage(j);
                  const linked = linkedWorkspaces[j.id];
                  const linkedHref = linked ? `/${workspaceSlug}/quotes/${linked.quoteId}` : null;
                  const confirming = confirmDeleteId === j.id;
                  return (
                    <li key={j.id} className="qc-intel-job-item">
                      <button
                        type="button"
                        className="qc-intel-job-open"
                        disabled={busy}
                        onClick={() => onOpenJob(j.id)}
                      >
                        <strong>{j.state.title}</strong>
                        <span>{st.detail}</span>
                      </button>
                      <div className="qc-intel-job-meta">
                        {linkedHref && !st.archived ? (
                          <Link
                            href={linkedHref}
                            prefetch={false}
                            className="qc-intel-pill"
                            data-tone="success"
                            title="Open linked QuoteCore+ Job Space"
                          >
                            In Job Space →
                          </Link>
                        ) : (
                          <span className="qc-intel-pill" data-tone={st.tone}>
                            {st.label}
                          </span>
                        )}
                        <span className="qc-intel-job-time">{relativeTime(j.updated_at)}</span>
                        {confirming ? (
                          <>
                            <QcButton
                              size="sm"
                              variant="primary"
                              disabled={busy}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onDeleteJob(j);
                              }}
                            >
                              {linked ? 'Confirm delete (quote stays safe)' : 'Confirm delete'}
                            </QcButton>
                            <QcButton
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </QcButton>
                          </>
                        ) : (
                          <>
                            <QcButton
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => onArchiveJob(j, !st.archived)}
                            >
                              {st.archived ? 'Restore' : 'Archive'}
                            </QcButton>
                            <QcButton
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => setConfirmDeleteId(j.id)}
                            >
                              Delete
                            </QcButton>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
