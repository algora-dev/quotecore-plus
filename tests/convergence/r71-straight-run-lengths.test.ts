import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROFILE, DEFAULT_SETTINGS, type Demand, type Profile, type RoofFace, type RoofInput, type SolveRequest } from '../../app/lib/takeoff/offcuts/core/types';
import { frameFor, generateDemands, generateFaceDemands, offcutsFrom, sceneToSurface, validateInputs } from '../../app/lib/takeoff/offcuts/core/material';
import { planningBoundary } from '../../app/lib/takeoff/offcuts/core/directions';
import { normaliseStraightRunLengths, validateStraightRunProofs } from '../../app/lib/takeoff/offcuts/core/straightRuns';
import { area, bounds, rectangle, subtract } from '../../app/lib/takeoff/offcuts/core/regions';
import { findFit } from '../../app/lib/takeoff/offcuts/core/fit';
import { proposeStockEnds } from '../../app/lib/takeoff/offcuts/core/stockEnds';
import { rootSheetLedger } from '../../app/lib/takeoff/offcuts/core/purchaseLedger';
import { quantitySummary } from '../../app/lib/takeoff/offcuts/core/quantities';
import { optimise, validateSolution } from '../../app/lib/takeoff/offcuts/core/solver';
import { validateDraft } from '../../app/lib/takeoff/offcuts/core/editing';

const policy = { version: 1 as const, maxSpreadMm: 50 };
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const length = (d: Demand) => bounds(d.blank).maxY - bounds(d.blank).minY;
function fixture({ width = 7500, run = 4000, lowerSkew = 38, upperSkew = 0, scale = 1, pitch = 0,
  increment = 1, stockMode = 'per-lane' as SolveRequest['settings']['stockMode'], enabled = true } = {}): SolveRequest {
  const polygon = [{ x: 0, y: 0 }, { x: width, y: upperSkew }, { x: width, y: run + lowerSkew }, { x: 0, y: run }];
  const face: RoofFace = { id: 'roof-a', name: 'Synthetic straight run', polygon, boundary: [], flow: { x: 0, y: 1 },
    lap: 1, lapLocked: true, pitchDeg: pitch, laneOffsetMm: 0, laneOffsetLocked: true, confirmed: true, provenance: 'manual' };
  const roof: RoofInput = { schemaVersion: 1, quoteId: 'synthetic', pageId: 'synthetic-page', areaScopeId: null,
    imageRevision: 'synthetic-image', sceneWidth: width + 100, sceneHeight: run + 100, mmPerSceneUnit: scale,
    calibrationConfirmed: true, outlines: [{ id: 'outline-a', name: 'Synthetic outline', polygon }], edges: [], sourceRevision: 'synthetic-source-v1' };
  const profile: Profile = { ...DEFAULT_PROFILE, id: 'synthetic-profile-750', coverMm: 750, cutGapMm: 0,
    lengthIncrementMm: increment, rulesConfirmed: true };
  return { roof, faces: [face], profile, settings: { ...DEFAULT_SETTINGS, stockMode, maxTrials: 1, maxMilliseconds: 500,
    optimiseLapDirections: false, globalBankSearch: false, provisionalReuse: false, straightRuns: enabled ? policy : undefined } };
}
function demands(r: SolveRequest) { return generateDemands(r.roof, r.faces, r.profile, r.settings); }
function boundary(r: SolveRequest) {
  const frame = frameFor(r.faces[0], r.roof);
  return planningBoundary(r.faces[0]).map(e => ({ ...e, a: sceneToSurface(e.a, frame), b: sceneToSurface(e.b, frame) }));
}

test('ten slightly skewed straight sheets use the longest supplier-rounded stock and retain every exact requirement', () => {
  const r = fixture(), old = demands({ ...r, settings: { ...r.settings, straightRuns: undefined } }), next = demands(r);
  assert.equal(old.length, 10); assert.equal(new Set(old.map(length)).size, 10);
  assert.equal(new Set(next.map(length)).size, 1); close(length(next[0]), 4038);
  assert.equal(new Set(next.map(d => d.straightRunProof!.groupId)).size, 1);
  for (let i = 0; i < next.length; i++) {
    const proof = next[i].straightRunProof!;
    assert.deepEqual(next[i].required, old[i].required); assert.deepEqual(next[i].cover, old[i].cover);
    assert.deepEqual(next[i].origin, old[i].origin); assert.deepEqual(next[i].frame, old[i].frame);
    assert.deepEqual(proof.originalBlank, old[i].blank); close(proof.originalLengthMm, length(old[i]));
    close(proof.addedLengthMm, 4038 - length(old[i]));
    assert.ok(area(subtract(next[i].required, next[i].blank)) < .001);
  }
  assert.deepEqual(validateStraightRunProofs(next, r.profile, policy, r.roof.sourceRevision), []);
  assert.deepEqual(validateStraightRunProofs(next.map(d => ({ ...d, lap: -1 as const })), r.profile, policy, r.roof.sourceRevision), [], 'A legitimate whole-face native lap flip preserves the geometry proof.');
  const rounded = fixture({ increment: 25 }), grouped = demands(rounded);
  assert.deepEqual([...new Set(grouped.map(length))], [4050]);
  assert.ok(grouped.every(d => d.straightRunProof!.orderLengthMm % 25 === 0));
});

test('exact rectangles do not gain material; omitted policy preserves legacy lengths and object identity', () => {
  const r = fixture({ lowerSkew: 0 }), old = demands({ ...r, settings: { ...r.settings, straightRuns: undefined } }), grouped = demands(r);
  assert.deepEqual(grouped.map(d => d.blank), old.map(d => d.blank));
  assert.ok(grouped.every(d => d.straightRunProof!.addedLengthMm === 0));
  assert.equal(normaliseStraightRunLengths(old, r.profile, undefined, boundary(r), r.roof.sourceRevision), old);
  const disabled = fixture({ enabled: false }), raw = demands(disabled);
  assert.deepEqual(raw.map(length), [4004, 4008, 4012, 4016, 4019, 4023, 4027, 4031, 4035, 4038]);
  assert.ok(raw.every(d => !Object.hasOwn(d, 'straightRunProof')));
});

test('complete-run spread, short-roof relative change and real angular deviation reject genuine taper', () => {
  for (const r of [fixture({ width: 15000, run: 8000, lowerSkew: 80 }),
    fixture({ run: 1000, lowerSkew: 30 }), fixture({ lowerSkew: 75, upperSkew: 75 })]) {
    const raw = demands({ ...r, settings: { ...r.settings, straightRuns: undefined } }), next = demands(r);
    assert.deepEqual(next, raw, 'A real taper must not be split into smaller artificial length buckets.');
  }
  const cut = fixture({ lowerSkew: 1000 }), raw = demands({ ...cut, settings: { ...cut.settings, straightRuns: undefined } });
  assert.ok(raw.some(d => d.cutEdges!.length > 0)); assert.deepEqual(demands(cut), raw);
});

test('face, frame, lap, contiguous lane identity and full-width fragment rules constrain grouping', () => {
  const r = fixture({ enabled: false }), raw = demands(r), edges = boundary(r);
  for (const pair of [[raw[0], raw[2]], [raw[0], { ...raw[1], faceId: 'other-face' }],
    [raw[0], { ...raw[1], frame: { ...raw[1].frame, mmPerSceneUnit: 2 } }],
    [raw[0], { ...raw[1], lap: -1 as const }]]) {
    assert.equal(normaliseStraightRunLengths(pair, r.profile, policy, edges, r.roof.sourceRevision), pair);
  }
  const partial = fixture({ width: 7250 }), group = demands(partial);
  assert.ok(group.slice(0, -1).every(d => d.straightRunProof));
  assert.equal(group.at(-1)!.straightRunProof, undefined, 'The partial edge strip stays an individual measured cut.');
  const f = r.faces[0], second: RoofFace = { ...f, id: 'roof-b', name: 'Second separate face', polygon: f.polygon.map(p => ({ x: p.x + 8000, y: p.y })) };
  const roof = { ...r.roof, outlines: [...r.roof.outlines, { id: 'outline-b', name: 'Second', polygon: second.polygon }] };
  const both = generateDemands(roof, [f, second], r.profile, { ...r.settings, straightRuns: policy });
  assert.equal(new Set(both.map(d => d.straightRunProof!.groupId)).size, 2);
});

test('real steps/openings keep separate boundary-supported runs and preserve exact coverage', () => {
  const r = fixture(), polygon = [{ x: 0, y: 0 }, { x: 7500, y: 0 }, { x: 7500, y: 4000 },
    { x: 4300, y: 4000 }, { x: 4300, y: 2000 }, { x: 3200, y: 2000 }, { x: 3200, y: 4000 }, { x: 0, y: 4000 }];
  r.faces[0].polygon = polygon; r.roof.outlines[0].polygon = polygon;
  const raw = demands({ ...r, settings: { ...r.settings, straightRuns: undefined } }), next = demands(r);
  for (let i = 0; i < next.length; i++) { assert.deepEqual(next[i].cover, raw[i].cover); assert.deepEqual(next[i].required, raw[i].required); }
  const across = next.filter(d => d.origin.x < 4300 && d.origin.x + r.profile.coverMm > 3200);
  assert.ok(across.every(d => !d.straightRunProof));
  const groups = new Map<string, string[]>(); for (const d of next) if (d.straightRunProof) groups.set(d.straightRunProof.groupId, d.straightRunProof.demandIds);
  assert.ok(groups.size >= 2); assert.ok([...groups.values()].every(ids => !ids.includes(raw[0].id) || !ids.includes(raw.at(-1)!.id)));
});

test('stock maxima, physical calibration, pitch and invalid policies cannot be bypassed', () => {
  const r = fixture({ enabled: false }), raw = demands(r), p = { ...r.profile, maxLengthMm: 4050, lengthIncrementMm: 100 };
  assert.equal(normaliseStraightRunLengths(raw, p, policy, boundary(r), r.roof.sourceRevision), raw);
  assert.throws(() => demands({ ...r, profile: { ...p, maxLengthMm: 4000 } }), /exceeds the profile maximum/);
  const original = demands({ ...r, settings: { ...r.settings, straightRuns: policy } });
  const scaled = fixture({ scale: 2 }); assert.ok(demands(scaled).every(d => !d.straightRunProof), '50 mm is a physical limit, not scaled with the plan.');
  const pitched = fixture({ pitch: 60 }); assert.ok(demands(pitched).every(d => !d.straightRunProof), 'Slope development is included before the spread test.');
  assert.ok(validateStraightRunProofs(original, r.profile, policy, 'new-calibration-source').length);
  for (const bad of [null, { version: 2, maxSpreadMm: 50 }, { version: 1, maxSpreadMm: NaN }, { version: 1, maxSpreadMm: -1 }, { version: 1, maxSpreadMm: 101 }]) {
    const settings = { ...r.settings, straightRuns: bad } as unknown as SolveRequest['settings'];
    assert.ok(validateInputs(r.roof, r.faces, r.profile, settings).some(i => i.code === 'STRAIGHT_RUN_SETTINGS'));
  }
});

test('common stock length never invents offcuts or enlarges the required reuse footprint', () => {
  const r = fixture(), d = demands(r)[0], original = { ...d, blank: d.straightRunProof!.originalBlank };
  delete original.straightRunProof;
  const source = { id: 'synthetic-offcut', sourceDemandId: 'source-sheet', sourceFaceId: 'source-face', widthMm: d.widthMm,
    lap: d.lap, region: rectangle(0, 0, d.widthMm, length(original)), sourceLaneIndex: 0, sourceCrossMm: 0 };
  assert.ok(findFit(source, original, r.profile)); assert.ok(findFit(source, d, r.profile));
  assert.equal(findFit({ ...source, region: rectangle(0, 0, d.widthMm, 3999) }, d, r.profile), null);
  assert.deepEqual(offcutsFrom(d, r.profile), [], 'Small straight-end extensions are not declared reusable hip/valley stock.');
  assert.equal(proposeStockEnds(d, r.profile, 0, 0, offcutsFrom), null, 'The later native square-end pass cannot undo the common length.');
});

test('native optimization and purchased-root ledger agree on the 10-sheet common schedule', () => {
  const r = fixture(), solution = optimise(r), ledger = rootSheetLedger(solution), q = quantitySummary(solution);
  assert.notEqual(solution.status, 'invalid', JSON.stringify(solution.issues)); assert.equal(ledger.valid, true, JSON.stringify(ledger.issues));
  assert.equal(ledger.totals.newSheets, 10); assert.equal(ledger.stockSchedule.length, 1); close(ledger.stockSchedule[0].lengthM, 4.038);
  close(ledger.totals.purchasedLinealM, 40.38); close(q.purchasedLinealM, ledger.totals.purchasedLinealM);
  assert.ok(ledger.roots.every(root => root.lengthBasis === 'straight-run-longest' && root.straightRunGroupId));
  assert.deepEqual(validateSolution(solution).filter(i => i.severity === 'error'), []);
  assert.deepEqual(validateDraft({ schemaVersion: 1, ...r, solution }).filter(i => i.severity === 'error'), []);
  const reopened = JSON.parse(JSON.stringify(solution)); assert.deepEqual(validateSolution(reopened).filter(i => i.severity === 'error'), []);
  const changed = { ...r, settings: { ...r.settings, straightRuns: { ...policy, maxSpreadMm: 10 } } };
  assert.ok(validateDraft({ schemaVersion: 1, ...changed, solution }).some(i => i.code === 'SOLUTION_RULES'));
  const stripped = structuredClone(solution); for (const d of stripped.demands) delete d.straightRunProof;
  assert.ok(validateDraft({ schemaVersion: 1, ...r, solution: stripped }).some(i => i.code === 'DEMAND_TAMPER'), 'Full source regeneration also detects removal of every proof.');
  for (const mutate of [(s: typeof solution) => { s.demands[0].straightRunProof!.addedLengthMm += 1; },
    (s: typeof solution) => { delete s.demands[0].straightRunProof; },
    (s: typeof solution) => { s.demands[0].required[0].bottom0 -= 1; },
    (s: typeof solution) => { s.demands[0].blank[0].bottom0 -= 1; }]) {
    const bad = structuredClone(solution); mutate(bad); assert.ok(rootSheetLedger(bad).issues.some(i => i.code === 'STRAIGHT_RUN_PROOF'));
  }
});

test('native bank ordering/refinement preserves qualifying straight groups and productive envelopes', () => {
  const r = fixture({ stockMode: 'bank-first', lowerSkew: 0, upperSkew: 38 });
  // This is the existing measured-ridge filler path used by installation banks.
  const raw = generateFaceDemands(r.roof, r.faces[0], r.profile, { ...r.settings, straightRuns: undefined }, true, 0, undefined, 0, undefined, undefined, true);
  const next = generateFaceDemands(r.roof, r.faces[0], r.profile, r.settings, true, 0, undefined, 0, undefined, undefined, true);
  assert.ok(new Set(raw.map(length)).size > 1); assert.equal(new Set(next.map(length)).size, 1);
  const bank = optimise(r), ledger = rootSheetLedger(bank);
  assert.notEqual(bank.status, 'invalid', JSON.stringify(bank.issues)); assert.ok(ledger.valid, JSON.stringify(ledger.issues));
  assert.equal(new Set(bank.demands.map(length)).size, 1); assert.ok(bank.demands.every(d => d.straightRunProof && !d.stockEndProof));
  assert.deepEqual(validateDraft({ schemaVersion: 1, ...r, solution: bank }).filter(i => i.severity === 'error'), []);
  const extended = generateFaceDemands(r.roof, r.faces[0], r.profile, r.settings, true, 20, 4200, 10);
  assert.ok(extended.every(d => length(d) >= 4230 - 1e-6));
});
