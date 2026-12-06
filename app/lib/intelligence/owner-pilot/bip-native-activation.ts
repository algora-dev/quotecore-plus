/** Isolated create-only native component commit contract; never a rate override or order. */
import { bipId } from './bip';
import { canonicalJson, digest } from '../policy/approval';
import {
  nativeComponentPreview,
  type NativeComponentPreview,
} from './bip-native-activation-preview';
import type { NativeConfigurationApproval } from './bip-native-approval';
import type { NativeStageRequest } from './bip-native-stage-contract';
import type { NativePriceIdentity } from './bip-pricing';
export const componentFieldKeys = [
  'name',
  'sku',
  'notes',
  'component_type',
  'measurement_type',
  'sold_by',
  'cover_width_mm',
  'quantity_spacing_m',
  'quantity_spacing_allowance_percent',
  'quantity_spacing_round_up',
  'units_per_area_enabled',
  'units_per_area',
  'default_material_rate',
  'default_labour_rate',
  'default_waste_type',
  'default_waste_percent',
  'default_waste_fixed',
  'default_pitch_type',
  'pricing_strategy',
  'pack_price',
  'pack_size',
  'waste_unit',
  'collection_id',
  'takeoff_slot',
  'eligible_for_orders',
] as const;
const fixedFields = {
  is_active: true,
  is_system: false,
  is_takeoff_default: false,
  pricing_setup_practice: false,
  pricing_setup_draft_id: null,
};
export const nativeActivationReadColumns = [
  'id',
  'company_id',
  ...componentFieldKeys,
  ...Object.keys(fixedFields),
].join(',');
const hash = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export type NativeActivationReceipt = {
  company_id: string;
  user_id: string;
  profile_id: string;
  profile_revision: number;
  stage_fingerprint: string;
  source_hash: string;
  source_job_id: string;
  source_document_id: string;
  candidate_index: number;
  draft_id: string;
  review_digest: string;
  projection_digest: string;
  fields_digest: string;
  component_id: string;
  destination_id: string;
  currency: string;
};
export type NativeActivationHistory = {
  entries: {
    fingerprint: string;
    componentId: string;
    destinationId: string;
    projectionDigest: string;
  }[];
  more: boolean;
};
export type NativeActivationRead = { receipt: unknown; component: unknown };
export type NativeActivationResult =
  | { status: 'not-found' }
  | {
      status: 'verified' | 'changed-or-unavailable';
      componentId: string;
      destinationId: string;
      projectionDigest: string;
    };
export type NativeActivationRequest = {
  stage: NativeStageRequest;
  approval: NativeConfigurationApproval;
  approvalCanonical: string;
  projectionCanonical: string;
  fieldsCanonical: string;
  receipt: NativeActivationReceipt;
  identities: NativePriceIdentity[];
  commercialApproved: true;
};
function componentId(company: string, sourceHash: string, candidateIndex: number) {
  const h = digest({
    namespace: 'qc.bip.native-component-create.v1',
    company,
    sourceHash,
    candidateIndex,
  });
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-b${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export const nativeActivationReceiptColumns =
  'company_id,user_id,profile_id,profile_revision,stage_fingerprint,source_hash,source_job_id,source_document_id,candidate_index,draft_id,review_digest,projection_digest,fields_digest,component_id,destination_id,currency';
export function buildNativeActivation(
  stage: NativeStageRequest,
  approval: NativeConfigurationApproval,
  approvalCanonical: string,
  projection: NativeComponentPreview,
  identities: NativePriceIdentity[],
): NativeActivationRequest {
  const exact = nativeComponentPreview(stage, approval, projection.fields);
  if (
    canonicalJson(exact) !== canonicalJson(projection) ||
    identities.length > 1000 ||
    new Set(identities.map((x) => x.id)).size !== identities.length
  )
    throw Error('Native activation projection or identity snapshot changed');
  const { company_id, user_id, profile_id, profile_revision, draft_id, review_digest } = approval,
    { sourceHash, candidateIndex, fingerprint, jobId, documentId } = stage.intent;
  const receipt: NativeActivationReceipt = {
    company_id,
    user_id,
    profile_id,
    profile_revision,
    stage_fingerprint: fingerprint,
    source_hash: sourceHash,
    source_job_id: jobId,
    source_document_id: documentId,
    candidate_index: candidateIndex,
    draft_id,
    review_digest,
    projection_digest: projection.projectionDigest,
    fields_digest: digest(projection.fields),
    component_id: componentId(company_id, sourceHash, candidateIndex),
    destination_id: projection.destinationId,
    currency: stage.currency,
  };
  const projectionCanonical = canonicalJson({
    namespace: 'qc.bip.native-component-projection.v1',
    companyId: company_id,
    userId: user_id,
    profileId: profile_id,
    profileRevision: profile_revision,
    stageFingerprint: fingerprint,
    stageDraftId: draft_id,
    reviewDigest: review_digest,
    currency: stage.currency,
    destinationId: projection.destinationId,
    fields: projection.fields,
  });
  return {
    stage,
    approval,
    approvalCanonical,
    projectionCanonical,
    fieldsCanonical: canonicalJson(projection.fields),
    receipt,
    identities: structuredClone(identities),
    commercialApproved: true,
  };
}
/** Recovery is read-only and survives withdrawal/revision changes. Never recreate a deleted or modified component. */
export function verifyActivationRead(
  company: string,
  user: string,
  fingerprint: string,
  raw: NativeActivationRead,
  expected?: NativeActivationReceipt,
): NativeActivationResult {
  if (!raw || raw.receipt === undefined) throw Error('Native activation readback unavailable');
  if (raw.receipt === null) {
    if (raw.component !== null) throw Error('Native activation readback inconsistent');
    if (expected)
      throw Error(
        'Native activation receipt not verified; check activation status before retrying',
      );
    return { status: 'not-found' };
  }
  const r = raw.receipt as NativeActivationReceipt;
  if (
    !r ||
    Object.keys(r).sort().join(',') !==
      nativeActivationReceiptColumns.split(',').sort().join(',') ||
    r.company_id !== company ||
    r.user_id !== user ||
    r.profile_id !== bipId(company, user) ||
    r.stage_fingerprint !== fingerprint ||
    ![
      r.stage_fingerprint,
      r.source_hash,
      r.review_digest,
      r.projection_digest,
      r.fields_digest,
    ].every((x) => typeof x === 'string' && hash.test(x)) ||
    ![
      r.profile_id,
      r.draft_id,
      r.component_id,
      r.destination_id,
      r.source_job_id,
      r.source_document_id,
    ].every((x) => typeof x === 'string' && uuid.test(x)) ||
    !Number.isSafeInteger(r.profile_revision) ||
    r.profile_revision < 2 ||
    !Number.isSafeInteger(r.candidate_index) ||
    r.candidate_index < 0 ||
    !/^[A-Z]{3}$/.test(r.currency) ||
    r.component_id !== componentId(company, r.source_hash, r.candidate_index) ||
    (expected && canonicalJson(r) !== canonicalJson(expected))
  )
    throw Error('Native activation receipt scope or integrity not verified');
  const row = raw.component as Record<string, unknown> | null;
  let verified = false;
  if (
    row &&
    row.id === r.component_id &&
    row.company_id === company &&
    row.collection_id === r.destination_id &&
    Object.entries(fixedFields).every(([k, v]) => row[k] === v) &&
    componentFieldKeys.every((k) => Object.hasOwn(row, k))
  ) {
    verified =
      digest(Object.fromEntries(componentFieldKeys.map((k) => [k, row[k]]))) === r.fields_digest;
  }
  return {
    status: verified ? 'verified' : 'changed-or-unavailable',
    componentId: r.component_id,
    destinationId: r.destination_id,
    projectionDigest: r.projection_digest,
  };
}

/** Return only audit pointers; do not claim the current component still matches until independently read. */
export function nativeActivationHistory(
  company: string,
  user: string,
  raw: unknown,
): NativeActivationHistory {
  if (!Array.isArray(raw) || raw.length > 101) throw Error('Native creation history unavailable');
  const entries = raw.slice(0, 100).map((r) => {
    const verified = verifyActivationRead(company, user, r?.stage_fingerprint, {
      receipt: r,
      component: null,
    });
    if (verified.status === 'not-found') throw Error('Native creation history scope not verified');
    return {
      fingerprint: r.stage_fingerprint,
      componentId: verified.componentId,
      destinationId: verified.destinationId,
      projectionDigest: verified.projectionDigest,
    };
  });
  if (new Set(entries.map((e) => e.fingerprint)).size !== entries.length)
    throw Error('Duplicate native creation history');
  return { entries, more: raw.length > 100 };
}
