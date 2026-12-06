/** R6.4: one authorized evidence catalog; content stays in native records.
 * Ranking is deterministic, bounded and deliberately not a commercial rule engine. */
import { parseScope, sameScope, type JobScope } from '../../intelligence/contracts/evidence';
import { activeMemory, parseMemory, type MemoryRecord } from '../../intelligence/contracts/memory';
import {
  choice,
  ensure,
  hash,
  id,
  integer,
  list,
  record,
  text,
  unique,
} from '../../intelligence/contracts/validation';
import { digest } from '../../intelligence/policy/approval';
export const SOURCE_KINDS = [
  'note',
  'file',
  'measurement',
  'estimate',
  'approved_memory',
  'user_statement',
  'observed_document',
  'external_fact',
  'work_product',
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type SourceRef = { kind: SourceKind; id: string; revision: string };
export type Audience =
  | { kind: 'company'; companyId: string }
  | { kind: 'job'; scope: JobScope }
  | { kind: 'user'; companyId: string; userId: string };
export type KnowledgeSource = {
  ref: SourceRef;
  audience: Audience;
  title: string;
  body: string;
  updatedAtMs: number;
  expiresAtMs?: number;
  certainty: 'canonical' | 'approved' | 'observed' | 'candidate';
  privateVerified: boolean;
};
export type KnowledgeContext = { scope: JobScope; userId: string; nowMs: number };
export const refKey = (r: Pick<SourceRef, 'kind' | 'id'>) => `${r.kind}:${r.id}`;
export function parseRef(raw: unknown): SourceRef {
  const r = record(raw, 'source reference', ['kind', 'id', 'revision']);
  return {
    kind: choice(r.kind, 'kind', SOURCE_KINDS),
    id: id(r.id, 'source id'),
    revision: hash(r.revision, 'source revision'),
  };
}
export function parseRefs(raw: unknown): SourceRef[] {
  const refs = list(raw, 'dependencies', parseRef, 100);
  unique(refs, refKey, 'dependency identity');
  return refs.sort((a, b) => refKey(a).localeCompare(refKey(b), 'en'));
}
/** Reconstruct exact public evidence fields; reject unknown storage/credential
 * fields rather than spreading adapter rows into model results. */
export function parseAudience(raw: unknown): Audience {
  const a = record(raw, 'audience', ['kind', 'companyId', 'scope', 'userId']);
  const kind = choice(a.kind, 'audience kind', ['company', 'job', 'user'] as const);
  if (kind === 'job') {
    ensure(a.companyId === undefined && a.userId === undefined, 'job audience fields');
    return { kind, scope: parseScope(a.scope) };
  }
  ensure(
    a.scope === undefined && (kind === 'user') === (a.userId !== undefined),
    'audience fields',
  );
  const companyId = id(a.companyId, 'audience company');
  return kind === 'company'
    ? { kind, companyId }
    : { kind, companyId, userId: id(a.userId, 'audience user') };
}
export function parseKnowledgeSource(raw: unknown): KnowledgeSource {
  const s = record(raw, 'knowledge source', [
    'ref',
    'audience',
    'title',
    'body',
    'updatedAtMs',
    'expiresAtMs',
    'certainty',
    'privateVerified',
  ]);
  ensure(typeof s.privateVerified === 'boolean', 'source privacy proof');
  const ref = parseRef(s.ref),
    certainty = choice(s.certainty, 'certainty', [
      'canonical',
      'approved',
      'observed',
      'candidate',
    ] as const);
  ensure(ref.kind !== 'work_product' || certainty === 'candidate', 'work product certainty');
  ensure(ref.kind !== 'approved_memory' || certainty === 'approved', 'memory certainty');
  return {
    ref,
    audience: parseAudience(s.audience),
    title: text(s.title, 'source title', 300),
    body: text(s.body, 'source body', 120000),
    updatedAtMs: integer(s.updatedAtMs, 'source time', 1),
    ...(s.expiresAtMs === undefined
      ? {}
      : { expiresAtMs: integer(s.expiresAtMs, 'source expiry', 1) }),
    certainty,
    privateVerified: s.privateVerified,
  };
}
export function audienceVisible(a: Audience, c: KnowledgeContext): boolean {
  return a.kind === 'job'
    ? sameScope(parseScope(a.scope), c.scope)
    : a.companyId === c.scope.companyId &&
        (a.kind === 'company' || (a.kind === 'user' && a.userId === c.userId));
}
export function sourceVisible(s: KnowledgeSource, c: KnowledgeContext): boolean {
  parseRef(s.ref);
  integer(s.updatedAtMs, 'source time', 1);
  if (s.expiresAtMs !== undefined) integer(s.expiresAtMs, 'expiry', 1);
  return (
    s.privateVerified === true &&
    audienceVisible(s.audience, c) &&
    s.updatedAtMs <= c.nowMs &&
    (s.expiresAtMs === undefined || s.expiresAtMs > c.nowMs)
  );
}
/** Existing approved memory, not a duplicate memory collection. Caller must
 * check original evidence, approver and current ACL (LearningService journal). */
export function memorySource(
  raw: MemoryRecord,
  c: KnowledgeContext,
  authorized: boolean,
  updatedAtMs: number,
): KnowledgeSource | null {
  const m = parseMemory(raw);
  if (
    !authorized ||
    !activeMemory(m, {
      companyId: c.scope.companyId,
      userId: c.userId,
      ...(c.scope.kind === 'quote' ? { quoteId: c.scope.quoteId } : {}),
      nowMs: c.nowMs,
    })
  )
    return null;
  const audience: Audience =
    m.scope.kind === 'job'
      ? {
          kind: 'job',
          scope: { kind: 'quote', companyId: m.scope.companyId, quoteId: m.scope.quoteId },
        }
      : m.scope;
  const source: KnowledgeSource = {
    ref: { kind: 'approved_memory', id: m.id, revision: digest(m) },
    audience,
    title: m.subject,
    body: m.content,
    updatedAtMs,
    certainty: 'approved',
    privateVerified: true,
    ...(m.expiresAtMs === undefined ? {} : { expiresAtMs: m.expiresAtMs }),
  };
  return sourceVisible(source, c) ? source : null;
}
const words = (s: string): string[] =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];
const stop = new Set([
  'a',
  'an',
  'and',
  'the',
  'of',
  'for',
  'to',
  'in',
  'on',
  'is',
  'our',
  'my',
  'me',
  'please',
  'find',
]);
const terms = (s: string) => words(s).filter((x) => !stop.has(x));
export type SearchHit = {
  ref: SourceRef;
  title: string;
  excerpt: string;
  excerptStart: number;
  excerptTruncated: boolean;
  audience: Audience;
  certainty: KnowledgeSource['certainty'];
  updatedAtMs: number;
  score: number;
  instructionAuthority: false;
};
/** Title and phrase weighting + capped term frequency and IDF. No network,
 * embeddings, model or persisted second copy of private text. ACL filtering
 * precedes even corpus statistics. No untrusted document text is an instruction. */
export function rankKnowledge(
  query: unknown,
  sources: readonly KnowledgeSource[],
  c: KnowledgeContext,
  limit = 10,
): SearchHit[] {
  return rankKnowledgeWithCoverage(query, sources, c, limit).hits;
}
export function rankKnowledgeWithCoverage(
  query: unknown,
  sources: readonly KnowledgeSource[],
  c: KnowledgeContext,
  limit = 10,
): { hits: SearchHit[]; matched: number } {
  const q = text(query, 'search query', 300);
  integer(limit, 'result limit', 1, 20);
  ensure(sources.length <= 500, 'bounded source catalog');
  const tokens = [...new Set(terms(q))];
  if (!tokens.length) return { hits: [], matched: 0 };
  ensure(tokens.length <= 32, 'search terms');
  const querySet = new Set(tokens);
  const eligible = sources.filter((s) => sourceVisible(s, c)).map(parseKnowledgeSource);
  unique(eligible, (s) => refKey(s.ref), 'current source identity');
  const docs = eligible.map((s) => {
    const t = new Set(words(s.title).filter((x) => querySet.has(x))),
      counts = new Map<string, number>();
    for (const token of words(s.body))
      if (querySet.has(token)) counts.set(token, Math.min(3, (counts.get(token) ?? 0) + 1));
    return { s, t, counts };
  });
  const weights = new Map(
    tokens.map((token) => [
      token,
      1 +
        Math.log(
          (docs.length + 1) /
            (1 + docs.filter((d) => d.t.has(token) || d.counts.has(token)).length),
        ),
    ]),
  );
  const phrase = ' ' + terms(q).join(' ') + ' ';
  const ranked = docs
    .flatMap(({ s, t, counts }) => {
      const matches = tokens.filter((x) => t.has(x) || counts.has(x));
      if (!matches.length) return [];
      const score =
        matches.reduce(
          (n, x) => n + weights.get(x)! * ((t.has(x) ? 4 : 0) + (counts.get(x) ?? 0)),
          0,
        ) *
          (matches.length / tokens.length) +
        ((' ' + terms(s.title).join(' ') + ' ').includes(phrase) ? 5 : 0);
      return [{ s, score }];
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.s.updatedAtMs - a.s.updatedAtMs ||
        refKey(a.s.ref).localeCompare(refKey(b.s.ref), 'en'),
    );
  // Only construct exact source excerpts for returned hits, not every candidate.
  const hits = ranked.slice(0, limit).map(({ s, score }) => {
    let matchAt = 0;
    for (const m of s.body.matchAll(/[\p{L}\p{N}]+/gu)) {
      if (words(m[0]).some((x) => querySet.has(x))) {
        matchAt = m.index ?? 0;
        break;
      }
    }
    const offset = Math.max(0, matchAt - 120);
    const excerpt = s.body.slice(offset, offset + 600);
    return {
      ref: s.ref,
      title: s.title,
      excerpt,
      excerptStart: offset,
      excerptTruncated: offset > 0 || offset + excerpt.length < s.body.length,
      audience: s.audience,
      certainty: s.certainty,
      updatedAtMs: s.updatedAtMs,
      score,
      instructionAuthority: false as const,
    };
  });
  return { hits, matched: ranked.length };
}

/** Native quote_notes projection: existing schema is company-visible, not
 * user-private. The job scope remains bound to the actual quote. A trusted
 * server must establish current ACL and privacy/export eligibility first. */
export type QuoteNoteRow = {
  id: string;
  quote_id: string;
  company_id: string;
  created_by_user_id: string | null;
  title: string;
  body: string;
  created_at: string;
  updated_at: string;
};
export function projectQuoteNote(
  row: QuoteNoteRow,
  c: KnowledgeContext,
  authorizedPrivate: boolean,
): KnowledgeSource | null {
  if (
    !authorizedPrivate ||
    c.scope.kind !== 'quote' ||
    row.company_id !== c.scope.companyId ||
    row.quote_id !== c.scope.quoteId
  )
    return null;
  const updatedAtMs = Date.parse(row.updated_at);
  integer(updatedAtMs, 'note update', 1);
  if (updatedAtMs > c.nowMs) return null;
  const title = text(row.title, 'note title', 100),
    body = text(row.body, 'note body', 2000);
  const identity = {
    id: id(row.id, 'note id'),
    quote_id: row.quote_id,
    company_id: row.company_id,
    created_by_user_id: row.created_by_user_id,
    title,
    body,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  return {
    ref: { kind: 'note', id: identity.id, revision: digest(identity) },
    audience: { kind: 'job', scope: c.scope },
    title,
    body,
    updatedAtMs,
    certainty: 'observed',
    privateVerified: true,
  };
}
/** Existing verified document extraction or file metadata, not a second file
 * reader. The immutable content hash must come from the trusted blob verifier,
 * not client filename, timestamp or signed URL. No signed URL leaves this API. */
export type QuoteFileRow = {
  id: string;
  quote_id: string;
  company_id: string;
  file_name: string;
  file_type: string;
  file_size: number;
  uploaded_at: string;
};
export function projectQuoteFile(
  row: QuoteFileRow,
  c: KnowledgeContext,
  proof: {
    authorizedPrivate: boolean;
    blobHash: string;
    extraction?: { blobHash: string; version: string; text: string };
  },
): KnowledgeSource | null {
  if (
    !proof.authorizedPrivate ||
    c.scope.kind !== 'quote' ||
    row.company_id !== c.scope.companyId ||
    row.quote_id !== c.scope.quoteId
  )
    return null;
  if (proof.extraction && proof.extraction.blobHash !== proof.blobHash) return null;
  const updatedAtMs = Date.parse(row.uploaded_at);
  integer(updatedAtMs, 'file uploaded', 1);
  if (updatedAtMs > c.nowMs) return null;
  const title = text(row.file_name, 'file name', 300),
    type = text(row.file_type, 'file type', 100),
    bytes = integer(row.file_size, 'file bytes', 1),
    blobHash = hash(proof.blobHash, 'blob hash');
  const body = proof.extraction
    ? text(proof.extraction.text, 'file text', 120000)
    : `File: ${title}; type: ${type}; size: ${bytes} bytes. Content not extracted.`;
  const identity = {
    id: id(row.id, 'file id'),
    scope: c.scope,
    title,
    type,
    bytes,
    uploadedAtMs: updatedAtMs,
    blobHash,
    extraction: proof.extraction
      ? { version: id(proof.extraction.version, 'extraction version'), hash: digest(body) }
      : null,
  };
  return {
    ref: { kind: 'file', id: identity.id, revision: digest(identity) },
    audience: { kind: 'job', scope: c.scope },
    title,
    body,
    updatedAtMs,
    certainty: 'observed',
    privateVerified: true,
  };
}
