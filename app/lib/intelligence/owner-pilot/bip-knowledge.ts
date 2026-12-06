/** B395b: read-only projection of current BIP and canonical native settings.
 * No raw document bytes, provider, alternate store or commercial tool. */
import { ensure, text, integer, hash, id, unique } from '../contracts/validation';
import { digest, canonicalJson } from '../policy/approval';
import { bipId, type BipRow } from './bip';
import { interviewState, INTERVIEW_QUESTIONS } from './bip-interview';
import { historicalAllowances } from './bip-learning';
import type { defaultsStatus } from './company-defaults';
import {
  rankKnowledgeWithCoverage,
  parseKnowledgeSource,
  sourceVisible,
  refKey,
  type KnowledgeSource,
  type SourceRef,
} from '../../smart-assistant/intelligence/private-knowledge';
type Defaults = ReturnType<typeof defaultsStatus>;
export type BipKnowledgeFact = {
  ref: SourceRef;
  title: string;
  value: string;
  category: 'confirmed-practice' | 'native-default' | 'historical-observation';
  scope: 'private-profile' | 'company';
  actor: string;
  at: string;
  profileRevision: number | null;
  source:
    | { kind: 'interview'; profileId: string; key: string; answerRevision: number }
    | { kind: 'native-rule'; ruleId: string; rulesRevision: string }
    | {
        kind: 'historical-allowance';
        profileId: string;
        jobId: string;
        documentId: string;
        observationId: string;
        sourceHash: string;
        location: string;
      };
  instructionAuthority: false;
  commercialWriteAuthorized: false;
};
export type BipKnowledgeView = {
  profileRevision: number | null;
  rulesRevision: string;
  asOf: string;
  facts: BipKnowledgeFact[];
  matched: number;
  available: number;
  defaultsConflict: boolean;
  historicalComparableJobs: number;
  historicalConflictJobs: number;
  commercialWriteAuthorized: false;
};
type Snapshot = {
  profileRevision: number | null;
  rulesRevision: string;
  facts: BipKnowledgeFact[];
  defaultsConflict: boolean;
  historicalComparableJobs: number;
  historicalConflictJobs: number;
};
function snapshot(
  company: string,
  user: string,
  row: BipRow | null,
  defaults: Defaults,
  now: number,
): Snapshot {
  const profileId = bipId(company, user);
  const facts: BipKnowledgeFact[] = [];
  const common = {
    instructionAuthority: false as const,
    commercialWriteAuthorized: false as const,
  };
  const time = (at: string) => {
    const ms = Date.parse(at);
    integer(ms, 'knowledge source time', 1, now);
    return new Date(ms).toISOString();
  };
  if (row) {
    ensure(row.id === profileId, 'private knowledge profile scope');
    const state = interviewState(row, company, user);
    for (const entry of state.entries) {
      if (entry.state !== 'confirmed') continue;
      const q = INTERVIEW_QUESTIONS.find((q) => q.key === entry.key)!;
      facts.push({
        ...common,
        ref: { kind: 'user_statement', id: `${profileId}:${entry.key}`, revision: digest(entry) },
        title: q.label,
        value: entry.value!,
        category: 'confirmed-practice',
        scope: 'private-profile',
        actor: user,
        at: time(entry.at),
        profileRevision: row.revision,
        source: {
          kind: 'interview',
          profileId,
          key: entry.key,
          answerRevision: entry.profileRevision,
        },
      });
    }
  }
  // Only actual active, independently approved native rule, not attempts or inferred rates.
  hash(defaults.revision, 'native defaults revision');
  ensure(defaults.conflict === defaults.active.length > 1, 'native defaults conflict');
  if (!defaults.conflict) {
    for (const a of defaults.active) {
      id(a.ruleId, 'native rule id');
      const at = time(new Date(a.approvedAtMs).toISOString());
      const fields = [
        [
          'repeatability',
          'Native repeatability tolerance',
          `${a.settings.policy.limitPercent}% — review tolerance for new isolated jobs, not a completeness waiver.`,
        ],
        [
          'waste',
          'Native illustrative material waste allowance',
          `${a.settings.illustrativeWastePercent}% — illustrative new-job setting, not actual purchasing quantity.`,
        ],
      ] as const;
      for (const [key, title, value] of fields)
        facts.push({
          ...common,
          ref: { kind: 'approved_memory', id: `${a.ruleId}:${key}`, revision: digest(a) },
          title,
          value,
          category: 'native-default',
          scope: 'company',
          actor: a.actorId,
          at,
          profileRevision: null,
          source: { kind: 'native-rule', ruleId: a.ruleId, rulesRevision: defaults.revision },
        });
    }
  }
  let historicalComparableJobs = 0,
    historicalConflictJobs = 0;
  if (row) {
    const eligible = {
      ...row.state,
      jobs: row.state.jobs.map((j) => ({
        ...j,
        documents: j.documents.filter((d) => !d.deletion && !d.processing),
      })),
    };
    const history = historicalAllowances(eligible);
    historicalComparableJobs = history.comparableJobs;
    historicalConflictJobs = history.conflicts.length;
    // The existing comparison excludes held-out/withdrawn jobs and observations. Preserve every exact source pointer; conflicts remain separate.
    for (const j of history.jobs)
      for (const o of j.observations) {
        hash(o.sourceHash, 'historical source hash');
        ensure(o.actor === user, 'historical observation actor');
        facts.push({
          ...common,
          ref: {
            kind: 'observed_document',
            id: o.id,
            revision: digest({ jobId: j.jobId, observation: o }),
          },
          title: 'Historical material area allowance observation',
          value: `${o.physicalM2} m² physical; ${o.materialM2} m² material; ${o.percent}% observed allowance. Not a current rule, rate or purchase instruction.`,
          category: 'historical-observation',
          scope: 'private-profile',
          actor: o.actor,
          at: time(o.at),
          profileRevision: row.revision,
          source: {
            kind: 'historical-allowance',
            profileId,
            jobId: j.jobId,
            documentId: o.documentId,
            observationId: o.id,
            sourceHash: o.sourceHash,
            location: text(o.location, 'historical location', 200),
          },
        });
      }
  }
  ensure(facts.length <= 500, 'private knowledge catalog capacity');
  unique(facts, (f) => refKey(f.ref), 'private knowledge source identity');
  return {
    profileRevision: row?.revision ?? null,
    rulesRevision: defaults.revision,
    facts,
    defaultsConflict: defaults.conflict,
    historicalComparableJobs,
    historicalConflictJobs,
  };
}
export type KnowledgePorts = {
  authorize: () => Promise<void>;
  readProfile: (id: string) => Promise<BipRow | null>;
  readDefaults: () => Promise<Defaults>;
  now?: () => number;
};
export async function readBipKnowledge(
  company: string,
  user: string,
  raw: unknown,
  ports: KnowledgePorts,
): Promise<BipKnowledgeView> {
  const query = text(raw, 'private knowledge query', 300).trim();
  const now = ports.now ?? Date.now;
  await ports.authorize();
  const row = await ports.readProfile(bipId(company, user)),
    defaults = await ports.readDefaults();
  const first = snapshot(company, user, row, defaults, now());
  // Independent reread and fresh scope check. A changed or deleted source is not returned as current.
  await ports.authorize();
  const again = await ports.readProfile(bipId(company, user)),
    current = await ports.readDefaults();
  const asOf = now();
  const verified = snapshot(company, user, again, current, asOf);
  ensure(canonicalJson(first) === canonicalJson(verified), 'private knowledge changed; retry');
  await ports.authorize();
  const context = {
    scope: { kind: 'intake' as const, companyId: company, intakeId: bipId(company, user) },
    userId: user,
    nowMs: asOf,
  };
  const sources: KnowledgeSource[] = verified.facts
    .map((f) =>
      parseKnowledgeSource({
        ref: f.ref,
        title: f.title,
        body: f.value,
        audience:
          f.scope === 'company'
            ? { kind: 'company', companyId: company }
            : { kind: 'user', companyId: company, userId: user },
        certainty: f.category === 'native-default' ? 'approved' : 'observed',
        updatedAtMs: Date.parse(f.at),
        privateVerified: true,
      }),
    )
    .filter((s) => sourceVisible(s, context));
  const overview = /^(overview|all|summary)$/i.test(query);
  const ranked = overview
    ? { matched: sources.length, hits: sources.slice(0, 20).map((s) => ({ ref: s.ref })) }
    : rankKnowledgeWithCoverage(query, sources, context, 20);
  const facts = ranked.hits.map(
    (h) =>
      verified.facts.find(
        (f) =>
          f.ref.kind === h.ref.kind && f.ref.id === h.ref.id && f.ref.revision === h.ref.revision,
      )!,
  );
  return {
    profileRevision: verified.profileRevision,
    rulesRevision: verified.rulesRevision,
    asOf: new Date(asOf).toISOString(),
    facts,
    matched: ranked.matched,
    available: sources.length,
    defaultsConflict: verified.defaultsConflict,
    historicalComparableJobs: verified.historicalComparableJobs,
    historicalConflictJobs: verified.historicalConflictJobs,
    commercialWriteAuthorized: false,
  };
}
