/** JSON-only review receipt contract. No runtime pricing dependency in the
 * shared owner job State or browser. Receipts deliberately omit rates/costs. */
import type { RoofSource } from './canonical-review';
import type { RequirementId } from './requirements';
import type { MethodRef } from './company-methods';
export type CostSelection = {
  requirement: RequirementId;
  libraryId: string;
  libraryRevision: string;
  reason: string;
  zeroMaterialApproved: boolean;
  zeroLabourApproved: boolean;
  method?: MethodRef;
};
export type CostReview = {
  fingerprint: string;
  source: RoofSource;
  sourceFingerprint: string;
  sourceHash: string;
  jobRevision: number;
  collectionRevision: string;
  selections: CostSelection[];
  actor: string;
  at: string;
  revokedAt?: string;
};
