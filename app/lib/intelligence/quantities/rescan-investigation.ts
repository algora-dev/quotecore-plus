/** B373: deterministic, evidence-directed investigation queue. No provider calls,
 * automated scan dispatch, measurement mutation, approval or supersession. */
import { digest } from '../policy/approval';
import { verifyPhysicalLedger, type PhysicalLedger } from './physical-ledger';
import type { JobScope } from '../contracts/evidence';
import type { RescanReport, RescanFinding } from './rescan-evidence';
type TaskKind =
  | 'acquire-independent-scan'
  | 'verify-retained-artifacts'
  | 'verify-source-scope'
  | 'complete-features'
  | 'verify-calibration'
  | 'verify-count'
  | 'verify-pitch'
  | 'verify-feature'
  | 'check-absolute-accuracy'
  | 'inspect-remaining-findings';
type Target = { sourceId: string; locator: string };
export type InvestigationTask = {
  kind: TaskKind;
  feature: string;
  blocking: boolean;
  scanIds: string[];
  codes: string[];
  targets: Target[];
  instruction: string;
  priority: number;
};
const instructions: Record<TaskKind, string> = {
  'acquire-independent-scan':
    'Acquire a genuinely independent full-scope scan of the same revision; retain original readings and failed attempts.',
  'verify-retained-artifacts':
    'Retrieve and verify original source, saved takeoff and capture bytes before conditional calculations.',
  'verify-source-scope':
    'Resolve document revision, boundary and feature correspondence before comparing numbers.',
  'complete-features':
    'Locate missing, unmatched or unknown features on the source; verify scope and opening completeness.',
  'verify-calibration':
    'Independently reread the dimension or original calibration reference; do not adjust to match the prior scan.',
  'verify-count':
    'Recount the individual feature instances directly on the source; counts must match exactly.',
  'verify-pitch':
    'Independently read pitch and direction evidence from the drawing/section before recomputing physical area.',
  'verify-feature':
    'Rescan the affected feature against its source evidence, then reconstruct related quantities with native engines.',
  'check-absolute-accuracy':
    'Independently verify calibration, coverage and accuracy; agreement does not establish correctness.',
  'inspect-remaining-findings':
    'Review omitted discrepancies from the full retained scan evidence before any resolution.',
};
export function buildRescanInvestigation(
  scope: JobScope,
  ledger: PhysicalLedger,
  head: string,
  report: RescanReport,
) {
  verifyPhysicalLedger(ledger, scope, head);
  const current = ledger.revisions.at(-1)!;
  const tasks = new Map<string, InvestigationTask>();
  const target = (sourceId: string, locator: string): Target => ({ sourceId, locator });
  const planTarget = target(
    current.binding.planId,
    current.geometry.planViewId ?? current.binding.planId,
  );
  const add = (
    kind: TaskKind,
    feature: string,
    blocking: boolean,
    priority: number,
    scans: string[] = [],
    codes: string[] = [],
    targets: Target[] = [planTarget],
  ) => {
    const key = JSON.stringify([kind, feature]);
    const prev = tasks.get(key);
    const t: InvestigationTask = prev ?? {
      kind,
      feature,
      blocking,
      priority,
      scanIds: [],
      codes: [],
      targets: [],
      instruction: instructions[kind],
    };
    t.blocking ||= blocking;
    t.priority = Math.min(t.priority, priority);
    t.scanIds = [...new Set([...t.scanIds, ...scans])].sort();
    t.codes = [...new Set([...t.codes, ...codes])].sort();
    t.targets = [
      ...new Map([...t.targets, ...targets].map((x) => [JSON.stringify(x), x])).values(),
    ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    tasks.set(key, t);
  };
  const locate = (f: RescanFinding) => {
    const k = f.feature;
    const refs: Target[] = [];
    for (const r of ledger.revisions) {
      const cite = (c: { sourceId: string; locator: string }) =>
        refs.push(target(c.sourceId, c.locator));
      if (k.startsWith('dimension:') || k.startsWith('registered-span:')) {
        const d = r.input.dimensions.find((x) => x.id === k.slice(k.indexOf(':') + 1));
        if (d) cite(d.cite);
      }
      if (k.startsWith('height:')) {
        const h = r.input.heights.find((x) => x.id === k.slice(7));
        if (h?.cite) cite(h.cite);
      }
      if (k.startsWith('pitch-check:')) {
        const p = r.input.pitchChecks?.find((x) => x.id === k.slice(12));
        if (p) cite(p.cite);
      }
      if (k.startsWith('raw:')) {
        for (const o of r.rawReadings)
          if (k === 'raw:' + JSON.stringify([o.sourceId, o.locator, o.unit, o.basis]))
            refs.push(target(o.sourceId, o.locator));
      }
      for (const face of r.input.faces)
        if (k.startsWith('face:' + face.id + ':')) {
          cite(face.cite);
          if (k.endsWith(':pitch') && face.pitchEvidence) cite(face.pitchEvidence);
        }
      for (const opening of r.input.openings)
        if (k.startsWith('opening:' + opening.id + ':')) cite(opening.cite);
    }
    return refs.length ? refs : [planTarget];
  };
  const from = (f: RescanFinding, blocking: boolean) => {
    let kind: TaskKind = 'verify-feature',
      priority = 4;
    if (f.code === 'different-source-or-boundary' || f.code === 'ambiguous-feature-identity') {
      kind = 'verify-source-scope';
      priority = 0;
    } else if (
      [
        'missing-original-readings',
        'incomplete-geometry',
        'unknown-or-partial',
        'unmatched-feature',
      ].includes(f.code)
    ) {
      kind = 'complete-features';
      priority = 1;
    } else if (f.unit === 'each') {
      kind = 'verify-count';
      priority = 1;
    } else if (
      f.feature.startsWith('raw:') ||
      f.feature.startsWith('dimension:') ||
      f.feature.startsWith('registered-span:') ||
      f.feature.startsWith('height:')
    ) {
      kind = 'verify-calibration';
      priority = 2;
    } else if (f.unit === 'deg') {
      kind = 'verify-pitch';
      priority = 3;
    }
    add(
      kind,
      f.feature,
      blocking,
      priority + (blocking ? 0 : 10),
      [f.firstScan, f.secondScan],
      [f.code],
      locate(f),
    );
  };
  if (report.state === 'not-assessed') add('acquire-independent-scan', 'roof', true, 0);
  if (report.state === 'within-tolerance' && !report.artifactBytesVerified)
    add('verify-retained-artifacts', 'roof', true, 0);
  for (const f of report.findings) from(f, true);
  for (const f of report.defaultOnlyFindings) from(f, false);
  if (report.omittedFindings || report.omittedDefaultFindings)
    add('inspect-remaining-findings', 'roof', report.omittedFindings > 0, 0);
  add('check-absolute-accuracy', 'roof', true, 20);
  const ordered = [...tasks.values()]
    .filter((t) => t.kind !== 'check-absolute-accuracy')
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.kind.localeCompare(b.kind) ||
        a.feature.localeCompare(b.feature),
    );
  const result = {
    version: 1 as const,
    measurementHead: head,
    policy: report.policy,
    receiptFingerprint: report.receiptFingerprint,
    tasks: [
      ...ordered.slice(0, 99),
      tasks.get(JSON.stringify(['check-absolute-accuracy', 'roof']))!,
    ],
    omittedTasks: Math.max(0, ordered.length - 99),
    automaticDispatch: false as const,
    automaticCorrection: false as const,
    quantityApproved: false as const,
  };
  return { ...result, fingerprint: digest(result) };
}
export type RescanInvestigation = ReturnType<typeof buildRescanInvestigation>;
