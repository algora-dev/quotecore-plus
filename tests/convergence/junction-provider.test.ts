import test, {before} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as modules from 'node:module';
import {AGENT_MODEL, AgentDecisionError} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import type {Scan} from '../../app/lib/intelligence/owner-pilot/core';
import type {JunctionTarget} from '../../app/lib/intelligence/owner-pilot/junction-evidence';
import type {ScanAssistContext} from '../../app/lib/intelligence/owner-pilot/scanassist-provider-core';

let server: typeof import('../../app/lib/intelligence/owner-pilot/junction-provider.server');
before(async () => {
  const registerHooks = (modules as unknown as {registerHooks: (hooks: Record<string, unknown>) => {deregister: () => void}}).registerHooks;
  const hooks = registerHooks({
    resolve(name: string, context: unknown, next: (name: string, context: unknown) => unknown) {
      return name === 'server-only' ? {url: 'data:text/javascript,export%20%7B%7D', shortCircuit: true} : next(name, context);
    },
    load(url: string, context: unknown, next: (url: string, context: unknown) => unknown) {
      return url.startsWith('data:text/javascript,') ?
        {format: 'module', source: decodeURIComponent(url.slice('data:text/javascript,'.length)), shortCircuit: true} : next(url, context);
    },
  });
  try { server = await import('../../app/lib/intelligence/owner-pilot/junction-provider.server'); }
  finally { hooks.deregister(); }
});

function png(width: number, height: number) {
  const data = Buffer.alloc(24);
  data.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]);
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
}
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const point = (x: number, y: number) => ({x, y});
function face(name: string, x: number, y: number, w: number, h: number) {
  return {name, pitch: null, points: [point(x,y), point(x+w,y), point(x+w,y+h), point(x,y+h)]};
}
const original = Buffer.from('%PDF-retained');
const image = png(1000, 800), support = png(1200, 800);
const source = {hash: hash(original), bytes: original.length, name: 'private.pdf'};
const plan = {page: 3, hash: hash(image), bytes: image.length, width: 1000, height: 800};
const side = {
  page: 2, hash: hash(support), bytes: support.length, width: 1200, height: 800,
  renderFrame: {sourceHash: source.hash, page: 2, width: 600, height: 400, rotation: 270},
};
const ctx: ScanAssistContext = {source, plan, scope: 'Private job scope', rules: [], pitchPlans: [side]};
const scan = {
  at: '2026-12-22T00:00:00Z', sourceHash: source.hash, imageHash: plan.hash, sourcePage: plan.page,
  requestId: 'scan', model: AGENT_MODEL, ruleVersions: [], usage: null, pitchReview: {requestId: 'old', pages: [2]},
  geometry: {
    // A narrow wing spans parts of two adjoining faces.
    faces: [face('Private wing', 100,100,100,300), face('Near',200,100,300,160), face('Far',200,260,300,200)],
    edges: [{kind: 'uncertain', points: [point(200,100), point(200,400)]}], notes: [], dimension: null,
  },
} satisfies Scan & {sourcePage: number};
const target: JunctionTarget = {
  faceId: 'scan-face-1', edgeId: 'scan-edge-1', adjacentFaceIds: ['scan-face-2', 'scan-face-3'],
  toleranceMm: 25, fits: [{faceIds: ['scan-face-1','scan-face-2'], residualMm: 230, maxGapMm: 600}],
};
const seam = {kind: 'junction', view: 'Plan', page: 3, a: point(200,110), b: point(200,390)};
const profile = {kind: 'profile', view: 'Side elevation', page: 2, a: point(1100,110), b: point(1000,140)};
const fall = {kind: 'fall-line', view: 'Plan', page: 3, a: point(200,300), b: point(100,300)};
const result = {kind: 'wall-abutment', reason: 'The lower profile meets the wall below the main eave.', marks: [seam, profile, fall]};
function response(answer: unknown = result, overrides: Record<string, unknown> = {}) {
  return {
    id: 'receipt', status: 'completed', model: server.junctionModel(), reasoning: {effort: 'high'},
    usage: {input_tokens: 600, output_tokens: 300},
    output: [{type: 'message', role: 'assistant', status: 'completed', content: [{type: 'output_text', text: JSON.stringify(answer)}]}],
    ...overrides,
  };
}
const prepare = () => server.prepareJunctionEvidenceRequest(ctx, scan, target, image, original, [support]);

test('high-detail inspection uses the bound edge, both adjacent faces and an already checked elevation without changing the scan', async () => {
  const before = structuredClone(scan);
  let calls = 0;
  const dispatch = prepare();
  const answer = await dispatch([], {create: async request => {
    calls++;
    assert.equal(request.store, false);
    assert.equal(request.reasoning.effort, 'high');
    assert.equal('tools' in request, false);
    assert.equal(request.text.format.strict, true);
    assert.deepEqual(request.text.format.schema.required, ['kind', 'reason', 'marks']);
    const content = request.input[0].content;
    assert.deepEqual(content.filter(i => i.type === 'input_image').map(i => i.detail), ['high','high']);
    const [task, other] = content.filter(i => i.type === 'input_text').map(i => JSON.parse(i.text));
    assert.deepEqual([task.page, other.page, other.role], [3,2,'junction-evidence-only']);
    assert.deepEqual(task.faces.map((f: {id: string}) => f.id), [target.faceId,...target.adjacentFaceIds]);
    assert.deepEqual(task.boundary, {a: point(200,100), b: point(200,400), kind: 'uncertain'});
    assert.deepEqual(task.fits, target.fits);
    assert.doesNotMatch(JSON.stringify(request), /private\.pdf|Private job scope|Private wing/);
    return response();
  }});
  assert.equal(calls, 1);
  assert.deepEqual(scan, before);
  assert.equal(answer.evidence.kind, 'wall-abutment');
  assert.deepEqual(answer.evidence.fall, {x: -1, y: 0});
  assert.deepEqual(answer.evidence.marks.map(m => m.imageHash), [plan.hash, side.hash, plan.hash]);
  assert.equal(answer.evidence.scanId, scan.requestId);
  assert.equal(answer.evidence.sourceHash, source.hash);
  assert.equal('geometry' in answer.evidence, false);
  assert.equal('effectiveFaces' in answer.evidence, false);
  assert.deepEqual(answer.usage, {input: 600, output: 300});
  assert.equal(answer.model, server.junctionModel());
  assert.equal(answer.effort, 'high');
});

test('same-sheet elevation, face-local arrow, supported alternatives and explicit uncertainty stay review-only', async () => {
  const dispatch = server.prepareJunctionEvidenceRequest({...ctx, pitchPlans: []}, scan, target, image, original);
  const local = {...profile, page: 3, a: point(630,210), b: point(730,250)};
  const arrow = {...fall, kind: 'fall-arrow', a: point(130,200), b: point(130,300)};
  for (const kind of ['continuous','step','separate']) {
    const {evidence} = await dispatch([], {create: async () => response({...result, kind, marks: [seam, local, arrow]})});
    assert.equal(evidence.kind, kind);
    assert.deepEqual(evidence.fall, {x: 0, y: 1});
  }
  const {evidence} = await dispatch([], {create: async () => response({kind: 'unknown', marks: [], reason: 'No registered profile.'})});
  assert.equal(evidence.kind, 'unknown');
  assert.equal(evidence.fall, null);
});

test('wrong original, order, image frame, scan identity and unrelated faces fail before dispatch', () => {
  const make = server.prepareJunctionEvidenceRequest;
  assert.throws(() => make(ctx, scan, target, image, Buffer.from('wrong'), [support]), /bytes/);
  assert.throws(() => make(ctx, scan, target, image, original), /Missing/);
  assert.throws(() => make(ctx, scan, target, image, original, [image]), /bytes/);
  assert.throws(() => make({...ctx, plan: {...plan, width: 1010}}, scan, target, image, original, [support]), /frame/);
  assert.throws(() => make({...ctx, pitchPlans: [{...side, width: 1201}]}, scan, target, image, original, [support]), /frame/);
  assert.throws(() => make(ctx, {...scan, sourceHash: 'stale'}, target, image, original, [support]), /current saved roof/);
  assert.throws(() => make(ctx, {...scan, sourcePage: 1} as Scan, target, image, original, [support]), /current saved roof/);
  assert.throws(() => make(ctx, scan, {...target, edgeId: 'scan-edge-9'}, image, original, [support]), /Missing/);
  assert.throws(() => make(ctx, scan, {...target, faceId: 'scan-face-2'}, image, original, [support]), /unique/);
  const effectiveFaces = scan.geometry.faces.map((f, i) => ({...f, id: 'scan-face-' + (i + 1), pitch: 22}));
  effectiveFaces[0] = {...effectiveFaces[0], id: 'scan-face-1a'};
  const split = {...target, faceId: 'scan-face-1a', effectiveFaces, boundary: {a: seam.a, b: seam.b, kind: 'uncertain'}};
  assert.doesNotThrow(() => make(ctx, scan, split, image, original, [support]));
  effectiveFaces[0].points = face('Far away', 50,50,30,30).points;
  assert.throws(() => make(ctx, scan, split, image, original, [support]), /border/);
});

test('malformed and action-bearing responses fail without accepting any model actions', async () => {
  const dispatch = prepare();
  const cases = [
    {...result, geometry: scan.geometry}, {...result, price: 42}, {...result, fall: {x: -1, y: 0}},
    {...result, kind: 'other'}, {...result, reason: ' '}, {...result, reason: 'a\u0000b'},
    {...result, reason: 'a\u0007b'}, {...result, reason: 'a'.repeat(2001)}, {...result, marks: Array(17).fill(seam)},
    {...result, marks: {}}, {kind: result.kind, reason: result.reason},
  ];
  for (const value of cases) {
    await assert.rejects(dispatch([], {create: async () => response(value)}), (e: unknown) =>
      e instanceof AgentDecisionError && e.category === 'junction_invalid' && e.receiptId === 'receipt' && e.usage?.input === 600);
  }
  const malformed = response();
  malformed.output[0].content[0].text = '{';
  await assert.rejects(dispatch([], {create: async () => malformed}), (e: unknown) =>
    e instanceof AgentDecisionError && e.category === 'junction_invalid');
});

test('verbose explanations preserve validated plan and elevation evidence', async () => {
  const reason = 'A'.repeat(420);
  const {evidence} = await prepare()([], {create: async () => response({...result, reason, marks: [seam, profile]})});
  assert.equal(evidence.reason, 'A'.repeat(399)+'…');
  assert.equal(evidence.kind, result.kind);
  assert.deepEqual(evidence.marks.map(mark => [mark.page, mark.kind]), [[3, 'junction'], [2, 'profile']]);
  assert.equal(evidence.issues, undefined);
});

test('excess marks within the raw cap preserve and validate the first eight', async () => {
  for (const count of [9, 16]) {
    const marks = [seam, profile, ...Array(6).fill(seam), ...Array(count-8).fill({...profile, page: 99})];
    const {evidence} = await prepare()([], {create: async () => response({...result, marks})});
    assert.equal(evidence.kind, result.kind);
    assert.equal(evidence.marks.length, 8);
    assert.deepEqual(evidence.marks.slice(0, 2).map(mark => [mark.page, mark.kind]), [[3, 'junction'], [2, 'profile']]);
    assert.equal(evidence.issues, undefined);
  }
});

test('unsupported conclusions remain unknown and retain only validated source marks with specific reasons',async()=>{
  const dispatch=prepare();
  const cases=[
    {marks:[seam], kept:['junction'], issue:'profile-missing'},
    {marks:[profile], kept:['profile'], issue:'plan-mark-missing'},
    {marks:[seam,{...profile,page:4}],kept:['junction'],issue:'mark-invalid'},
    {marks:[seam,{...profile,b:point(2000,0)}],kept:['junction'],issue:'mark-invalid'},
    {marks:[seam,{...seam,kind:'profile'}],kept:['junction'],issue:'profile-on-plan'},
    {marks:[{...seam,a:point(40,30)},profile,fall],kept:['profile'],issue:'plan-mark-off-edge'},
  ];
  for(const {marks,kept,issue} of cases){
    const {evidence}=await dispatch([],{create:async()=>response({...result,marks})});
    assert.equal(evidence.kind,'unknown');
    assert.equal(evidence.fall,null);
    assert.deepEqual(evidence.marks.map(mark=>mark.kind),kept);
    assert.ok(evidence.issues?.includes(issue as NonNullable<typeof evidence.issues>[number]));
    assert.notEqual(evidence.reason,result.reason);
  }
});

test('invalid optional fall never discards an otherwise supported junction and profile',async()=>{
  const dispatch=prepare();
  const cases=[[{...fall,page:2}],[fall,fall],[{...fall,a:point(120,320)}],
    [{...fall,kind:'fall-arrow',b:point(240,300)}],[{...fall,b:point(100,340)}]];
  for(const optional of cases){
    const {evidence}=await dispatch([],{create:async()=>response({...result,marks:[seam,profile,...optional]})});
    assert.equal(evidence.kind,result.kind);
    assert.equal(evidence.fall,null);
    assert.deepEqual(evidence.marks.map(mark=>mark.kind),['junction','profile']);
    assert.deepEqual(evidence.issues,['fall-unverified']);
  }
});

test('receipt replay, wrong model or effort, refusal, incomplete and tool output do not trigger a retry', async () => {
  const dispatch = prepare();
  const cases = [
    {id: 'receipt-used'}, {id: scan.requestId}, {model: undefined}, {model: 'wrong-model'},
    {model: server.junctionModel() + '-mini'}, {reasoning: {effort: 'medium'}}, {status: 'incomplete'},
    {output: [{type: 'message', content: [{type: 'refusal'}]}]}, {output: [{type: 'function_call'}]},
  ];
  let calls = 0;
  for (const overrides of cases) {
    await assert.rejects(dispatch(['receipt-used'], {create: async () => {
      calls++; return response(result, overrides);
    }}), (e: unknown) => e instanceof AgentDecisionError && e.usage?.input === 600);
  }
  assert.equal(calls, cases.length);
});

test('private configuration gates real dispatch, keeps the default agent unchanged and never silently falls back', async () => {
  const env = process.env;
  const names = ['QC_INTELLIGENCE_JUNCTION_MODEL','QC_INTELLIGENCE_AGENT_MODEL','QC_INTELLIGENCE_OPENAI_API_KEY','QC_INTELLIGENCE_OWNER_OPENAI'];
  const previous = names.map(name => env[name]);
  try {
    names.forEach(name => delete env[name]);
    assert.equal(server.junctionModel(), AGENT_MODEL);
    assert.equal(server.junctionProviderReady(), false);
    await assert.rejects(prepare()([]), /unavailable/);
    env.QC_INTELLIGENCE_OWNER_OPENAI = 'true';
    assert.equal(server.junctionProviderReady(), false);
    env.QC_INTELLIGENCE_OPENAI_API_KEY = 'test-only';
    env.QC_INTELLIGENCE_JUNCTION_MODEL = 'gpt-6.2-astra';
    assert.equal(server.junctionProviderReady(), true);
    const dispatch = prepare();
    const accepted = await dispatch([], {create: async request => {
      assert.equal(request.model, 'gpt-6.2-astra');
      return response(result, {model: 'gpt-6.2-astra-2026-10-01'});
    }});
    assert.equal(accepted.model, 'gpt-6.2-astra-2026-10-01');
    await assert.rejects(dispatch([], {create: async () => response(result, {model: AGENT_MODEL})}), /unexpected model/);
    env.QC_INTELLIGENCE_JUNCTION_MODEL = 'invalid model';
    assert.equal(server.junctionProviderReady(), false);
    assert.throws(prepare, /configuration/);
  } finally {
    names.forEach((name, i) => { if (previous[i] === undefined) delete env[name]; else env[name] = previous[i]; });
  }
});
