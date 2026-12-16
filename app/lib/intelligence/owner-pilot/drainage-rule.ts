export const drainageJurisdictions = {
  unknown: 'Unknown or custom',
  nz: 'New Zealand',
  au: 'Australia',
  england: 'England',
  us: 'United States',
} as const;

export type DrainageRule = {
  kind: 'drainage';
  enabled: boolean;
  jurisdiction: keyof typeof drainageJurisdictions;
  continuousAreaM2: number | null;
  storeyHeightM: number | null;
};

export type JobDrainageRule = {
  rule: DrainageRule;
  origin: { id: string; version: number; scope: 'company' | 'user' } | null;
};

export const defaultDrainageRule: DrainageRule = {
  kind: 'drainage', enabled: true, jurisdiction: 'unknown',
  continuousAreaM2: null, storeyHeightM: null,
};

export function parseDrainageRule(value: unknown): DrainageRule {
  if (!value || typeof value !== 'object') throw Error('Choose valid downpipe rule settings.');
  const rule = value as Record<string, unknown>;
  const within = (v: unknown, min: number, max: number) =>
    v === null || (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max);
  if (Object.keys(rule).some(key => !Object.hasOwn(defaultDrainageRule, key)) ||
      rule.kind !== 'drainage' || typeof rule.enabled !== 'boolean' ||
      typeof rule.jurisdiction !== 'string' || !Object.hasOwn(drainageJurisdictions, rule.jurisdiction) ||
      !within(rule.continuousAreaM2, 5, 1000) || !within(rule.storeyHeightM, 0.5, 20)) {
    throw Error('Use 5–1000 m² per outlet and a 0.5–20 m storey allowance, or leave either blank.');
  }
  return {
    kind: 'drainage', enabled: rule.enabled,
    jurisdiction: rule.jurisdiction as DrainageRule['jurisdiction'],
    continuousAreaM2: rule.continuousAreaM2 as number | null,
    storeyHeightM: rule.storeyHeightM as number | null,
  };
}
