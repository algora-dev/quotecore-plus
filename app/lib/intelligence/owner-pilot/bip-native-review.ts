/** Private source-backed native configuration review. Never a component approval or write. */
import { canonicalJson, digest } from '../policy/approval';
import type { NativeStageRequest } from './bip-native-stage-contract';
export type NativeReviewOptions = {
  libraries: { id: string; name: string }[];
  capacity: { used: number; limit: number | null };
};
export type NativeReviewInput = {
  destinationId: string;
  labourRate: string;
  wasteKind: 'none' | 'percent';
  wastePercent: string;
  sampleQuantity: string;
  basis: 'surface' | 'plan';
  pitch: string;
  reason: string;
  basisConfirmed: true;
};
export type NativeReviewCalculation = {
  draft: Record<string, unknown>;
  test: {
    measured: number;
    afterPitch: number;
    required: number;
    wasteAdded: number;
    materialCost: number;
    labourCost: number;
    total: number;
    pitchApplied: boolean;
  };
};
export type NativeReviewResult = {
  sessionId: string;
  draftId: string;
  profileRevision: number;
  fingerprint: string;
  currency: string;
  sourceDraft: Record<string, unknown>;
  options: NativeReviewOptions;
  configuration?: NativeReviewCalculation & {
    input: NativeReviewInput;
    reviewDigest: string;
    destination: { id: string; name: string };
    holds: string[];
  };
  commercialAuthorized: false;
  nativeWriteAuthorized: false;
};
const uuid = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;
const decimal = (v: unknown, max: number, positive = false): v is string =>
  typeof v === 'string' &&
  /^\d{1,9}(?:\.\d{1,4})?$/.test(v) &&
  Number(v) <= max &&
  (!positive || Number(v) > 0);
export function validateNativeReviewOptions(raw: NativeReviewOptions): NativeReviewOptions {
  if (
    !raw ||
    !Array.isArray(raw.libraries) ||
    raw.libraries.length > 200 ||
    raw.libraries.some(
      (x) =>
        !x ||
        typeof x.id !== 'string' ||
        !uuid.test(x.id) ||
        typeof x.name !== 'string' ||
        !x.name.trim() ||
        x.name.length > 180,
    ) ||
    new Set(raw.libraries.map((x) => x.id)).size !== raw.libraries.length ||
    !raw.capacity ||
    !Number.isSafeInteger(raw.capacity.used) ||
    raw.capacity.used < 0 ||
    (raw.capacity.limit !== null &&
      (!Number.isSafeInteger(raw.capacity.limit) || raw.capacity.limit <= 0))
  )
    throw Error('Private destination or capacity snapshot unavailable');
  return {
    libraries: raw.libraries
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    capacity: { used: raw.capacity.used, limit: raw.capacity.limit },
  };
}
export function parseNativeReviewInput(
  raw: unknown,
  source: Record<string, unknown>,
  options: NativeReviewOptions,
): NativeReviewInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw Error('Explicit configuration review required');
  const x = raw as Record<string, unknown>;
  if (
    Object.keys(x).sort().join(',') !==
    'basis,basisConfirmed,destinationId,labourRate,pitch,reason,sampleQuantity,wasteKind,wastePercent'
  )
    throw Error('Unexpected native configuration fields');
  if (
    x.basisConfirmed !== true ||
    typeof x.destinationId !== 'string' ||
    !options.libraries.some((l) => l.id === x.destinationId) ||
    !decimal(x.labourRate, 999999999) ||
    !decimal(x.sampleQuantity, 1000000, true) ||
    (x.wasteKind !== 'none' && x.wasteKind !== 'percent') ||
    !decimal(x.wastePercent, 100) ||
    (x.basis !== 'surface' && x.basis !== 'plan') ||
    typeof x.reason !== 'string' ||
    x.reason.trim().length < 10 ||
    x.reason.length > 500
  )
    throw Error(
      'Confirm the cost basis, choose a private library and enter explicit labour, waste, and test measurement',
    );
  if (x.wasteKind === 'none' && Number(x.wastePercent) !== 0)
    throw Error('No waste requires zero allowance');
  if (
    !['area', 'lineal', 'quantity'].includes(String(source.measurementType)) ||
    !['none', 'rafter', 'valley_hip'].includes(String(source.pitchType))
  )
    throw Error('Native measurement basis requires separate reconciliation');
  if (
    source.measurementType === 'quantity' &&
    (!Number.isInteger(Number(x.sampleQuantity)) ||
      x.wasteKind !== 'none' ||
      x.basis !== 'surface' ||
      source.pitchType !== 'none')
  )
    throw Error(
      'Counted products require whole units and no additional waste or pitch in this review',
    );
  if (
    !decimal(x.pitch, 89.9999) ||
    ((x.basis === 'surface' || source.pitchType === 'none') && Number(x.pitch) !== 0)
  )
    throw Error(
      'Enter explicit pitch for a projected test only; use zero for measured surface or horizontal basis',
    );
  // A flat projected test is legitimate only when entered explicitly as zero; no inferred pitch.
  return {
    destinationId: x.destinationId,
    labourRate: x.labourRate,
    wasteKind: x.wasteKind as NativeReviewInput['wasteKind'],
    wastePercent: x.wastePercent,
    sampleQuantity: x.sampleQuantity,
    basis: x.basis as NativeReviewInput['basis'],
    pitch: x.pitch,
    reason: x.reason.trim(),
    basisConfirmed: true,
  };
}
/** Preserve all source and rulebook fields, allow only explicit user labour and waste. */
export function configuredNativeDraft(
  source: Record<string, unknown>,
  input: NativeReviewInput,
): Record<string, unknown> {
  if (
    source.labourRate !== null ||
    source.wasteKind !== 'unknown' ||
    source.wasteValue !== null ||
    source.pricingStrategy !== 'per_unit' ||
    source.practicePricing !== false ||
    source.priceBasis !== 'purchase' ||
    typeof source.materialRate !== 'number' ||
    !Number.isFinite(source.materialRate) ||
    source.materialRate <= 0 ||
    !source.origins ||
    typeof source.origins !== 'object' ||
    Array.isArray(source.origins)
  )
    throw Error('Native source draft is not an incomplete material-only candidate');
  return {
    ...structuredClone(source),
    labourRate: Number(input.labourRate),
    wasteKind: input.wasteKind,
    wasteValue: input.wasteKind === 'none' ? null : Number(input.wastePercent),
    origins: { ...source.origins, labourRate: 'user', wasteKind: 'user', wasteValue: 'user' },
  };
}
export function nativeReviewResult(
  request: NativeStageRequest,
  options: NativeReviewOptions,
  input?: NativeReviewInput,
  calculation?: NativeReviewCalculation,
): NativeReviewResult {
  const base: NativeReviewResult = {
    sessionId: request.session.id,
    draftId: request.draft.id,
    profileRevision: request.profileRevision,
    fingerprint: request.intent.fingerprint,
    currency: request.currency,
    sourceDraft: request.draft.draft_data,
    options,
    commercialAuthorized: false,
    nativeWriteAuthorized: false,
  };
  if (!input && !calculation) return base;
  if (
    !input ||
    !calculation ||
    canonicalJson(calculation.draft) !==
      canonicalJson(configuredNativeDraft(request.draft.draft_data, input))
  )
    throw Error('Native configuration changed or source fields were altered');
  const t = calculation.test;
  if (
    !t ||
    ![
      t.measured,
      t.afterPitch,
      t.required,
      t.wasteAdded,
      t.materialCost,
      t.labourCost,
      t.total,
    ].every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0) ||
    typeof t.pitchApplied !== 'boolean' ||
    t.measured !== Number(input.sampleQuantity) ||
    t.total !== t.materialCost + t.labourCost
  )
    throw Error('Native test result unavailable');
  const destination = options.libraries.find((l) => l.id === input.destinationId);
  if (!destination) throw Error('Private destination unavailable');
  const holds =
    options.capacity.limit !== null && options.capacity.used >= options.capacity.limit
      ? ['Current component capacity is exhausted. No component can be activated.']
      : [];
  const reviewDigest = digest({
    namespace: 'qc.bip.native-config-review.v1',
    profileId: request.profileId,
    profileRevision: request.profileRevision,
    stageFingerprint: request.intent.fingerprint,
    draftId: request.draft.id,
    currency: request.currency,
    destination,
    input,
    draft: calculation.draft,
    test: t,
  });
  return { ...base, configuration: { ...calculation, input, destination, holds, reviewDigest } };
}
