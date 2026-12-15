import type { JobAnswer, JobAssistantContext } from '../../intelligence/owner-pilot/job-assistant';
import type { ReviewTask, ReviewTaskPacket } from '../../intelligence/owner-pilot/review-tasks';

// Only editor navigation can be suggested. Excluding, restoring, repricing,
// changing sources and recording decisions stay in their existing controls.
const editors = [
  'calibrate', 'choose_page', 'choose_group', 'choose_layer', 'edit_geometry',
  'choose_component', 'edit_scope', 'choose_source', 'inspect_plan', 'inspect_3d',
];
export function reviewEditor(task: ReviewTask) {
  if (task.status === 'resolved') return;
  return editors.map(kind => task.actions.find(a => a.kind === kind && a.id === kind && !a.sourceId))
    .find(Boolean);
}

export function onActiveSource(task: ReviewTask, context: JobAssistantContext) {
  return task.sourceId === context.sourceId && task.sourceHash === context.sourceHash;
}

/** Do not keep an answer or offer a link from a different review or selection. */
export function checkedJobAnswer(packet: ReviewTaskPacket, taskId: string | null, raw: unknown): JobAnswer {
  const value = raw as JobAnswer;
  const current = packet.assistant;
  if (current && value?.origin === 'native-review' && value.commercialWriteAuthorized === false &&
      value.taskId === taskId && typeof value.summary === 'string' && typeof value.interview === 'boolean' &&
      (Object.keys(current) as (keyof JobAssistantContext)[]).every(key => value.context?.[key] === current[key]) &&
      (value.measurements === undefined || (!taskId && Array.isArray(value.measurements) &&
        value.measurements.length <= 3 && value.measurements.every(q =>
          q?.unit === 'm2' && ['projected-area', 'gross-surface', 'modelled-net-surface'].includes(q.basis) &&
          (q.value === null || (Number.isFinite(q.value) && q.value > 0))))) &&
      Array.isArray(value.references) && value.references.length <= 3 &&
      value.references.every(ref => {
        const task = packet.tasks.find(t => t.id === ref?.taskId);
        return task && (!taskId || taskId === task.id) && onActiveSource(task, current) &&
          ref.status === task.status && ref.fingerprint === task.fingerprint &&
          typeof ref.reason === 'string' && typeof ref.found === 'string' &&
          Array.isArray(ref.next) && ref.next.length <= 3 && ref.next.every(step => typeof step === 'string') &&
          (ref.editor === null || (typeof ref.editor === 'string' && ref.editor === reviewEditor(task)?.id));
      })) return value;
  throw Error('This answer does not match the current review. Refresh the job.');
}
