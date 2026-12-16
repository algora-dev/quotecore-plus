/** Presentation only. Review layout must never enter the job, cost fingerprint,
 * component memory, or a customer document. */
export const REVIEW_DEPTHS = ['Standard', 'Detailed'] as const;
export type ReviewDepth = typeof REVIEW_DEPTHS[number];

export const REVIEW_MODULES = [
  { id: 'measurements', title: 'Measurements', target: 'plan', load: 'on-open', tasks: ['geometry'] },
  { id: 'materials', title: 'Materials & pricing', target: 'materials', load: 'on-open', tasks: ['scope', 'component', 'memory', 'business'] },
  { id: 'drawings', title: 'Drawings & scale', target: 'calibration', load: 'on-open', tasks: ['source', 'calibration'] },
  { id: 'quote', title: 'Customer quote', target: 'quote', load: 'inline', tasks: ['estimate'] },
] as const;
export type ReviewModule = typeof REVIEW_MODULES[number]['id'];
export type ReviewLayout = { version: 1; depth: ReviewDepth; pinned: ReviewModule[]; collapsed: ReviewModule[] };

export function defaultReviewLayout(): ReviewLayout {
  return { version: 1, depth: 'Standard', pinned: [], collapsed: [] };
}

export function readReviewLayout(value: string | null): ReviewLayout | null {
  try {
    if (!value) return null;
    const parsed = JSON.parse(value);
    const depth = parsed?.depth === 'Minimal' ? 'Standard' : parsed?.depth;
    if (parsed?.version !== 1 || !REVIEW_DEPTHS.includes(depth)) return null;
    const ids = (list: unknown): ReviewModule[] => Array.isArray(list)
      ? Array.from(new Set<ReviewModule>(list.filter(id => REVIEW_MODULES.some(m => m.id === id)))) : [];
    return { version: 1, depth, pinned: ids(parsed.pinned), collapsed: ids(parsed.collapsed) };
  } catch { return null; }
}

export function reviewLayoutKeys(workspace?: string, actor?: string, job?: string) {
  if (!workspace || !actor || !job) return null;
  const personal = 'qc:intelligence:review:v1:' + encodeURIComponent(workspace) + ':' + encodeURIComponent(actor);
  return { personal, job: personal + ':' + encodeURIComponent(job) };
}

export function reviewModules(layout: ReviewLayout, candidate: boolean) {
  return REVIEW_MODULES
    .filter(module => module.id !== 'measurements' || candidate)
    .map(module => ({
      ...module,
      pinned: layout.pinned.includes(module.id),
      collapsed: layout.collapsed.includes(module.id),
    }))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) ||
      layout.pinned.indexOf(a.id) - layout.pinned.indexOf(b.id));
}
