'use client';
import { clientSupportError } from './client-support';
import { useEffect, useRef, useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import { QcHostedDialogScope } from '../ui/v2/QcHostedDialog';
import { usePdfPagePicker } from '../PdfPagePicker';
import { createClient } from '@/app/lib/supabase/client';
import type { State, Point, Scan, report } from '@/app/lib/intelligence/owner-pilot/core';
import type { trialOffcuts } from '@/app/lib/intelligence/owner-pilot/offcuts';
import type { MemoryRecord } from '@/app/lib/intelligence/contracts/memory';
import './owner-intelligence.css';
import { StructuredGeometry } from './StructuredGeometry';
import { DocumentEvidence, RevisionComparison } from './RoofEvidence';
import type { trialPdfOffcuts } from '@/app/lib/intelligence/structured-geometry/offcuts';
import type { compareRevisions } from '@/app/lib/intelligence/structured-geometry/roof-recognition';
import { BusinessIntelligenceProfile, type BipResult } from './BusinessIntelligenceProfile';
import { CompanyRoofDefaults } from './CompanyRoofDefaults';
import type {
  defaultsStatus,
  previewDefaults,
} from '@/app/lib/intelligence/owner-pilot/company-defaults';
import { PlanMeasurementReview } from './PlanMeasurementReview';
import { ImageScanMeasurementReview } from './ImageScanMeasurementReview';
import { scanIntakeImage } from './scan-intake-image';
import { DrawingSetPage, DossierRoof3D } from './DossierRoof3D';
import { DataExport } from './DataExport';
import { RoofRequirementsReview } from './RoofRequirementsReview';
import type { methodStatus, proposeMethod } from '@/app/lib/intelligence/roofing/company-methods';
import type { HandoffOptions, HandoffResult } from './RoofCostReview';
import type { CostPreview, costOptions } from '@/app/lib/intelligence/roofing/native-cost-review';
import type { CanonicalRoof } from '@/app/lib/intelligence/roofing/canonical-review';
import type { RequirementRow } from '@/app/lib/intelligence/roofing/requirements';
import { PdfGeometryEvidence } from './PdfGeometryEvidence';
type Row = { id: string; revision: number; state: State; updated_at: string };
type Report = ReturnType<typeof report>;
type Rule = { record: MemoryRecord; revokedAt: string | null };
type Result = BipResult & {
  handoffOptions?: HandoffOptions;
  handoff?: HandoffResult;
  handoffEnabled?: boolean;
  costReviewEnabled?: boolean;
  methodStatus?: ReturnType<typeof methodStatus>;
  methodProposal?: ReturnType<typeof proposeMethod>;
  options?: ReturnType<typeof costOptions>;
  preview?: CostPreview;
  defaults?: ReturnType<typeof defaultsStatus>;
  defaultsProposal?: ReturnType<typeof previewDefaults>;
  roof?: CanonicalRoof;
  requirements?: RequirementRow[];
  requirementsVersion?: number;
  reviewRevision?: number;
  pdfOffcuts?: ReturnType<typeof trialPdfOffcuts>;
  revisionComparison?: ReturnType<typeof compareRevisions>;
  geometryEnabled?: boolean;
  scanRoutingEnabled?: boolean;
  ifcEnabled?: boolean;
  job?: Row;
  jobs?: Row[];
  rules?: Rule[];
  live?: boolean;
  model?: string | null;
  report?: Report;
  url?: string;
  bucket?: string;
  path?: string;
  token?: string;
  error?: string;
  offcuts?: ReturnType<typeof trialOffcuts>;
  budget?: { used: number; cap: number };
  matches?: { label: string; items: { name: string; library: string; type: string }[] }[];
};
async function request(body: Record<string, unknown>): Promise<Result> {
  const response = await fetch('/api/intelligence-owner', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const r = (await response.json().catch(() => null)) as Result | null;
  const ref = response.headers.get('X-QC-Support-Ref');
  if (!response.ok || !r || r.error)
    throw Error(
      (r?.error ?? 'Request unavailable. Refresh and check saved progress.') +
        (ref ? ` (Support: ${ref})` : ''),
    );
  return r;
}
const hash = async (f: File) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer())), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
const completed = (s: State) =>
  s.attempts.flatMap((a) => (a.state === 'completed' && a.scan ? [a.scan] : []));
const fmt = (n: number | null | undefined) =>
  n == null ? 'Not established' : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const input = 'qc-owner-input';
export function OwnerIntelligence({
  workspaceSlug,
  startNew,
  startTeach = false,
  exportEnabled = false,
  roof3dEnabled = false,
}: {
  workspaceSlug: string;
  startNew: boolean;
  startTeach?: boolean;
  exportEnabled?: boolean;
  roof3dEnabled?: boolean;
}) {
  const [tab, setTab] = useState<'jobs' | 'teach' | 'improve'>(startTeach ? 'teach' : 'jobs'),
    [jobs, setJobs] = useState<Row[]>([]),
    [row, setRow] = useState<Row | null>(null),
    [newJob, setNewJob] = useState(startNew),
    [title, setTitle] = useState(''),
    [scope, setScope] = useState(
      'Measure and estimate the roofing scope, including roof covering, flashings, drainage, fixings and labour.',
    ),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [live, setLive] = useState(false),
    [model, setModel] = useState<string | null>(null),
    [rules, setRules] = useState<Rule[]>([]),
    [subject, setSubject] = useState(''),
    [teaching, setTeaching] = useState(''),
    [ruleScope, setRuleScope] = useState<'company' | 'user'>('company'),
    [consent, setConsent] = useState(false),
    [preview, setPreview] = useState(''),
    [result, setResult] = useState<Report>(null),
    [selection, setSelection] = useState(0),
    [calPoints, setCalPoints] = useState<Point[]>([]),
    [metres, setMetres] = useState(''),
    [tolerance, setTolerance] = useState('1'),
    [reason, setReason] = useState(''),
    [waste, setWaste] = useState('0'),
    [note, setNote] = useState(''),
    [matches, setMatches] = useState<Result['matches']>(),
    [budget, setBudget] = useState<Result['budget']>(),
    [offcuts, setOffcuts] = useState<Result['offcuts']>(),
    [directions, setDirections] = useState<Record<number, { pitch: string; angle: string }>>({}),
    [cover, setCover] = useState(''),
    [maxLength, setMaxLength] = useState(''),
    [increment, setIncrement] = useState('1'),
    [sideLap, setSideLap] = useState('0'),
    [endAllowance, setEndAllowance] = useState('0'),
    [cutGap, setCutGap] = useState('5'),
    [endForEnd, setEndForEnd] = useState(false),
    [offcutConfirm, setOffcutConfirm] = useState(false);
  const [modelInspection, setModelInspection] = useState<{
    job: string;
    revision: number;
    features: string[];
  } | null>(null);
  const [geometryEnabled, setGeometryEnabled] = useState(false),
    [ifcEnabled, setIfcEnabled] = useState(false),
    [scanRoutingEnabled, setScanRoutingEnabled] = useState(false);
  const lock = useRef(false),
    pageRef = useRef(0),
    createId = useRef('');
  const picker = usePdfPagePicker({
    suggestRoofPages: true,
    onSelectedPage: (p) => {
      pageRef.current = p;
    },
  });
  const [pending, setPending] = useState<{
    kind: 'pdf' | 'png' | 'image';
    name: string;
    size: number;
    hash: string;
    page: number;
  } | null>(null);
  const storageKey = (id: string) => `qc-owner-upload:${id}`;
  function storePending(id: string, p: typeof pending) {
    setPending(p);
    try {
      if (p) sessionStorage.setItem(storageKey(id), JSON.stringify(p));
      else sessionStorage.removeItem(storageKey(id));
    } catch {}
  }
  function run(label: string, fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(label);
    setError('');
    void fn()
      .catch((e) => setError(e instanceof Error ? e.message : 'Operation unavailable.'))
      .finally(() => {
        lock.current = false;
        setBusy('');
      });
  }
  async function list() {
    const r = await request({ action: 'list' });
    setJobs(r.jobs ?? []);
    setLive(!!r.live);
    setModel(r.model ?? null);
    setBudget(r.budget);
  }
  async function load(id: string, init = false) {
    const r = await request({ action: 'get', id });
    if (!r.job) throw Error('Job unavailable');
    setRow(r.job);
    setGeometryEnabled(!!r.geometryEnabled);
    setScanRoutingEnabled(!!r.scanRoutingEnabled);
    setIfcEnabled(!!r.ifcEnabled);
    setResult(r.report ?? null);
    setOffcuts(undefined);
    setLive(!!r.live);
    setModel(r.model ?? null);
    setBudget(r.budget);
    if (init) {
      setTolerance(String(r.job.state.policy.limitPercent));
      setReason(r.job.state.policy.reason ?? '');
      setWaste(String(r.job.state.waste));
      setNote(r.job.state.reviewNote);
      setCalPoints(r.job.state.calibration?.points ?? []);
      setMetres(r.job.state.calibration ? String(r.job.state.calibration.metres) : '');
      setSelection(0);
      setMatches(undefined);
      setOffcuts(undefined);
      setDirections({});
      setOffcutConfirm(false);
      setConsent(false);
      setPreview('');
      setNewJob(false);
      try {
        const p = JSON.parse(sessionStorage.getItem(storageKey(id)) ?? 'null');
        if (
          p &&
          ['pdf', 'png', 'image'].includes(p.kind) &&
          !(p.kind === 'png' ? r.job.state.plan : r.job.state.source)
        )
          setPending(p);
        else storePending(id, null);
      } catch {
        storePending(id, null);
      }
    }
    if (r.job.state.plan) {
      const p = await request({ action: 'open', id, kind: 'png' });
      setPreview(p.url ?? '');
    }
    return r.job;
  }
  useEffect(() => {
    run('Loading Intelligence…', async () => {
      await list();
      if (startTeach) setRules((await request({ action: 'rules' })).rules ?? []);
    });
  }, []);
  async function mutate(r: Row, action: string, more: Record<string, unknown> = {}) {
    const out = await request({ action, id: r.id, revision: r.revision, ...more });
    if (!out.job) throw Error('Job update not confirmed');
    setRow(out.job);
    return out.job;
  }
  async function upload(r: Row, kind: 'pdf' | 'png' | 'image', f: File, page = 0) {
    const max = kind === 'pdf' ? 50 * 1048576 : 12 * 1048576;
    if (!f.size || f.size > max) throw Error('File too large or empty');
    if (kind === 'pdf' && !/\.pdf$/i.test(f.name)) throw Error('Choose a PDF');
    const p = { kind, name: f.name, size: f.size, hash: await hash(f), page };
    storePending(r.id, p);
    const u = await request({
      action: kind === 'image' ? 'image-mint' : 'mint',
      id: r.id,
      revision: r.revision,
      kind,
      size: f.size,
    });
    if (!u.bucket || !u.path || !u.token) throw Error('Upload unavailable');
    const { error } = await createClient()
      .storage.from(u.bucket)
      .uploadToSignedUrl(u.path, u.token, f, {
        contentType: kind === 'pdf' ? 'application/pdf' : 'image/png',
      });
    if (error) {
      throw await clientSupportError(
        'client-upload',
        'Upload not confirmed. Try registering the saved file, or select the same file again.',
      );
    }
    await register(r, p);
  }
  async function register(r: Row, p: NonNullable<typeof pending>) {
    const registered = await mutate(r, p.kind === 'image' ? 'image-register' : 'register', p);
    storePending(r.id, null);
    const prior = registered.state.scanRouting;
    const inspect =
      scanRoutingEnabled &&
      !registered.state.pdfEvidence &&
      registered.state.source?.kind !== 'image' &&
      (p.kind === 'pdf' ||
        (p.kind === 'png' &&
          (!prior ||
            prior.status === 'choose-page' ||
            (prior.page !== null && prior.page !== p.page))));
    if (inspect) {
      setBusy('Inspecting original PDF vectors — no AI request…');
      try {
        await mutate(registered, 'scan-route', p.kind === 'png' ? { page: p.page } : {});
      } finally {
        await load(r.id);
      }
    } else await load(r.id);
  }
  async function routeDrawing(r: Row, page?: number) {
    await mutate(r, 'scan-route', page === undefined ? {} : { page });
    await load(r.id);
  }
  async function choose(r: Row) {
    const link = await request({ action: 'open', id: r.id, kind: 'pdf' });
    if (!link.url || !r.state.source || r.state.source.kind === 'image')
      throw Error('Original unavailable');
    const res = await fetch(link.url, { cache: 'no-store', signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw await clientSupportError('client-source-open', 'Original unavailable');
    const f = new File([await res.arrayBuffer()], r.state.source.name, { type: 'application/pdf' });
    if ((await hash(f)) !== r.state.source.hash) throw Error('Original document changed');
    pageRef.current = 0;
    const png = await picker.convertIfNeeded(f);
    if (!png) return;
    if (!pageRef.current) throw Error('Page selection unavailable');
    await upload(r, 'png', png, pageRef.current);
  }
  const state = row?.state,
    route = state?.scanRouting?.sourceHash === state?.source?.hash ? state?.scanRouting : undefined,
    ss = state ? completed(state) : [],
    scan: Scan | undefined = ss[selection] ?? ss[0],
    running = state?.attempts.some((a) => a.state === 'running');
  function doScan(r: Row) {
    run('OpenAI is interpreting the plan. This may take up to 90 seconds per scan…', async () => {
      let current = await mutate(r, 'scan', { consent: true });
      setConsent(false);
      await load(r.id);
      if (
        completed(current.state).length === 1 &&
        r.state.attempts.length === 0 &&
        current.state.attempts.at(-1)?.state === 'completed'
      ) {
        setBusy('First scan saved. Independently reading the plan again…');
        current = await mutate(current, 'scan', { consent: true });
        await load(r.id);
      }
      if (current.state.attempts.at(-1)?.state !== 'completed')
        setError('Scan not completed. Check the retained attempt below before trying again.');
    });
  }
  return (
    <div className="qc-owner" data-qc-ui="v2">
      <header className="qc-owner-head">
        <div>
          <p className="qc-owner-kicker">Isolated test workspace</p>
          <h1>Intelligence</h1>
          <p>Upload drawings, review candidate takeoffs and teach your estimating rules.</p>
        </div>
        <div className="qc-owner-actions">
          <QcButton
            variant={tab === 'jobs' ? 'primary' : 'ghost'}
            disabled={!!busy}
            onClick={() => {
              setTab('jobs');
              setError('');
            }}
          >
            Estimate a job
          </QcButton>
          <QcButton
            variant={tab === 'teach' ? 'primary' : 'ghost'}
            disabled={!!busy}
            onClick={() => {
              setTab('teach');
              run('Loading company knowledge…', async () =>
                setRules((await request({ action: 'rules' })).rules ?? []),
              );
            }}
          >
            Teach Intelligence
          </QcButton>
          <QcButton
            variant={tab === 'improve' ? 'primary' : 'ghost'}
            disabled={!!busy}
            onClick={() => {
              setTab('improve');
              setError('');
            }}
          >
            Improve my business
          </QcButton>
        </div>
      </header>
      {error && (
        <div className="qc-owner-warning" role="alert">
          {error}
        </div>
      )}
      {busy && (
        <div role="status" className="qc-owner-progress">
          {busy}
        </div>
      )}
      {tab !== 'jobs' ? (
        <>
          <BusinessIntelligenceProfile
            focusOutcomes={tab === 'improve'}
            busy={!!busy}
            request={async (body) => {
              const result = await request(body);
              if (result.rules) setRules(result.rules);
              return result;
            }}
            run={run}
          />
          {tab === 'teach' && (
            <>
              <CompanyRoofDefaults
                busy={!!busy}
                request={async (body) => {
                  const result = await request(body);
                  if (result.rules) setRules(result.rules);
                  return result;
                }}
                run={run}
              />
              <section className="qc-owner-card">
                <h2>Teach Intelligence</h2>
                <p>
                  Describe your rule in your own words. Approve it before it is used on future
                  scans. This is stored company knowledge, not model retraining.
                </p>
                <label>
                  Rule name
                  <input
                    className={input}
                    value={subject}
                    maxLength={200}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Original roof area"
                  />
                </label>
                <label>
                  What should Intelligence remember?
                  <textarea
                    className={input}
                    rows={4}
                    value={teaching}
                    maxLength={4000}
                    onChange={(e) => setTeaching(e.target.value)}
                    placeholder="Always keep measured roof area separate from material order quantities…"
                  />
                </label>
                <label>
                  Applies to
                  <select
                    className={input}
                    value={ruleScope}
                    onChange={(e) => setRuleScope(e.target.value as 'company' | 'user')}
                  >
                    <option value="company">Our company</option>
                    <option value="user">Only me</option>
                  </select>
                </label>
                <QcButton
                  variant="primary"
                  disabled={!!busy || !subject.trim() || !teaching.trim()}
                  onClick={() =>
                    run('Saving approved rule…', async () => {
                      const r = await request({
                        action: 'teach',
                        subject,
                        content: teaching,
                        scope: ruleScope,
                        approved: true,
                      });
                      setRules(r.rules ?? []);
                      setSubject('');
                      setTeaching('');
                    })
                  }
                >
                  Approve and save rule
                </QcButton>
              </section>
              <section className="qc-owner-card">
                <h2>Saved knowledge</h2>
                {!rules.length && <p>No saved rules yet.</p>}
                {rules.map((r) => (
                  <article key={r.record.id} className="qc-owner-line">
                    <div>
                      <strong>
                        {r.record.subject === 'qc.native.roof-defaults.v1'
                          ? 'Native roofing default (audit record)'
                          : r.record.subject}
                      </strong>
                      {r.record.subject === 'qc.native.roof-defaults.v1' ? (
                        <details>
                          <summary>Stored settings</summary>
                          <p>{r.record.content}</p>
                        </details>
                      ) : (
                        <p>{r.record.content}</p>
                      )}
                      <small>
                        {r.record.scope.kind} · {r.revokedAt ? 'Revoked' : 'Approved'} · version{' '}
                        {r.record.version}
                      </small>
                    </div>
                    {!r.revokedAt && (
                      <QcButton
                        disabled={!!busy}
                        onClick={() =>
                          run('Revoking rule…', async () =>
                            setRules(
                              (await request({ action: 'revoke', ruleId: r.record.id })).rules ??
                                [],
                            ),
                          )
                        }
                      >
                        Revoke
                      </QcButton>
                    )}
                  </article>
                ))}
              </section>
            </>
          )}
        </>
      ) : (
        <>
          {!row ? (
            <section className="qc-owner-card">
              <div className="qc-owner-line">
                <div>
                  <h2>Your Intelligence jobs</h2>
                  <p>Saved test jobs are separate from commercial quotes.</p>
                </div>
                <QcButton variant="primary" disabled={!!busy} onClick={() => setNewJob(true)}>
                  New estimate
                </QcButton>
              </div>
              {newJob && (
                <form
                  className="qc-owner-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run('Creating test job…', async () => {
                      if (!createId.current) createId.current = crypto.randomUUID();
                      const r = await request({
                        action: 'create',
                        id: createId.current,
                        title,
                        scope,
                      });
                      if (!r.job) throw Error('Job not created');
                      createId.current = '';
                      await load(r.job.id, true);
                    });
                  }}
                >
                  <label>
                    Job name
                    <input
                      required
                      maxLength={120}
                      className={input}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Lot 7"
                    />
                  </label>
                  <label>
                    What would you like measured?
                    <textarea
                      required
                      maxLength={4000}
                      className={input}
                      rows={3}
                      value={scope}
                      onChange={(e) => setScope(e.target.value)}
                    />
                  </label>
                  <QcButton type="submit" variant="primary" disabled={!!busy}>
                    Create job
                  </QcButton>
                </form>
              )}
              {jobs.map((j) => (
                <article className="qc-owner-line" key={j.id}>
                  <div>
                    <strong>{j.state.title}</strong>
                    <p>
                      {j.state.structured?.reviewedAt
                        ? 'Model review recorded'
                        : j.state.structured?.document?.faces.length
                          ? 'Model faces extracted'
                          : j.state.structured
                            ? 'Model uploaded'
                            : j.state.reviewedAt
                              ? 'Review recorded'
                              : j.state.plan
                                ? 'Plan ready'
                                : j.state.source
                                  ? 'Drawing uploaded'
                                  : 'Awaiting drawing'}
                    </p>
                  </div>
                  <QcButton
                    disabled={!!busy}
                    onClick={() => run('Opening job…', () => load(j.id, true).then(() => {}))}
                  >
                    Open
                  </QcButton>
                </article>
              ))}
            </section>
          ) : (
            state && (
              <>
                <section className="qc-owner-card">
                  <div className="qc-owner-line">
                    <div>
                      <h2>{state.title}</h2>
                      <p>{state.scope}</p>
                    </div>
                    <QcButton
                      disabled={!!busy}
                      onClick={() =>
                        run('Loading saved jobs…', async () => {
                          setRow(null);
                          setPreview('');
                          setNewJob(false);
                          await list();
                        })
                      }
                    >
                      All jobs
                    </QcButton>
                  </div>
                  <ol className="qc-owner-steps">
                    <li data-done={!!(state.source || state.structured)}>1 · Drawings</li>
                    <li
                      data-done={
                        !!(
                          state.pdfEvidence?.selection ||
                          state.structured?.document ||
                          state.calibration
                        )
                      }
                    >
                      2 · Candidate measurements
                    </li>
                    <li data-done={!!state.roofScopeHistory?.length}>3 · Review scope</li>
                    <li
                      data-done={
                        !!state.roofCostReview &&
                        !state.roofCostReview.revokedAt &&
                        state.roofCostReview.jobRevision + 1 === row.revision
                      }
                    >
                      4 · Review costs
                    </li>
                    <li>5 · Native draft review</li>
                  </ol>
                  <p>
                    Next:{' '}
                    {!(state.source || state.structured)
                      ? 'upload a drawing below.'
                      : !(
                            state.pdfEvidence?.selection ||
                            state.structured?.document ||
                            state.calibration
                          )
                        ? 'select the plan and measure using native PDF or CAD tools below.'
                        : !state.roofCostReview ||
                            state.roofCostReview.revokedAt ||
                            state.roofCostReview.jobRevision + 1 !== row.revision
                          ? 'review roofing requirements and calculate candidate costs below.'
                          : 'open Roofing requirements to continue the saved review into a native draft.'}{' '}
                    AI scans are optional; review original evidence before approving scope.
                  </p>
                  <div className="qc-owner-actions">
                    <a
                      className="qc-button"
                      data-qc-component="C02"
                      data-qc-variant="primary"
                      data-qc-size="md"
                      href={
                        state.pdfEvidence?.selection ||
                        state.structured?.document ||
                        state.calibration
                          ? '#qc-roof-review'
                          : '#qc-drawing'
                      }
                    >
                      {state.pdfEvidence?.selection ||
                      state.structured?.document ||
                      state.calibration
                        ? 'Go to roofing review'
                        : 'Go to drawings'}
                    </a>
                  </div>
                  <div className="qc-owner-actions">
                    <QcButton
                      disabled={!!busy}
                      onClick={() => run('Refreshing…', () => load(row.id).then(() => {}))}
                    >
                      Refresh saved progress
                    </QcButton>
                    {state.source && state.source.kind !== 'image' && (
                      <QcButton
                        disabled={!!busy}
                        onClick={() =>
                          run('Opening original…', async () => {
                            const link = await request({ action: 'open', id: row.id, kind: 'pdf' });
                            if (link.url) {
                              const a = document.createElement('a');
                              a.href = link.url;
                              a.target = '_blank';
                              a.rel = 'noopener noreferrer';
                              a.click();
                            }
                          })
                        }
                      >
                        Open original PDF
                      </QcButton>
                    )}
                  </div>
                </section>
                {scanRoutingEnabled && (
                  <section className="qc-owner-card">
                    <h2>Quick job verification</h2>
                    <p>
                      Review only the current source. Candidate geometry does not certify scope or
                      accuracy. Product and price review uses existing native requirements and cost
                      gates.
                    </p>
                    <div className="qc-owner-grid">
                      <div>
                        <strong>1. Plan and scale</strong>
                        <p>
                          {state.pdfEvidence?.document.topology
                            ? 'Native plan candidate'
                            : state.plan
                              ? 'Image plan candidate'
                              : 'Drawing needed'}
                        </p>
                        <a
                          className="underline"
                          href={
                            state.pdfEvidence?.document.topology
                              ? '#qc-native-plan'
                              : state.plan
                                ? '#qc-image-plan'
                                : '#qc-drawing'
                          }
                        >
                          Check drawing and scale
                        </a>
                      </div>
                      <div>
                        <strong>2. 3D model</strong>
                        <p>Inspect roof coverage, missing sections and levels.</p>
                        <a
                          className="underline"
                          href={
                            state.pdfEvidence?.document.topology
                              ? '#qc-native-3d'
                              : state.plan
                                ? '#qc-image-3d'
                                : '#qc-drawing'
                          }
                        >
                          Inspect reconstructed roof
                        </a>
                      </div>
                      <div>
                        <strong>3. Components and quantities</strong>
                        <p>One current native source at a time.</p>
                        <a className="underline" href="#qc-roof-review">
                          Check roofing requirements
                        </a>
                      </div>
                      <div>
                        <strong>4. Products and pricing</strong>
                        <p>
                          {state.pdfEvidence?.selection || state.structured?.source.format === 'dxf'
                            ? 'Review available company matches and authorized candidate costs.'
                            : 'Image-only quantities and unresolved measurements may not qualify for native pricing.'}
                        </p>
                        <a className="underline" href="#qc-roof-review">
                          Check products and prices
                        </a>
                      </div>
                    </div>
                  </section>
                )}
                <section className="qc-owner-card" id="qc-drawing">
                  <h2>1. Upload your drawings</h2>
                  {state.source ? (
                    <p>
                      <strong>{state.source.name}</strong> ·{' '}
                      {(state.source.bytes / 1048576).toFixed(1)} MB ·{' '}
                      {state.source.kind === 'image'
                        ? 'retained calibrated PNG source'
                        : 'original retained'}
                    </p>
                  ) : (
                    <>
                      <label className="qc-owner-upload">
                        Select original PDF (up to 50 MB)
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          disabled={!!busy}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) run('Uploading private PDF…', () => upload(row, 'pdf', f));
                          }}
                        />
                      </label>
                      {scanRoutingEnabled && (
                        <>
                          <label className="qc-owner-upload">
                            Or select a PNG / JPEG plan (up to 12 MB)
                            <input
                              type="file"
                              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                              disabled={!!busy}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f)
                                  run('Preparing private plan image…', async () =>
                                    upload(row, 'image', await scanIntakeImage(f), 1),
                                  );
                              }}
                            />
                          </label>
                          <p>
                            PNG is retained unchanged; JPEG is converted to a PNG for the existing
                            image workflow. Keep your original JPEG separately. No AI is called on
                            upload.
                          </p>
                        </>
                      )}
                    </>
                  )}
                  {pending && (
                    <QcButton
                      disabled={!!busy}
                      onClick={() => run('Checking saved file…', () => register(row, pending))}
                    >
                      Retry file registration
                    </QcButton>
                  )}
                  {scanRoutingEnabled && state.source?.kind !== 'image' && state.source && (
                    <>
                      <h3>ScanAssist · choose the best source</h3>
                      {route && (
                        <p role="status">
                          {route.status === 'native-review'
                            ? `Page ${route.page}: native vector candidates found — ${route.reason === 'limited-vector-candidates' ? 'some PDF paint operations need visual review; inspect original' : 'review scope and scale'}. No LLM used.`
                            : route.status === 'choose-page'
                              ? 'Choose the master roof plan below; multiple or unidentified pages need a selection.'
                              : route.status === 'image-review'
                                ? `Page ${route.page}: no supported connected vector roof cells found. Use Image ScanAssist or choose another page; this does not prove the file is raster-only.`
                                : 'Native inspection unavailable or unsupported. Retained original can still be opened for Image ScanAssist.'}
                        </p>
                      )}
                      {!state.pdfEvidence && (
                        <QcButton
                          disabled={!!busy}
                          onClick={() => run('Inspecting PDF without AI…', () => routeDrawing(row))}
                        >
                          {route ? 'Retry native inspection' : 'Inspect original PDF (no AI)'}
                        </QcButton>
                      )}
                    </>
                  )}
                  {state.source && state.source.kind !== 'image' && !state.plan && (
                    <details
                      open={
                        !scanRoutingEnabled ||
                        route?.status === 'image-review' ||
                        route?.status === 'native-unavailable'
                      }
                    >
                      <summary>Image ScanAssist / secondary image comparison</summary>
                      <p>
                        Choose the original roof plan page to render a candidate image. AI
                        interpretation is separately authorized below. A PDF can contain vectors,
                        images or both.
                      </p>
                      <QcButton
                        disabled={!!busy}
                        onClick={() => run('Opening drawing picker…', () => choose(row))}
                      >
                        Choose roof plan image
                      </QcButton>
                    </details>
                  )}
                  {state.plan && (
                    <p>
                      {state.source?.kind === 'image'
                        ? 'Retained plan image'
                        : `Page ${state.plan.page} · browser-rendered candidate image`}
                    </p>
                  )}
                </section>
                {state.source && state.source.kind !== 'image' && (
                  <DocumentEvidence
                    key={row.id}
                    dossier={state.dossier}
                    enabled={geometryEnabled}
                    busy={!!busy}
                    page={state.plan?.page}
                    extract={() =>
                      run('Reading drawing-set evidence…', async () => {
                        await mutate(row, 'pdf-dossier');
                        await load(row.id);
                      })
                    }
                  />
                )}
                {roof3dEnabled && state.source && state.dossier && (
                  <DrawingSetPage
                    key={`${row.id}:${row.revision}:page`}
                    state={state}
                    busy={!!busy}
                    select={(page) =>
                      run('Reading selected original roof plan…', async () => {
                        if (scanRoutingEnabled && !state.pdfEvidence) await routeDrawing(row, page);
                        else {
                          await mutate(row, 'pdf-3d-page', { page, confirmed: true });
                          await load(row.id);
                        }
                      })
                    }
                    open={async () => {
                      const r = await request({ action: 'open', id: row.id, kind: 'pdf' });
                      if (!r.url) throw Error('Original unavailable');
                      return r.url;
                    }}
                  />
                )}
                {roof3dEnabled && state.dossier && state.pdfEvidence?.document.topology && (
                  <PlanMeasurementReview
                    originalOverlay={scanRoutingEnabled}
                    key={`${row.id}:${row.revision}:plan-review`}
                    state={state}
                    busy={!!busy}
                    focusFeatures={
                      modelInspection?.job === row.id && modelInspection.revision === row.revision
                        ? modelInspection.features
                        : []
                    }
                    open={async () => {
                      const r = await request({ action: 'open', id: row.id, kind: 'pdf' });
                      if (!r.url) throw Error('Original unavailable');
                      return r.url;
                    }}
                    save={(review) =>
                      run('Saving master roof measurement review…', async () => {
                        await mutate(row, 'pdf-plan-review', { review });
                        await load(row.id);
                      })
                    }
                  />
                )}
                {state.source?.kind !== 'image' &&
                  (state.plan || state.pdfNativePage !== undefined) &&
                  !state.pdfEvidence?.planReview &&
                  !(
                    scanRoutingEnabled &&
                    state.pdfNativePage !== undefined &&
                    state.pdfEvidence?.document.topology
                  ) && (
                    <PdfGeometryEvidence
                      key={`${row.id}:${row.revision}`}
                      state={state}
                      enabled={geometryEnabled}
                      busy={!!busy}
                      preview={preview}
                      calculate={async (input) => {
                        const out = await request({
                          action: 'pdf-native-offcuts',
                          id: row.id,
                          revision: row.revision,
                          input,
                        });
                        if (!out.pdfOffcuts) throw Error('Native calculation unavailable');
                        return out.pdfOffcuts;
                      }}
                      saveReview={(note) =>
                        run('Saving native review notes…', async () => {
                          await mutate(row, 'pdf-native-review', { note });
                          await load(row.id);
                        })
                      }
                      loadLibraries={async () => {
                        const out = await request({ action: 'libraries', id: row.id });
                        return out.matches ?? [];
                      }}
                      teach={(note) => {
                        setSubject('Correction from ' + state.title);
                        setTeaching(note);
                        setTab('teach');
                        run('Loading knowledge…', async () =>
                          setRules((await request({ action: 'rules' })).rules ?? []),
                        );
                      }}
                      savePlanes={(planes) =>
                        run('Saving PDF roof-plane evidence…', async () => {
                          await mutate(row, 'pdf-reconstruct', { planes });
                          await load(row.id);
                        })
                      }
                      extract={() =>
                        run('Reading original PDF vectors…', async () => {
                          await mutate(row, 'pdf-paths', {});
                          await load(row.id);
                        })
                      }
                      save={(selection) =>
                        run('Saving source boundary evidence…', async () => {
                          await mutate(row, 'pdf-path-selection', { selection });
                          await load(row.id);
                        })
                      }
                    />
                  )}
                {roof3dEnabled &&
                  state.dossier &&
                  state.pdfEvidence?.selection &&
                  !state.pdfEvidence?.planReview && (
                    <DossierRoof3D
                      key={`${row.id}:${row.revision}:3d`}
                      state={state}
                      busy={!!busy}
                      save={(association) =>
                        run('Saving drawing-set roof evidence…', async () => {
                          await mutate(row, 'pdf-reconstruct-dossier', { association });
                          await load(row.id);
                        })
                      }
                    />
                  )}
                <StructuredGeometry
                  key={row.id}
                  row={row}
                  enabled={geometryEnabled}
                  ifcEnabled={ifcEnabled}
                  busy={!!busy}
                  run={run}
                  refresh={() => load(row.id)}
                />
                {state.roofDefaultsOrigin && (
                  <p className="qc-owner-card">
                    Initialized from approved company settings:{' '}
                    {state.roofDefaultsOrigin.settings.policy.limitPercent}% repeatability ·{' '}
                    {state.roofDefaultsOrigin.settings.illustrativeWastePercent}% illustrative
                    waste. Current job settings: {state.policy.limitPercent}% · {state.waste}%.
                    Existing jobs are not changed by company default updates.
                  </p>
                )}
                {scanRoutingEnabled && state.plan && <ImageScanMeasurementReview state={state} />}
                <div id="qc-roof-review">
                  <RoofRequirementsReview
                    inspectFeatures={
                      roof3dEnabled && state.pdfEvidence?.planReview && state.pdfEvidence.selection
                        ? (features) => {
                            setModelInspection({ job: row.id, revision: row.revision, features });
                          }
                        : undefined
                    }
                    exportFor={
                      exportEnabled
                        ? (source) => (
                            <DataExport
                              endpoint="/api/intelligence-owner"
                              fields={{
                                action: 'data-export',
                                id: row.id,
                                revision: row.revision,
                                source,
                              }}
                              disabled={!!busy}
                              pricing={source !== 'scan'}
                            />
                          )
                        : undefined
                    }
                    workspaceSlug={workspaceSlug}
                    costCommand={async (source, action, fields) => {
                      const x = await request({
                        action,
                        id: row.id,
                        revision: row.revision,
                        ...(action === 'roof-cost-revoke' ? {} : { source }),
                        ...fields,
                      });
                      if (action === 'roof-cost-confirm' || action === 'roof-cost-revoke') {
                        if (!x.job || x.job.id !== row.id || x.job.revision !== row.revision + 1)
                          throw Error('Candidate review not confirmed. Refresh job.');
                        setRow(x.job);
                      }
                      return {
                        options: x.options,
                        preview: x.preview,
                        methodProposal: x.methodProposal,
                        methodStatus: x.methodStatus,
                        handoffOptions: x.handoffOptions,
                        handoff: x.handoff,
                      };
                    }}
                    key={row.id}
                    state={state}
                    revision={row.revision}
                    busy={!!busy}
                    run={run}
                    read={async (source) => {
                      const x = await request({
                        action: 'roof-requirements',
                        id: row.id,
                        revision: row.revision,
                        source,
                      });
                      if (
                        !x.roof ||
                        !x.requirements ||
                        !x.requirementsVersion ||
                        x.reviewRevision === undefined
                      )
                        throw Error('Requirements unavailable');
                      return {
                        roof: x.roof,
                        requirements: x.requirements,
                        requirementsVersion: x.requirementsVersion,
                        reviewRevision: x.reviewRevision,
                        costReviewEnabled: x.costReviewEnabled,
                        handoffEnabled: x.handoffEnabled,
                      };
                    }}
                    save={async (source, decision) => {
                      const x = await request({
                        action: 'roof-scope-decision',
                        id: row.id,
                        revision: row.revision,
                        source,
                        decision,
                      });
                      if (
                        !x.job ||
                        !x.roof ||
                        !x.requirements ||
                        !x.requirementsVersion ||
                        x.reviewRevision !== x.job.revision
                      )
                        throw Error('Scope write not confirmed; refresh job');
                      setRow(x.job);
                      return {
                        roof: x.roof,
                        requirements: x.requirements,
                        requirementsVersion: x.requirementsVersion,
                        reviewRevision: x.reviewRevision,
                        costReviewEnabled: x.costReviewEnabled,
                        handoffEnabled: x.handoffEnabled,
                      };
                    }}
                    libraries={async () => {
                      const x = await request({
                        action: 'libraries',
                        id: row.id,
                        requirements: true,
                      });
                      return x.matches ?? [];
                    }}
                  />
                </div>
                <RevisionComparison
                  key={`${row.id}:${row.revision}`}
                  job={row}
                  choices={jobs}
                  busy={!!busy}
                  compare={async (priorId) => {
                    const out = await request({
                      action: 'model-revision-compare',
                      id: row.id,
                      revision: row.revision,
                      priorId,
                      sameScope: true,
                    });
                    if (!out.revisionComparison) throw Error('Comparison unavailable');
                    return out.revisionComparison;
                  }}
                />
                {state.plan && (
                  <section className="qc-owner-card">
                    <h2>Image ScanAssist — optional AI interpretation</h2>
                    <p>
                      OpenAI reads the selected page twice, independently. Native geometry measures
                      the candidates. Only the retained plan image and approved rules are sent to
                      OpenAI, after your explicit consent. Native PDF inspection does not require
                      this step.
                    </p>
                    <p>
                      Model: {model ?? 'Not configured'} · {state.attempts.length}/4 job attempts
                      used · {ss.length}/2 completed · Workspace requests reserved:{' '}
                      {budget ? `${budget.used}/${budget.cap}` : 'unknown'}
                    </p>
                    {!live && (
                      <p className="qc-owner-warning">
                        Live OpenAI is not configured. The drawing and teaching workspace remain
                        available.
                      </p>
                    )}
                    {running ? (
                      <>
                        <p>
                          A scan is running or awaiting confirmation. Refresh to check; no automatic
                          retry.
                        </p>
                        <QcButton
                          disabled={!!busy}
                          onClick={() =>
                            run('Checking interrupted scan…', async () => {
                              await mutate(row, 'recover');
                              await load(row.id);
                            })
                          }
                        >
                          Recover interrupted scan after 3 minutes
                        </QcButton>
                      </>
                    ) : (
                      ss.length < 2 &&
                      state.attempts.length < 4 && (
                        <>
                          <label className="qc-owner-check">
                            <input
                              type="checkbox"
                              checked={consent}
                              onChange={(e) => setConsent(e.target.checked)}
                            />{' '}
                            I authorize up to {state.attempts.length === 0 ? 'two' : 'one'} new
                            OpenAI request{state.attempts.length === 0 ? 's' : ''} for this private
                            plan and company rules.
                          </label>
                          <QcButton
                            variant="primary"
                            disabled={
                              !!busy ||
                              !live ||
                              !consent ||
                              !budget ||
                              budget.used >= budget.cap ||
                              (state.source?.kind === 'image' && !scanRoutingEnabled)
                            }
                            onClick={() => doScan(row)}
                          >
                            {ss.length ? 'Run next scan' : 'Start Intelligence'}
                          </QcButton>
                        </>
                      )
                    )}
                    {state.attempts.map((a) => (
                      <p key={a.id} className="text-sm">
                        {a.state} ·{' '}
                        {a.scan
                          ? `${a.scan.usage?.input ?? '?'} input / ${a.scan.usage?.output ?? '?'} output tokens`
                          : `${a.message ?? 'Waiting'}${a.receipt?.usage ? ` (${a.receipt.usage.input} input / ${a.receipt.usage.output} output tokens)` : ''}`}
                      </p>
                    ))}
                  </section>
                )}
                {state.plan && preview && (
                  <section className="qc-owner-card" id="qc-image-plan">
                    <h2>Image ScanAssist: check plan and scale</h2>
                    <p>
                      Click two endpoints of a known printed dimension, or use the model's suggested
                      endpoints after checking them on the drawing. Enter the actual span in metres.
                      The overlay is a proposal, not accepted geometry.
                    </p>
                    <div className="qc-owner-actions">
                      {ss.map((_, i) => (
                        <QcButton
                          key={i}
                          variant={selection === i ? 'primary' : 'ghost'}
                          disabled={!!busy}
                          onClick={() => setSelection(i)}
                        >
                          Scan {i + 1}
                        </QcButton>
                      ))}
                      <QcButton disabled={!!busy} onClick={() => setCalPoints([])}>
                        Clear calibration points
                      </QcButton>
                      {scan?.geometry.dimension && (
                        <QcButton
                          disabled={!!busy}
                          onClick={() => {
                            setCalPoints(scan.geometry.dimension!.points);
                            setMetres(String(scan.geometry.dimension!.metres));
                          }}
                        >
                          Use suggested dimension: {scan.geometry.dimension.label}
                        </QcButton>
                      )}
                    </div>
                    <svg
                      className="qc-owner-plan"
                      viewBox={`0 0 ${state.plan.width} ${state.plan.height}`}
                      role="img"
                      aria-label="Roof plan with candidate measurements; select calibration endpoints"
                      onClick={(e) => {
                        if (busy) return;
                        const matrix = e.currentTarget.getScreenCTM();
                        if (!matrix) return;
                        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
                          matrix.inverse(),
                        );
                        if (
                          p.x < 0 ||
                          p.y < 0 ||
                          p.x > state.plan!.width ||
                          p.y > state.plan!.height
                        )
                          return;
                        setCalPoints((old) =>
                          old.length === 2 ? [{ x: p.x, y: p.y }] : [...old, { x: p.x, y: p.y }],
                        );
                      }}
                    >
                      <image href={preview} width={state.plan.width} height={state.plan.height} />
                      {scan?.geometry.faces.map((f, i) => (
                        <polygon
                          key={i}
                          points={f.points.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="rgba(255,107,53,.16)"
                          stroke="#e45a20"
                          strokeWidth="3"
                          vectorEffect="non-scaling-stroke"
                        />
                      ))}
                      {scan?.geometry.edges.map((edge, i) => (
                        <polyline
                          key={i}
                          points={edge.points.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="none"
                          stroke={edge.kind === 'uncertain' ? '#be185d' : '#0369a1'}
                          strokeWidth="2"
                          vectorEffect="non-scaling-stroke"
                        />
                      ))}
                      {calPoints.map((p, i) => (
                        <circle
                          key={i}
                          cx={p.x}
                          cy={p.y}
                          r={Math.max(state.plan!.width, state.plan!.height) / 140}
                          fill="#16a34a"
                          stroke="white"
                          strokeWidth="2"
                          vectorEffect="non-scaling-stroke"
                        />
                      ))}
                      {calPoints.length === 2 && (
                        <line
                          x1={calPoints[0].x}
                          y1={calPoints[0].y}
                          x2={calPoints[1].x}
                          y2={calPoints[1].y}
                          stroke="#16a34a"
                          strokeWidth="3"
                          vectorEffect="non-scaling-stroke"
                        />
                      )}
                    </svg>
                    <div className="qc-owner-actions">
                      <label>
                        Actual span (m)
                        <input
                          type="number"
                          min="0.001"
                          step="any"
                          className={input}
                          value={metres}
                          onChange={(e) => setMetres(e.target.value)}
                        />
                      </label>
                      <QcButton
                        variant="primary"
                        disabled={!!busy || calPoints.length !== 2 || !Number(metres)}
                        onClick={() =>
                          run('Saving calibration…', async () => {
                            await mutate(row, 'calibrate', {
                              calibration: { points: calPoints, metres: Number(metres) },
                            });
                            await load(row.id);
                          })
                        }
                      >
                        Confirm dimension
                      </QcButton>
                    </div>
                    <p>
                      {state.calibration
                        ? 'Calibration saved. Independent absolute accuracy is not established.'
                        : 'No calibrated quantity yet.'}
                    </p>
                    {scan?.geometry.notes.map((n, i) => (
                      <p key={i} className="text-sm">
                        • {n}
                      </p>
                    ))}
                  </section>
                )}
                {result && (
                  <section className="qc-owner-card">
                    <h2>4. Verify and calculate</h2>
                    <p>
                      Candidate quantities only. Comparison uses common calibration, so agreement is
                      not absolute accuracy. Missing features, pitch, openings and scope remain
                      unverified.
                    </p>
                    <details>
                      <summary>Measurement and material settings</summary>
                      <div className="qc-owner-grid">
                        <label>
                          Rescan tolerance (%)
                          <input
                            type="number"
                            step="any"
                            min="0"
                            max="100"
                            className={input}
                            value={tolerance}
                            onChange={(e) => setTolerance(e.target.value)}
                          />
                        </label>
                        <label>
                          Reason (required above 1%)
                          <input
                            className={input}
                            maxLength={500}
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                          />
                        </label>
                        <label>
                          Illustrative waste (%)
                          <input
                            type="number"
                            step="any"
                            min="0"
                            max="100"
                            className={input}
                            value={waste}
                            onChange={(e) => setWaste(e.target.value)}
                          />
                        </label>
                      </div>
                      <QcButton
                        disabled={!!busy}
                        onClick={() =>
                          run('Applying settings…', async () => {
                            await mutate(row, 'settings', {
                              policy: {
                                limitPercent: Number(tolerance),
                                ...(reason.trim() ? { reason } : {}),
                              },
                              waste: Number(waste),
                            });
                            await load(row.id);
                          })
                        }
                      >
                        Apply settings
                      </QcButton>
                    </details>
                    <div className="qc-owner-table">
                      <table>
                        <thead>
                          <tr>
                            <th>Measurement</th>
                            <th>Scan 1</th>
                            <th>Scan 2</th>
                            <th>Difference</th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.rows.map((r) => (
                            <tr key={r.label}>
                              <td>{r.label}</td>
                              <td>{fmt(r.a)}</td>
                              <td>{fmt(r.b)}</td>
                              <td>
                                {r.within === null
                                  ? 'Not assessed'
                                  : `${fmt(r.difference)}% · ${r.within ? 'Within tolerance' : 'Investigate'}`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <h3>Material allowance comparison</h3>
                    <p>Original conditional gross roof surface: {fmt(result.a.surface)} m²</p>
                    <p>
                      With {state.waste}% allowance: {fmt(result.material)} m² (not an order
                      quantity).
                    </p>
                    <QcButton
                      disabled={!!busy}
                      onClick={() =>
                        run('Checking pricing libraries…', async () =>
                          setMatches((await request({ action: 'libraries', id: row.id })).matches),
                        )
                      }
                    >
                      Find candidate library items
                    </QcButton>
                    {matches?.map((m) => (
                      <div key={m.label}>
                        <strong>{m.label}</strong>
                        {m.items.length ? (
                          m.items.map((i, k) => (
                            <p key={k}>
                              {i.name} · {i.library} · {i.type}
                            </p>
                          ))
                        ) : (
                          <p>No simple name match — review missing requirement.</p>
                        )}
                      </div>
                    ))}
                    {ss.length === 2 && (
                      <details>
                        <summary>Compare native offcuts methods</summary>
                        <p>
                          Enter a real product profile and check every face's pitch and water
                          direction. This runs the existing native per-lane and bank-first engines,
                          using scan 1 candidate geometry only. It is not a purchase schedule.
                        </p>
                        <div className="qc-owner-grid">
                          {[
                            { label: 'Effective cover (mm)', v: cover, set: setCover },
                            { label: 'Maximum sheet length (mm)', v: maxLength, set: setMaxLength },
                            { label: 'Length increment (mm)', v: increment, set: setIncrement },
                            { label: 'Symmetric side allowance (mm)', v: sideLap, set: setSideLap },
                            { label: 'End allowance (mm)', v: endAllowance, set: setEndAllowance },
                            { label: 'Cut gap (mm)', v: cutGap, set: setCutGap },
                          ].map((f) => (
                            <label key={f.label}>
                              {f.label}
                              <input
                                className={input}
                                type="number"
                                step="any"
                                min="0"
                                value={f.v}
                                onChange={(e) => {
                                  f.set(e.target.value);
                                  setOffcutConfirm(false);
                                  setOffcuts(undefined);
                                }}
                              />
                            </label>
                          ))}
                        </div>
                        {ss[0].geometry.faces.map((f, i) => (
                          <div className="qc-owner-grid" key={i}>
                            <strong>
                              Face {i + 1} · {f.name}
                            </strong>
                            <label>
                              Pitch (°)
                              <input
                                className={input}
                                type="number"
                                min="0"
                                max="75"
                                value={
                                  directions[i]?.pitch ?? (f.pitch === null ? '' : String(f.pitch))
                                }
                                onChange={(e) => {
                                  setDirections((old) => ({
                                    ...old,
                                    [i]: { pitch: e.target.value, angle: old[i]?.angle ?? '' },
                                  }));
                                  setOffcutConfirm(false);
                                  setOffcuts(undefined);
                                }}
                              />
                            </label>
                            <label>
                              Downhill direction on plan
                              <select
                                className={input}
                                value={directions[i]?.angle ?? ''}
                                onChange={(e) => {
                                  setDirections((old) => ({
                                    ...old,
                                    [i]: {
                                      pitch:
                                        old[i]?.pitch ?? (f.pitch === null ? '' : String(f.pitch)),
                                      angle: e.target.value,
                                    },
                                  }));
                                  setOffcutConfirm(false);
                                  setOffcuts(undefined);
                                }}
                              >
                                <option value="">Select direction</option>
                                {[0, 45, 90, 135, 180, 225, 270, 315].map((a, k) => (
                                  <option value={a} key={a}>
                                    {
                                      [
                                        'Right',
                                        'Down-right',
                                        'Down',
                                        'Down-left',
                                        'Left',
                                        'Up-left',
                                        'Up',
                                        'Up-right',
                                      ][k]
                                    }
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                        ))}
                        <label className="qc-owner-check">
                          <input
                            type="checkbox"
                            checked={endForEnd}
                            onChange={(e) => {
                              setEndForEnd(e.target.checked);
                              setOffcutConfirm(false);
                              setOffcuts(undefined);
                            }}
                          />{' '}
                          Product permits end-for-end reuse
                        </label>
                        <label className="qc-owner-check">
                          <input
                            type="checkbox"
                            checked={offcutConfirm}
                            onChange={(e) => setOffcutConfirm(e.target.checked)}
                          />{' '}
                          I have reviewed the face directions, pitch and product assumptions for
                          this conditional calculation.
                        </label>
                        <QcButton
                          variant="secondary"
                          disabled={
                            !!busy ||
                            !offcutConfirm ||
                            !cover ||
                            !maxLength ||
                            ss[0].geometry.faces.some(
                              (f, i) =>
                                !directions[i]?.angle ||
                                (directions[i]?.pitch ??
                                  (f.pitch === null ? '' : String(f.pitch))) === '',
                            )
                          }
                          onClick={() =>
                            run('Calculating native offcuts…', async () => {
                              const r = await request({
                                action: 'offcuts',
                                id: row.id,
                                revision: row.revision,
                                input: {
                                  coverMm: Number(cover),
                                  maxLengthMm: Number(maxLength),
                                  incrementMm: Number(increment),
                                  sideLapMm: Number(sideLap),
                                  endAllowanceMm: Number(endAllowance),
                                  cutGapMm: Number(cutGap),
                                  allowEndForEnd: endForEnd,
                                  confirmed: true,
                                  directions: ss[0].geometry.faces.map((f, i) => ({
                                    pitch: Number(directions[i]?.pitch ?? f.pitch),
                                    angle: Number(directions[i]?.angle),
                                  })),
                                },
                              });
                              setOffcuts(r.offcuts);
                            })
                          }
                        >
                          Compare material layouts
                        </QcButton>
                        {offcuts?.rows.map((r) => (
                          <div key={r.mode}>
                            <strong>{r.mode}</strong>
                            {r.held ? (
                              <p>{r.held.join(' · ')}</p>
                            ) : (
                              <p>
                                Gross surface {fmt(r.projectedGross)} m² · supplied cover{' '}
                                {fmt(r.suppliedCover)} m² · {fmt(r.lineal)} lineal m · {r.sheets}{' '}
                                sheets
                              </p>
                            )}
                          </div>
                        ))}
                      </details>
                    )}
                    <p className="qc-owner-warning">
                      Physical sloping edge lengths, labour, exact product coverage and completeness
                      still require qualified inputs. No pricing or ordering is enabled.
                    </p>
                    <label>
                      Review notes / proposed corrections
                      <textarea
                        className={input}
                        rows={3}
                        maxLength={4000}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </label>
                    <div className="qc-owner-actions">
                      <QcButton
                        variant="primary"
                        disabled={!!busy || ss.length !== 2 || !note.trim()}
                        onClick={() =>
                          run('Recording review…', async () => {
                            await mutate(row, 'review', { note });
                            await load(row.id);
                          })
                        }
                      >
                        Save review notes
                      </QcButton>
                      <QcButton
                        disabled={!!busy || !note.trim()}
                        onClick={() => {
                          setSubject('Correction from ' + state.title);
                          setTeaching(note);
                          setTab('teach');
                          run('Loading knowledge…', async () =>
                            setRules((await request({ action: 'rules' })).rules ?? []),
                          );
                        }}
                      >
                        Teach from correction
                      </QcButton>
                    </div>
                    {state.reviewedAt && (
                      <p role="status">Review notes saved. Quantities remain candidates.</p>
                    )}
                  </section>
                )}
              </>
            )
          )}
        </>
      )}
      <QcHostedDialogScope enabled>{picker.modal}</QcHostedDialogScope>
    </div>
  );
}
