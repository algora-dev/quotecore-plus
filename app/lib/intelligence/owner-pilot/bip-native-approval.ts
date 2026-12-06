/** Durable private configuration approval. Not a component creation authorization. */
import { canonicalJson, digest } from '../policy/approval';
import type { NativeStageRequest } from './bip-native-stage-contract';
import type { NativeReviewResult } from './bip-native-review';
export type NativeConfigurationApproval = {
  profile_id: string;
  profile_revision: number;
  company_id: string;
  user_id: string;
  session_id: string;
  draft_id: string;
  review_digest: string;
  payload: NonNullable<NativeReviewResult['configuration']>;
};
export function configurationApproval(
  stage: NativeStageRequest,
  review: NativeReviewResult,
): NativeConfigurationApproval {
  const c = review.configuration;
  if (
    !c ||
    c.holds.length ||
    review.commercialAuthorized !== false ||
    review.nativeWriteAuthorized !== false ||
    review.fingerprint !== stage.intent.fingerprint ||
    review.profileRevision !== stage.profileRevision ||
    review.sessionId !== stage.session.id ||
    review.draftId !== stage.draft.id ||
    review.currency !== stage.currency
  )
    throw Error('Current unheld native configuration required');
  const { destination, input, draft, test } = c;
  const binding = {
    namespace: 'qc.bip.native-config-review.v1',
    profileId: stage.profileId,
    profileRevision: stage.profileRevision,
    stageFingerprint: stage.intent.fingerprint,
    draftId: stage.draft.id,
    currency: stage.currency,
    destination,
    input,
    draft,
    test,
  };
  if (digest(binding) !== c.reviewDigest) throw Error('Native configuration digest changed');
  return {
    profile_id: stage.profileId,
    profile_revision: stage.profileRevision,
    company_id: stage.session.company_id,
    user_id: stage.session.user_id,
    session_id: stage.session.id,
    draft_id: stage.draft.id,
    review_digest: c.reviewDigest,
    payload: c,
  };
}
export function approvalCanonical(stage: NativeStageRequest, a: NativeConfigurationApproval) {
  const { destination, input, draft, test } = a.payload;
  return canonicalJson({
    namespace: 'qc.bip.native-config-review.v1',
    profileId: stage.profileId,
    profileRevision: stage.profileRevision,
    stageFingerprint: stage.intent.fingerprint,
    draftId: stage.draft.id,
    currency: stage.currency,
    destination,
    input,
    draft,
    test,
  });
}
export function verifyConfigurationApproval(
  expected: NativeConfigurationApproval,
  stored: unknown,
) {
  if (canonicalJson(stored) !== canonicalJson(expected))
    throw Error('Native configuration approval readback not verified');
  return expected;
}
