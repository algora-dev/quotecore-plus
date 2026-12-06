/** B374: trusted, read-only settings hierarchy. No browser-supplied company/user/project layers. */
import { ensure, record, id, integer } from '../contracts/validation';
import { parseScope, sameScope, type JobScope } from '../contracts/evidence';
import { digest } from '../policy/approval';
import { parseRescanPolicy, type RescanPolicy } from './rescan-evidence';
export type SettingsLayer = { revision: number; rescanPolicy: RescanPolicy };
export type SettingsPacket = {
  version: 1;
  scope: JobScope;
  userId: string;
  company?: SettingsLayer;
  user?: SettingsLayer;
  project?: SettingsLayer;
};
export type ReviewSettings = ReturnType<typeof resolveReviewSettings>;
export function resolveReviewSettings(
  scope: JobScope,
  userId: string,
  raw: unknown,
  session: unknown = undefined,
) {
  const s = parseScope(scope);
  id(userId, 'settings actor');
  const layers: SettingsPacket = { version: 1, scope: s, userId };
  if (raw !== undefined) {
    const p = record(raw, 'settings packet', [
      'version',
      'scope',
      'userId',
      'company',
      'user',
      'project',
    ]);
    ensure(
      p.version === 1 && sameScope(s, parseScope(p.scope)) && p.userId === userId,
      'settings scope/actor',
    );
    for (const k of ['company', 'user', 'project'] as const) {
      if (p[k] !== undefined) {
        const l = record(p[k], k + ' settings', ['revision', 'rescanPolicy']);
        ensure(l.rescanPolicy !== undefined, 'missing layer policy');
        layers[k] = {
          revision: integer(l.revision, k + ' revision', 1),
          rescanPolicy: parseRescanPolicy(l.rescanPolicy),
        };
      }
    }
  }
  const inheritedFrom = layers.project
    ? 'project'
    : layers.user
      ? 'user'
      : layers.company
        ? 'company'
        : 'recommended';
  const inheritedPolicy =
    inheritedFrom === 'recommended' ? parseRescanPolicy() : layers[inheritedFrom]!.rescanPolicy;
  const policy = session === undefined ? inheritedPolicy : parseRescanPolicy(session);
  const source = session === undefined ? inheritedFrom : 'session';
  const result = {
    source,
    inheritedFrom,
    inheritedPolicy,
    policy,
    layerRevisions: {
      company: layers.company?.revision ?? null,
      user: layers.user?.revision ?? null,
      project: layers.project?.revision ?? null,
    },
    settingsFingerprint: digest(layers),
    persistentWriteAuthorized: false as const,
  };
  return { ...result, fingerprint: digest(result) };
}
