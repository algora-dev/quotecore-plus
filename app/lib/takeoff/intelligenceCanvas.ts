export const INTELLIGENCE_CANVAS = 'intelligence-canvas-v1';
export const REVIEW_EDGE_GROUP = '__review__uncertain';

export type IntelligenceMark = {
  origin: typeof INTELLIGENCE_CANVAS;
  source_geometry_id: string;
  intelligence_label: string;
  intelligence_pitch?: number;
  intelligence_pitch_pending?: boolean;
};

export function intelligenceMark(input: unknown): IntelligenceMark | undefined {
  if (!input || typeof input !== 'object') return;
  const mark = input as Partial<IntelligenceMark>;
  if (mark.origin !== INTELLIGENCE_CANVAS || typeof mark.source_geometry_id !== 'string' ||
      typeof mark.intelligence_label !== 'string') return;
  return mark as IntelligenceMark;
}

export function hydratedComponentId(row: {componentId:string|null;type:string;entryInputs?:unknown}) {
  return row.componentId ?? (['line','point'].includes(row.type) && intelligenceMark(row.entryInputs) ? REVIEW_EDGE_GROUP : null);
}
