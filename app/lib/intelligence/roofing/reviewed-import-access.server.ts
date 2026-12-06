import 'server-only';
import { requestAccess } from '../../smart-assistant/v2/runtime.server';

/** Native import is also available to ordinary users. Re-enter the original
 * isolated Intelligence authority before using its privileged selection RPC.
 * An owner can remove an uncommitted stale import even if its feature flag or
 * assistant permission is now disabled; this does not modify quote items. */
export async function authorizeReviewedImportMutation(
  host: string,
  company: string,
  user: string,
  operation: 'select' | 'delete',
) {
  const { authorize } = await import('../owner-pilot/server');
  const owner = await authorize(host);
  if (owner.company !== company || owner.user !== user)
    throw Error('Intelligence access changed. Reopen the workspace.');
  if (operation === 'delete') return;
  if (
    process.env.QC_INTELLIGENCE_ROOF_COST_REVIEW_QUALIFIED !== 'true' ||
    process.env.QC_INTELLIGENCE_ROOF_HANDOFF_TEST_ENABLED !== 'true'
  )
    throw Error('Native Intelligence review is not enabled.');
  const { access } = await requestAccess('p3');
  if (
    access.companyId !== company ||
    access.userId !== user ||
    !access.phases.p1 ||
    !access.phases.p2 ||
    access.permissions.components !== 'edit' ||
    access.permissions.draft_quotes !== 'edit'
  )
    throw Error('Native Intelligence review permission changed.');
}
