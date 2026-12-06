/** Read-only native component projection. No approval to create, no component identity. */
import { digest } from '../policy/approval';
import type { NativeConfigurationApproval } from './bip-native-approval';
import type { NativeStageRequest } from './bip-native-stage-contract';
export type NativeComponentPreview = {
  projectionDigest: string;
  reviewDigest: string;
  profileRevision: number;
  destinationId: string;
  currency: string;
  fields: Record<string, unknown>;
  commercialAuthorized: false;
  nativeWriteAuthorized: false;
};
/** Only the native server adapter derives fields from the exact verified saved draft.
 * Binding is distinct from configuration approval; no caller-supplied rows accepted. */
export function nativeComponentPreview(
  stage: NativeStageRequest,
  approval: NativeConfigurationApproval,
  fields: Record<string, unknown>,
): NativeComponentPreview {
  const d = approval.payload.draft,
    destinationId = approval.payload.destination.id;
  const expectedKeys = [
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
  ];
  if (
    approval.company_id !== stage.session.company_id ||
    approval.user_id !== stage.session.user_id ||
    approval.profile_id !== stage.profileId ||
    approval.profile_revision !== stage.profileRevision ||
    approval.session_id !== stage.session.id ||
    approval.draft_id !== stage.draft.id ||
    approval.review_digest !== approval.payload.reviewDigest ||
    approval.payload.holds.length ||
    d.practicePricing !== false ||
    d.priceBasis !== 'purchase' ||
    d.pricingStrategy !== 'per_unit' ||
    !fields ||
    Object.keys(fields).sort().join(',') !== expectedKeys.sort().join(',') ||
    fields.name !== d.name ||
    fields.sku !== d.sku ||
    fields.notes !== (d.notes || null) ||
    fields.collection_id !== destinationId ||
    fields.default_material_rate !== d.materialRate ||
    fields.default_labour_rate !== d.labourRate ||
    fields.default_waste_type !== d.wasteKind ||
    fields.default_waste_percent !== (d.wasteKind === 'percent' ? d.wasteValue : 0) ||
    fields.default_waste_fixed !== 0 ||
    fields.default_pitch_type !== d.pitchType ||
    fields.measurement_type !== d.measurementType ||
    fields.component_type !== d.componentType ||
    fields.pricing_strategy !== 'per_unit' ||
    fields.pack_price !== null ||
    fields.pack_size !== null ||
    fields.eligible_for_orders !== false ||
    fields.takeoff_slot !== d.takeoffSlot ||
    fields.sold_by !== (d.measurementType === 'area' ? d.soldBy : null) ||
    fields.cover_width_mm !==
      (d.measurementType === 'area' && d.soldBy === 'lineal' ? d.coverWidthMm : null) ||
    fields.quantity_spacing_m !== null ||
    fields.quantity_spacing_allowance_percent !== 0 ||
    fields.quantity_spacing_round_up !== 1 ||
    fields.units_per_area_enabled !==
      (d.measurementType === 'area' ? d.unitsPerAreaEnabled : false) ||
    fields.units_per_area !==
      (d.measurementType === 'area' && d.unitsPerAreaEnabled ? d.unitsPerArea : null) ||
    fields.waste_unit !== 'percent'
  )
    throw Error('Native component projection changed or is outside the approved basis');
  const bound = {
    namespace: 'qc.bip.native-component-projection.v1',
    companyId: approval.company_id,
    userId: approval.user_id,
    profileId: approval.profile_id,
    profileRevision: approval.profile_revision,
    stageFingerprint: stage.intent.fingerprint,
    stageDraftId: stage.draft.id,
    reviewDigest: approval.review_digest,
    currency: stage.currency,
    destinationId,
    fields,
  };
  return {
    projectionDigest: digest(bound),
    reviewDigest: approval.review_digest,
    profileRevision: approval.profile_revision,
    destinationId,
    currency: stage.currency,
    fields: structuredClone(fields),
    commercialAuthorized: false,
    nativeWriteAuthorized: false,
  };
}
