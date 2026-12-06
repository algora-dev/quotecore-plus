import { canonicalJson } from '../policy/approval';
import { ensure, record } from '../contracts/validation';
import { bipId, type BipRow, type BipState } from './bip';
import {
  changeInterview,
  interviewView,
  interviewDefaultFingerprint,
  captureInterviewDefaults,
} from './bip-interview';
import type { defaultsStatus, previewDefaults } from './company-defaults';
type Defaults = ReturnType<typeof defaultsStatus>;
type Proposal = ReturnType<typeof previewDefaults>;
export type InterviewPorts = {
  read: (id: string) => Promise<BipRow | null>;
  cas: (row: BipRow, state: BipState) => Promise<BipRow | null>;
  defaults: () => Promise<Defaults>;
  previewDefaults: (settings: unknown) => Promise<Proposal>;
  approveDefaults: (proposal: Proposal) => Promise<Defaults>;
  authorize: () => Promise<void>;
};
export async function executeInterview(
  company: string,
  user: string,
  raw: unknown,
  ports: InterviewPorts,
) {
  const body = record(raw, 'interview command', [
    'action',
    'revision',
    'change',
    'settings',
    'fingerprint',
    'approved',
  ]);
  await ports.authorize();
  const id = bipId(company, user),
    row = await ports.read(id);
  ensure(
    row && row.id === id && row.state.kind === 'bip-v1' && row.state.stage === 'interview',
    'open BIP interview stage first',
  );
  let defaultsSnapshot = await ports.defaults();
  const view = () => interviewView(row, company, user, defaultsSnapshot);
  if (body.action === 'read') {
    ensure(Object.keys(body).length === 1, 'interview read');
    await ports.authorize();
    return { interview: view() };
  }
  ensure(row.revision === body.revision, 'BIP changed; refresh interview');
  ensure(
    !row.state.jobs.some((j) =>
      j.documents.some(
        (d) => d.processing?.status === 'running' || d.deletion?.status === 'deleting',
      ),
    ),
    'BIP processing in progress',
  );
  if (body.action === 'change') {
    ensure(Object.keys(body).length === 3, 'interview change fields');
    const next = changeInterview(row, company, user, body.change, new Date().toISOString());
    await ports.authorize();
    const saved = await ports.cas(row, next);
    ensure(
      saved &&
        saved.id === id &&
        saved.revision === row.revision + 1 &&
        canonicalJson(saved.state) === canonicalJson(next),
      'interview write not verified',
    );
    await ports.authorize();
    const reread = await ports.read(id);
    ensure(
      reread &&
        reread.id === id &&
        reread.revision === saved.revision &&
        canonicalJson(reread.state) === canonicalJson(next),
      'interview readback not verified',
    );
    const defaults = await ports.defaults();
    await ports.authorize();
    return { interview: interviewView(reread, company, user, defaults) };
  }
  ensure(
    body.action === 'preview-defaults' || body.action === 'approve-defaults',
    'interview action',
  );
  // Directly entered current practice only: never convert the historical candidate into a rule.
  const settings = record(body.settings, 'interview defaults', [
    'schemaVersion',
    'policy',
    'illustrativeWastePercent',
    'reason',
  ]);
  const proposal = await ports.previewDefaults(settings);
  const fingerprint = interviewDefaultFingerprint(row, company, user, proposal.fingerprint);
  if (body.action === 'preview-defaults') {
    ensure(Object.keys(body).length === 3, 'defaults preview fields');
    await ports.authorize();
    return { interview: view(), proposal: { settings: proposal.settings, fingerprint } };
  }
  ensure(
    Object.keys(body).length === 5 && body.approved === true && body.fingerprint === fingerprint,
    'exact company defaults approval',
  );
  await ports.authorize();
  const current = await ports.read(id);
  ensure(
    current &&
      current.id === id &&
      current.revision === row.revision &&
      canonicalJson(current.state) === canonicalJson(row.state),
    'BIP changed; review defaults again',
  );
  const capturedState = captureInterviewDefaults(
    row,
    company,
    user,
    proposal.id,
    fingerprint,
    new Date().toISOString(),
  );
  const captured = await ports.cas(row, capturedState);
  ensure(
    captured &&
      captured.id === id &&
      captured.revision === row.revision + 1 &&
      canonicalJson(captured.state) === canonicalJson(capturedState),
    'interview approval snapshot not verified',
  );
  // Existing native rule service is canonical. Its deterministic slot prevents competing approvals.
  // This is an independently entered company setting, not a promotion of private BIP evidence.
  await ports.authorize();
  defaultsSnapshot = await ports.approveDefaults(proposal);
  ensure(
    !defaultsSnapshot.conflict &&
      defaultsSnapshot.active[0]?.ruleId === proposal.id &&
      canonicalJson(defaultsSnapshot.active[0].settings) === canonicalJson(proposal.settings),
    'native defaults readback not verified',
  );
  await ports.authorize();
  const saved = await ports.read(id);
  ensure(
    saved && saved.id === id && saved.revision >= captured.revision,
    'interview approval readback not verified',
  );
  await ports.authorize();
  return { interview: interviewView(saved, company, user, defaultsSnapshot) };
}
