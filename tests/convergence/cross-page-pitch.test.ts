import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {State} from '../../app/lib/intelligence/owner-pilot/core';
import {suggestedRoofPitches} from '../../app/lib/intelligence/owner-pilot/drawing-pitch-evidence';
import {prepareImagePitchCorrection} from '../../app/lib/intelligence/owner-pilot/image-corrections';
import {prepareJunctionSplit} from '../../app/lib/intelligence/owner-pilot/image-junction-decisions';
import {imageRoofReview,roofTransferIssue} from '../../app/lib/intelligence/owner-pilot/image-scale-evidence';
import {confirmImageCalibration} from '../../app/lib/intelligence/owner-pilot/agent-intake';
import {eligibleMeasurementRoof} from '../../app/lib/intelligence/owner-pilot/unassigned-measurements';
import {prepareAgentRoofReview} from '../../app/lib/intelligence/roofing/agent-review';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import type {XY} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {sourceWorkspace} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {pitchSupportPages} from '../../app/lib/intelligence/owner-pilot/pitch-support-pages';
import {currentPageScan} from '../../app/lib/intelligence/owner-pilot/page-image-binding';
import {buildReviewTasks} from '../../app/lib/intelligence/owner-pilot/review-tasks';
import {currentRoofPitchReadings, currentSavedRoofReview, prepareSavedRoofReview} from '../../app/lib/intelligence/owner-pilot/saved-roof-review';
import {buildTakeoffCanvas} from '../../app/lib/intelligence/owner-pilot/takeoff-canvas';
import {agentCandidateRoof} from '../../app/lib/intelligence/roofing/agent-candidate';
import {buildRoofReview} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import {at, pitchFixture, pt, sourceHash} from './cross-page-pitch-fixture';

const actorId = '10000000-0000-4000-8000-000000000001';
const jobId = '20000000-0000-4000-8000-000000000002';
const pitchTask = (state: State) => buildReviewTasks({state, actorId, jobId, revision: 4})
  .tasks.find(task => task.id === 'geometry:pitch');
const areaMarks = (state: State) => buildTakeoffCanvas(state, {...state.plan!, sourceHash})!.marks
  .filter(mark => mark.type === 'area').map(mark => mark.entry);

function attachContradictoryFootprint(state: State) {
  const {page,width,height,rotation} = state.plan!.renderFrame!;
  assert.equal(rotation,270);
  const project = ([[x1,y1],[x2,y2]]: XY[]): XY[] =>
    [[x1,y1],[x2,y1],[x2,y2],[x1,y2]].map(([x,y])=>[x*.75,height-y*.75]);
  state.pdfEvidence={document:{schemaVersion:1,sourceHash,page,width,height,paths:[],candidateCount:0,
    omitted:{},engine:'Synthetic cross-page footprint',truncated:false,footprintProposal:{
      schemaVersion:1,reviewRequired:true,commercialAuthorized:false,sourceRotation:270,
      scaleBar:{a:[560,32],b:[720,32],metres:160*100*.0254/72,denominator:100,refs:['bar']},
      scaleRestriction:'Do not scale except for building control.',
      pitchEvidence:[{page:7,degrees:17.5,label:'Wing plan'},{page:9,degrees:26,label:'Section C'}],
      existingLabel:[50,100],proposedLabel:[540,100],
      full:{ring:project([[100,100],[700,220]]),refs:['a','b','c','d']},
      addition:{ring:project([[100,100],[300,220]]),refs:['e','f','g','h']},
    }}};
}

function resume(state: State) {
  const archived = JSON.parse(JSON.stringify(sourceWorkspace(state)));
  return {...pitchFixture().state, ...archived} as State;
}

test('a rotated supporting view uses its own undistorted page and preserves coincident labels on separate sheets', () => {
  const {state, draft, roof, section} = pitchFixture();
  const before = JSON.stringify(state);
  state.savedRoofReview = prepareSavedRoofReview(state, draft);
  const reopened = resume(state);
  const readings = currentSavedRoofReview(reopened)!.pitches;
  assert.deepEqual(readings.map(p => [p.page, p.imageHash, p.sourceHash, p.degrees]), [
    [7, roof.hash, sourceHash, 17.5], [9, section.hash, sourceHash, 26], [9, section.hash, sourceHash, 29.2],
  ]);
  assert.deepEqual(readings[2].a, pt(1200, 720));
  assert.deepEqual(readings[2].b, draft.pitches[2].b);
  for (const order of [readings, [...readings].reverse()]) {
    const faces = suggestedRoofPitches(order, 3);
    assert.deepEqual(faces.map(face => face.degrees), [undefined, 29.2, 29.2]);
    assert.equal(faces[0].conflicts, true);
    assert.equal(faces[0].preferred, undefined);
    assert.equal(faces[1].preferred?.page, 9);
    assert.equal(faces[2].match?.inferred, true);
  }
  assert.equal(reopened.imagePitchCorrection, undefined);
  assert.equal(JSON.stringify({...state, savedRoofReview: undefined}), before);
});

test('the retained section must belong to this source and remain available on resume', () => {
  const {state, draft, elevation, roof} = pitchFixture();
  const sectionOnly = {...draft, pitches: [elevation]};
  for (const wrong of [
    {sourceHash: 'e'.repeat(64)}, {imageHash: roof.hash}, {page: 8}, {page: roof.page},
    {a: pt(1801, 720)}, {faceMatches: [{faceNumber: 4, reason: 'No such face.'}]},
  ]) {
    assert.throws(() => prepareSavedRoofReview(state, {...draft, pitches: [{...elevation, ...wrong}]}));
  }
  state.savedRoofReview = prepareSavedRoofReview(state, sectionOnly);
  for (const change of [
    (s: State) => { s.pageImages!.pop(); },
    (s: State) => { s.pageImages![1].status = 'uploading'; },
    (s: State) => { s.pageImages![1] = pitchFixture(roof.hash, 'd'.repeat(64)).section; },
  ]) {
    const stale = resume(state);
    change(stale);
    assert.throws(() => prepareSavedRoofReview(stale, sectionOnly));
    assert.equal(currentSavedRoofReview(stale)?.pitches.length ?? 0, 0);
    assert.ok(areaMarks(stale).every(mark => mark.intelligence_pitch === undefined));
  }
});

test('stale scan observations drop out separately while legacy marks remain bound to the selected roof', () => {
  const {state, draft} = pitchFixture();
  const [planNote, sectionNote, elevation] = prepareSavedRoofReview(state, draft).pitches;
  const legacy = {view: planNote.view, kind: planNote.kind, degrees: planNote.degrees,
    a: planNote.a, b: planNote.b, faceMatches: planNote.faceMatches};
  currentPageScan(state)!.drawingPitches = [legacy, sectionNote, elevation];
  const reopened = resume(state);
  assert.equal(currentRoofPitchReadings(reopened).length, 3);
  assert.match(imageRoofReview(reopened).pitchIssue!, /F1/);
  reopened.pageImages!.pop();
  assert.deepEqual(currentRoofPitchReadings(reopened), [legacy]);
  assert.deepEqual(areaMarks(reopened).map(mark => mark.intelligence_pitch), [17.5, undefined, undefined]);
  assert.equal(currentPageScan(reopened)!.drawingPitches!.length, 3);
});

test('conflicts are face-specific and actionable before scale, including indirect evidence from another sheet', () => {
  const {state, draft, planNote, sectionNote} = pitchFixture();
  state.calibration = null;
  delete state.scanCalibration;
  attachContradictoryFootprint(state);
  const inferred = {...sectionNote, faceMatches: [{...sectionNote.faceMatches[0], inferred: true}]};
  state.savedRoofReview = prepareSavedRoofReview(state, {...draft, pitches: [planNote, inferred]});
  const reopened = resume(state);
  assert.equal(agentCandidateRoof(reopened), null);
  assert.equal(pitchTask(reopened)?.status, 'held');
  assert.ok(pitchTask(reopened)?.actions.some(action => action.id === 'edit_geometry'));
  assert.match(imageRoofReview(reopened).pitchIssue!, /F1/);
  assert.deepEqual(imageRoofReview(reopened).pitchProgress, {total: 3, pending: ['F1', 'F2', 'F3']});
  const separateBay = {...sectionNote, faceMatches: [{...sectionNote.faceMatches[0], faceNumber: 2}]};
  reopened.savedRoofReview = prepareSavedRoofReview(reopened, {...draft, pitches: [planNote, separateBay]});
  assert.match(imageRoofReview(reopened).pitchIssue!, /page 7.*17\.5°.*page 9.*26°/);
  assert.deepEqual(suggestedRoofPitches(currentRoofPitchReadings(reopened), 3).map(s => s.degrees),
    [17.5, 26, undefined]);
  assert.equal(pitchTask(reopened)?.status, 'held');
});

test('independent scale and a partial conflict resolution cannot release a contradictory drawing set', () => {
  const {state,draft,binding} = pitchFixture();
  attachContradictoryFootprint(state);
  state.attempts[0].scan!.drawingPitches=prepareSavedRoofReview(state,draft).pitches;
  Object.assign(state,confirmImageCalibration(state,{...binding,confirmed:true,
    points:[pt(100,100),pt(300,100)],metres:10,independentEvidence:'Measured wing span on site'}));
  const confirm = (faces: {faceId:string;pitch:number}[]) =>
    prepareImagePitchCorrection(state,{...binding,confirmed:true,faces,evidence:'Checked drawing pitches'},actorId,at);
  const chosen={faceId:'scan-face-1',pitch:26};
  state.imagePitchCorrection=confirm([chosen]);
  const review=imageRoofReview(state);
  assert.equal(review.scaleIssue,null);
  assert.equal(review.coverageIssue,null);
  assert.deepEqual(review.pitchProgress,{total:3,pending:['F2','F3']});
  assert.match(review.pitchIssue!,/pitch notes differ/);
  assert.equal(roofTransferIssue(state,'scan'),review.pitchIssue);
  assert.throws(()=>prepareAgentRoofReview(state,actorId,at),/pitch/i);
  assert.equal(eligibleMeasurementRoof({id:jobId,revision:4,state}),null);

  state.imagePitchCorrection=confirm([chosen,{faceId:'scan-face-2',pitch:29.2},{faceId:'scan-face-3',pitch:29.2}]);
  assert.equal(roofTransferIssue(state,'scan'),null);
  assert.equal(prepareAgentRoofReview(state,actorId,at).source,'scan');
  assert.ok(eligibleMeasurementRoof({id:jobId,revision:4,state}));
});

test('separate-bay model matches cannot release non-surface quantities on contradictory sheets', () => {
  const {state,draft,binding,planNote,sectionNote} = pitchFixture();
  attachContradictoryFootprint(state);
  state.scope=scopeText(['flashings','drainage'],'Whole roof');
  Object.assign(state,confirmImageCalibration(state,{...binding,confirmed:true,
    points:[pt(100,100),pt(300,100)],metres:10,independentEvidence:'Measured wing span on site'}));
  const separateBay={...sectionNote,faceMatches:[{...sectionNote.faceMatches[0],faceNumber:3}]};
  state.attempts[0].scan!.drawingPitches=prepareSavedRoofReview(state,{...draft,pitches:[planNote,separateBay]}).pitches;
  const review=imageRoofReview(state);
  assert.equal(review.scaleIssue,null);
  assert.equal(review.coverageIssue,null);
  assert.match(review.pitchIssue!,/pitch notes differ/);
  assert.deepEqual(review.pitchProgress?.pending,['F1','F2','F3']);
  const packet=buildReviewTasks({state,actorId,jobId,revision:4});
  assert.equal(packet.tasks.find(task=>task.id==='geometry:pitch')?.status,'held');
  assert.equal(eligibleMeasurementRoof({id:jobId,revision:4,state},packet),null);
});

test('pending suggestions never price a face, a partial save remains held, and a confirmed choice recalculates the whole roof', () => {
  const {state, draft, binding} = pitchFixture();
  const scanBefore = JSON.stringify(currentPageScan(state));
  const roofBefore = agentCandidateRoof(state)!;
  state.savedRoofReview = prepareSavedRoofReview(state, draft);
  const pending = resume(state);
  const candidate = agentCandidateRoof(pending)!;
  assert.equal(candidate.inputFingerprint, roofBefore.inputFingerprint);
  assert.deepEqual(candidate.faces.map(f => f.pitch), [null, null, null]);
  assert.equal(candidate.quantities.find(q => q.basis === 'projected-area')!.value, 180);
  assert.equal(candidate.quantities.find(q => q.basis === 'gross-surface')!.value, null);
  assert.equal(pitchTask(pending)?.status, 'held');
  assert.deepEqual(areaMarks(pending).map(m => [m.intelligence_pitch, m.intelligence_pitch_pending]),
    [[undefined, true], [29.2, true], [29.2, true]]);

  const retained = [2, 3].map(index => ({faceId: 'scan-face-' + index, pitch: 29.2}));
  const partial = resume({...pending, imagePitchCorrection: prepareImagePitchCorrection(pending,
    {...binding, confirmed: true, faces: retained, evidence: 'Page 9, west elevation.'}, actorId, at)});
  assert.equal(pitchTask(partial)?.status, 'held');
  assert.match(imageRoofReview(partial).pitchIssue!, /F1/);
  assert.deepEqual(imageRoofReview(partial).pitchProgress, {total: 3, pending: ['F1']});
  assert.deepEqual(agentCandidateRoof(partial)!.faces.map(face => face.pitch), [null, 29.2, 29.2]);
  assert.equal(agentCandidateRoof(partial)!.quantities.find(q => q.basis === 'gross-surface')!.value, null);
  assert.deepEqual(areaMarks(partial).map(m => m.intelligence_pitch_pending), [true, false, false]);

  const complete = resume({...partial, imagePitchCorrection: prepareImagePitchCorrection(partial, {
    ...binding, confirmed: true, faces: [{faceId: 'scan-face-1', pitch: 26}, ...retained],
    evidence: 'Page 9, section C governs the new wing. The west elevation supports the retained slopes.',
  }, actorId, at)});
  const roof = agentCandidateRoof(complete)!;
  const sloped = 60 / Math.cos(26 * Math.PI / 180) + 120 / Math.cos(29.2 * Math.PI / 180);
  assert.equal(pitchTask(complete), undefined);
  assert.equal(imageRoofReview(complete).pitchIssue, null);
  assert.deepEqual(imageRoofReview(complete).pitchProgress, {total: 3, pending: []});
  assert.equal(roof.quantities.find(q => q.basis === 'projected-area')!.value, 180);
  assert.ok(Math.abs(roof.quantities.find(q => q.basis === 'gross-surface')!.value! - sloped) < 1e-7);
  assert.deepEqual(buildRoofReview(complete)!.faces.map(f => f.pitch), [26, 29.2, 29.2]);
  assert.deepEqual(areaMarks(complete).map(m => [m.intelligence_pitch, m.intelligence_pitch_pending]),
    [[26, false], [29.2, false], [29.2, false]]);
  assert.equal(roof.quantityApproved, false);
  assert.equal(roof.commercialAuthorized, false);
  assert.equal(JSON.stringify(currentPageScan(complete)), scanBefore);
});

test('splitting the first face cannot shift supporting evidence onto one child in Digital Takeoff', () => {
  const {state, binding, draft} = pitchFixture();
  state.savedRoofReview = prepareSavedRoofReview(state, draft);
  const faceId = 'scan-face-1';
  const split = prepareJunctionSplit(currentPageScan(state)!.geometry, state.plan!, faceId, pt(200, 100), pt(200, 220));
  state.imageJunctionDecisions = [{...binding, ...split, kind: 'split-ridge', faceId,
    edgeIds: ['scan-edge-1', 'scan-edge-2'], actor: actorId, at}];
  assert.deepEqual(areaMarks(resume(state)).map(m => [m.intelligence_face, m.intelligence_pitch]), [
    ['scan-face-1a', undefined], ['scan-face-1b', undefined], ['scan-face-2', 29.2], ['scan-face-3', 29.2],
  ]);
});

test('a small scanned set includes unreadable-to-text candidate sheets without using larger unknown sets', () => {
  const {state} = pitchFixture();
  const roof = {...state.plan!,page:2};
  state.plan=roof;
  const pages = [1,2,3].map(page => ({page,status:'no-text' as const,roles:[],hits:[]}));
  state.dossier={...state.dossier!,pageCount:3,pages};
  assert.deepEqual(pitchSupportPages(state),[1,3]);
  state.dossier={...state.dossier!,pageCount:4,pages:[...pages,{...pages[0],page:4}]};
  assert.deepEqual(pitchSupportPages(state),[]);
});
