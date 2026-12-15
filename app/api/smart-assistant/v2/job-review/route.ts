import type { NextRequest } from 'next/server';
import { body, failure, reply } from '@/app/lib/smart-assistant/v2/http.server';
import { AssistantV2Error, freshAccess, requestAccess } from '@/app/lib/smart-assistant/v2/runtime.server';
import { authorize, executeAssistantJobQuestion } from '@/app/lib/intelligence/owner-pilot/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const input = await body(req, 4096);
    const { client, access } = await requestAccess('p3');
    const host = req.headers.get('host') ?? '';
    const owner = await authorize(host);
    const check = (scope: typeof access) => {
      if (owner.company !== scope.companyId || owner.user !== scope.userId || !scope.phases.p1 ||
          scope.permissions.draft_quotes === 'hidden' || scope.permissions.components === 'hidden') {
        throw new AssistantV2Error('forbidden', 'Job review is unavailable with this access.', 403);
      }
    };
    check(access);
    const answer = await executeAssistantJobQuestion(owner, host, input, {
      settings: access.permissions.settings !== 'hidden',
      interview: access.permissions.settings === 'edit' &&
        process.env.QC_INTELLIGENCE_BIP_INTERVIEW_QUALIFIED === 'true',
    }, async () => check(await freshAccess(client, access, 'p3')));
    return reply({ answer });
  } catch (error) {
    return error instanceof AssistantV2Error ? failure(error) :
      reply({ error: 'This review changed or is unavailable. Refresh the job and select the finding again.' }, 409);
  }
}
