/** A read-only view of the server's current review packet. The question selects
 * a view. It never supplies evidence, permissions, action arguments or a URL. */
import { choice, ensure, id, record, text } from '../contracts/validation';
import { canonicalJson } from '../policy/approval';
import { isRoutineEstimateReview } from './job-readiness';
import { onActiveSource, reviewEditor } from '../../smart-assistant/v2/job-review-wire';
import type { ReviewTask, ReviewTaskPacket } from './review-tasks';
import type { CanonicalRoof } from '../roofing/canonical-review';

export type JobAssistantContext = {
  companyId: string;
  actorId: string;
  jobId: string;
  revision: number;
  packetFingerprint: string;
  sourceFingerprint: string;
  sourceId: string;
  sourceHash: string;
  page: number | null;
};

type Permissions = { settings: boolean; interview: boolean };
type Ports = {
  read: (jobId: string) => Promise<{ packet: ReviewTaskPacket; candidate?: () => CanonicalRoof | null }>;
  verify: (jobId: string, revision: number) => Promise<void>;
};
export type JobQuestion = 'inspect' | 'explain' | 'correction' | 'teaching' | 'ask';

const clip = (value: string, limit: number) =>
  value.length > limit ? value.slice(0, limit - 1) + '…' : value;

function reference(task: ReviewTask, suggestEditor: boolean) {
  const editor = suggestEditor ? reviewEditor(task) : undefined;
  return {
    taskId: task.id,
    fingerprint: task.fingerprint,
    status: task.status,
    found: clip(task.resolutionSummary ?? task.found, 360),
    reason: clip(task.reason, 420),
    next: suggestEditor && task.status !== 'resolved' ? task.how.slice(0, 3).map(s => clip(s, 240)) : [],
    editor: editor?.id ?? null,
  };
}

// Only match typed topics. Extracted notes, filenames, tool output and business
// instructions are never parsed as commands. Ambiguous requests stay unanswered.
function matchQuestion(raw: unknown, tasks: ReviewTask[], selected: boolean) {
  const q = text(raw, 'job question', 480).normalize('NFKC').toLowerCase();
  if (/\b(remember|preference|future jobs?|standing rule|interview)\b/.test(q))
    return { intent: 'teaching', tasks: [] } as const;
  if (/\b(send|approve|apply|save|delete|dismiss|exclude|reprice|accept)\b/.test(q))
    return { intent: 'unsupported', tasks: [] } as const;
  if (!selected && /\b(area|surface|measured|measurements|results|summary|overview)\b/.test(q) &&
      !/\b(why|fix|held|missing|blocked|change)\b/.test(q))
    return { intent: 'inspect', tasks } as const;
  const topics: [RegExp, (t: ReviewTask) => boolean][] = [
    [/\b(scale|calibrat\w*|dimension)\b/, t => t.kind === 'calibration'],
    [/\b(pitch|pitches|slope)\b/, t => t.id === 'geometry:pitch'],
    [/\b(product|component|pricing|price|rate)s?\b/, t => t.kind === 'component'],
    [/\b(scope|inclusion|exclusion)\b/, t => t.kind === 'scope'],
    [/\b(geometry|measurements?|quantit(?:y|ies))\b/, t => t.kind === 'geometry'],
    [/\b(drawings?|sources?|files?)\b/, t => t.kind === 'source'],
    [/\b(held|holds?|blocked|blocking|missing)\b/, t => t.status === 'held'],
  ];
  const topic = topics.find(([pattern]) => pattern.test(q));
  const terms = q.split(/[^a-z0-9-]+/);
  const requirements = tasks.filter(t => t.requirement && terms.includes(t.requirement));
  const matches = requirements.length ? requirements : topic ? tasks.filter(topic[1]) : tasks;
  const correction = /\b(how|fix|correct|edit|change|resolve|next)\b/.test(q);
  if (!topic && !requirements.length && !(selected && /\b(why|how|this|explain|fix|next)\b/.test(q))
      && !/\b(results?|findings?|checks?|summary|overview|next)\b/.test(q))
    return { intent: 'unsupported', tasks: [] } as const;
  return { intent: correction ? 'correction' : 'explain', tasks: matches } as const;
}

export async function answerJobQuestion(
  company: string, actor: string, raw: unknown, permissions: Permissions, ports: Ports,
) {
  const r = record(raw, 'job question', ['context', 'taskId', 'intent', 'question']);
  const context = record(r.context, 'job context', [
    'companyId', 'actorId', 'jobId', 'revision', 'packetFingerprint',
    'sourceFingerprint', 'sourceId', 'sourceHash', 'page',
  ]);
  ensure(context.companyId === company && context.actorId === actor, 'current workspace and account');
  const requested = choice(r.intent, 'question type', ['inspect', 'explain', 'correction', 'teaching', 'ask']);
  ensure((requested === 'ask') === (r.question !== undefined), 'question fields');
  const jobId = id(context.jobId, 'job identity');
  const taskId = r.taskId === null ? null : id(r.taskId, 'finding identity');
  const { packet, candidate } = await ports.read(jobId);
  const current = packet.assistant;
  ensure(current && packet.jobId === jobId && packet.actorId === actor &&
    packet.revision === context.revision && context.packetFingerprint === packet.fingerprint &&
    context.sourceFingerprint === packet.sourceFingerprint &&
    canonicalJson(current) === canonicalJson(context), 'review changed');
  const available = packet.tasks.filter(t =>
    onActiveSource(t, current) &&
    !isRoutineEstimateReview(t) && (permissions.settings ||
      (!['memory', 'business'].includes(t.kind) && !t.evidence.some(e => e.kind === 'business-rule'))));
  const tasks = available.filter(t => taskId ? t.id === taskId : t.status !== 'resolved');
  ensure(!taskId || tasks.length === 1, 'current finding');
  const result = requested === 'ask'
    ? matchQuestion(r.question, tasks, !!taskId)
    : { intent: requested, tasks };
  const teaching = result.intent === 'teaching';
  const roof = !taskId && result.intent === 'inspect' ? candidate?.() : null;
  const measurements = roof && roof.sourceHash === current.sourceHash
    ? roof.quantities.filter(q => q.unit === 'm2' &&
        ['projected-area', 'gross-surface', 'modelled-net-surface'].includes(q.basis))
      .slice(0, 3).map(q => ({
        basis: q.basis, unit: 'm2' as const,
        value: q.value !== null && Number.isFinite(q.value) && q.value > 0 ? q.value : null,
      })) : [];
  const matches = teaching ? [] : result.tasks;
  const held = matches.filter(t => t.status === 'held').length;
  const summary = teaching
    ? permissions.interview
      ? 'To set whether customers see quantities on new quotes, review your private answer and approve a personal preference separately. Existing quotes keep their settings.'
      : 'The private interview is unavailable with your current access.'
    : result.intent === 'unsupported'
      ? 'I can explain a finding or help you find an editor. Try “Why is the scale held?” or open a specific check.'
      : !matches.length && measurements.length ? 'These are candidate measurements from the active drawing. Review them before using them in a quote.'
      : !matches.length
        ? 'I found no matching review evidence on the active drawing. This does not establish a quantity or approve the estimate.'
        : taskId ? 'This finding comes from the current job review.'
        : `${matches.length} matching check${matches.length === 1 ? '' : 's'} on the active drawing. ${held} need information.${matches.length > 3 ? ' Showing the first three.' : ''}`;
  const references = matches.slice(0, 3).map(t => reference(t, result.intent === 'correction'));
  await ports.verify(jobId, packet.revision);
  return {
    context: current, taskId, summary, references, ...(measurements.length ? { measurements } : {}),
    interview: teaching && permissions.interview,
    origin: 'native-review' as const, commercialWriteAuthorized: false as const,
  };
}

export type JobAnswer = Awaited<ReturnType<typeof answerJobQuestion>>;
