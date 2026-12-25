/** Run with node tests/convergence/cross-page-pitch-dom.cjs.
 * Mount the real editor with in-memory PNG/PDF ports. Opening the editor,
 * selecting a conflict or resuming a correction must never initiate AI. */
const assert = require('node:assert/strict');
const {createHash, webcrypto} = require('node:crypto');
const path = require('node:path');
const esbuild = require('esbuild');
const {JSDOM, VirtualConsole} = require('jsdom');
const sharp = require('sharp');
const root = path.resolve(__dirname, '../..');

const entry = String.raw`
import {createRoot} from 'react-dom/client';
import {ImagePitchEditor} from './app/components/intelligence/ImagePitchEditor';
import {prepareSavedRoofReview} from './app/lib/intelligence/owner-pilot/saved-roof-review';
import {prepareImagePitchCorrection} from './app/lib/intelligence/owner-pilot/image-corrections';
import {prepareJunctionSplit} from './app/lib/intelligence/owner-pilot/image-junction-decisions';
import {pitchFixture, pt} from './tests/convergence/cross-page-pitch-fixture';
const ui = createRoot(document.getElementById('app'));
let session = 0;
let job;
window.saved = [];
window.requests = 0;
window.showEditor = (mode = 'restore') => {
  if (mode !== 'restore') {
    const {state, binding, draft, planNote, sectionNote, elevation} = pitchFixture(window.primaryHash, window.supportHash);
    state.calibration = null;
    delete state.scanCalibration;
    if (mode === 'legacy') {
      // Older jobs have the original PDF and a single rendered plan.
      state.pageImages.pop();
    } else {
      if (mode === 'grouped') {
        const both = note => ({...note, faceMatches: [
          ...note.faceMatches, {...note.faceMatches[0], faceNumber: 2},
        ]});
        state.attempts[0].scan.geometry.faces.push({name:'Retained outer',pitch:null,points:[pt(700,100),pt(900,100),pt(900,220),pt(700,220)]});
        draft.pitches = [both(planNote), both(sectionNote), {...elevation, faceMatches: [
          elevation.faceMatches[1], {...elevation.faceMatches[1],faceNumber:4},
        ]}];
      }
      state.savedRoofReview = prepareSavedRoofReview(state, draft);
      state.attempts[0].scan.pitchReview = {requestId: 'existing-review', pages: [9]};
      if (mode === 'split') {
        const faceId='scan-face-1';
        const split=prepareJunctionSplit(state.attempts[0].scan.geometry,state.plan,faceId,pt(200,100),pt(200,220));
        state.imageJunctionDecisions=[{...binding,...split,kind:'split-ridge',faceId,
          edgeIds:['scan-edge-1','scan-edge-2'],actor:'owner-test',at:'2026-12-12T09:00:00Z'}];
      }
    }
    job = state;
  }
  job = JSON.parse(JSON.stringify(job));
  ui.render(<ImagePitchEditor key={++session} state={job} busy={false}
    open={async () => 'memory:plan'} openSource={async () => 'memory:original'}
    scanElevations={async () => { window.requests++; }}
    save={async correction => {
      job.imagePitchCorrection = prepareImagePitchCorrection(job, correction, 'owner-test', '2026-12-12T09:00:00Z');
      window.saved.push(job.imagePitchCorrection);
    }}/>);
};
window.unmount = () => ui.unmount();
window.showEditor('pending');
`;

async function main() {
  const bundle = await esbuild.build({
    stdin: {contents: entry, resolveDir: root, loader: 'tsx'},
    bundle: true, write: false, format: 'iife', platform: 'browser',
    jsx: 'automatic', tsconfig: path.join(root, 'tsconfig.json'), loader: {'.css': 'empty'}, logLevel: 'silent',
    plugins: [{name: 'in-memory-pdf', setup(build) {
      build.onResolve({filter: /\/job-pdf-render$/}, () => ({path: 'pdf', namespace: 'fixture'}));
      build.onLoad({filter: /.*/, namespace: 'fixture'}, () => ({
        contents: 'export const renderJobPdfPage = (...args) => window.renderSupport(...args);',
      }));
    }}],
  });
  const png = (width, height, background) => sharp({create: {width, height, channels: 3, background}}).png().toBuffer();
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const plan = await png(1000, 680, '#ffffff');
  const section = await png(1800, 1101, '#eeeeee');
  // PDF previews can use a different raster resolution from a retained scan.
  const preview = new Blob([await png(2700, 1650, '#eeeeee')], {type: 'image/png'});
  const errors = [], virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const {window} = new JSDOM('<main id="app"></main>', {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  });
  const {document} = window;
  const query = selector => document.querySelector(selector);
  const button = pattern => [...document.querySelectorAll('button')].find(b => pattern.test(b.textContent.trim()));
  const wait = async predicate => {
    for (let i = 0; i < 150; i++) {
      assert.deepEqual(errors, []);
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail('Missing ' + predicate + '\n' + document.body.textContent.slice(-1400));
  };
  const choice = number => query('select[aria-label="Choose a drawing pitch for face ' + number + '"]');
  const choices = number => [...choice(number).options].map(option => option.value);
  const status = () => [...document.querySelectorAll('[data-pitch-face]')].map(p => p.dataset.pitchStatus);
  const conflict = () => query('[aria-label="Conflicting pitch options"]');
  const mark = name => query('svg[aria-label="' + name + '"]');
  const serial = value => JSON.parse(JSON.stringify(value));
  let rotation = 90;
  try {
    Object.assign(window, {TextEncoder, TextDecoder, Blob, primaryHash: hash(plan), supportHash: hash(section)});
    Object.defineProperty(window.crypto, 'subtle', {value: webcrypto.subtle});
    window.fetch = async link => {
      assert.equal(link, 'memory:plan');
      return new Response(plan);
    };
    window.renderSupport = async (link, sourceHash, page) => {
      assert.equal(link, 'memory:original');
      assert.equal(sourceHash, 'a'.repeat(64));
      assert.equal(page, 9);
      return {blob: preview, frame: {sourceHash, page, width: 900, height: 550, rotation}, pageCount: 9};
    };
    window.createImageBitmap = async blob => ({...await sharp(Buffer.from(await blob.arrayBuffer())).metadata(), close() {}});
    window.URL.createObjectURL = blob => blob === preview ? 'blob:section' : 'blob:plan';
    window.URL.revokeObjectURL = () => {};
    window.eval(bundle.outputFiles[0].text);
    await wait(() => mark('West elevation pitch evidence on page 9') && mark('Wing plan pitch evidence on page 7'));
    assert.equal(mark('Wing plan pitch evidence on page 7').querySelector('image').getAttribute('href'), 'blob:plan');
    const support = mark('West elevation pitch evidence on page 9');
    assert.equal(support.querySelector('image').getAttribute('href'), 'blob:section');
    assert.equal(support.querySelector('image').getAttribute('width'), '1800');
    assert.equal(support.querySelector('line').getAttribute('x1'), '1200');
    assert.equal(mark('West elevation pitch evidence on page 7'), null);
    assert.equal(mark('Section C pitch evidence on page 9').querySelector('image').getAttribute('href'), 'blob:section');
    assert.deepEqual(status(), ['needs-checking', 'pending', 'pending']);
    assert.equal(choice(1).value, '');
    assert.deepEqual(choices(1), ['', '17.5', '26']);
    assert.deepEqual(choices(2), ['', '29.2']);
    assert.deepEqual(choices(3), ['', '29.2']);
    assert.match(conflict().textContent, /F1/);
    assert.doesNotMatch(conflict().textContent, /F[23]/);
    assert.ok(button(/^17\.5°.*page 7/i));
    assert.ok(button(/^26°.*page 9/i));
    assert.equal(button(/AI request/i), undefined);
    assert.equal(window.saved.length, 0);

    // Accept only uncontested slopes and reopen with no scale.
    assert.equal(button(/^Confirm pitches/).disabled, true);
    button(/^Use 29\.2° for F2$/).click();
    button(/^Use 29\.2° for F3$/).click();
    await wait(() => !button(/^Confirm pitches/).disabled);
    button(/^Confirm pitches/).click();
    await wait(() => window.saved.length === 1);
    assert.deepEqual(serial(window.saved[0].faces), [
      {faceId: 'scan-face-2', pitch: 29.2}, {faceId: 'scan-face-3', pitch: 29.2},
    ]);
    assert.match(window.saved[0].evidence, /Page 9.*West elevation/i);
    assert.doesNotMatch(window.saved[0].evidence, /Page 7/);
    window.showEditor();
    await wait(() => status().join(',') === 'needs-checking,saved,saved');
    assert.match(document.body.textContent, /2 of 3 face pitches saved/);
    button(/^26°.*page 9/i).click();
    await wait(() => choice(1).value === '26');
    assert.deepEqual(status(), ['pending', 'saved', 'saved']);
    assert.equal(window.saved.length, 1);
    button(/^Confirm pitches/).click();
    await wait(() => window.saved.length === 2);
    const complete = window.saved[1];
    assert.equal(complete.page, 7);
    assert.equal(complete.imageHash, window.primaryHash);
    assert.match(complete.evidence, /Page 9.*Section C/i);
    assert.doesNotMatch(complete.evidence, /Wing plan/);
    assert.deepEqual(serial(complete.faces).map(face => face.pitch), [26, 29.2, 29.2]);
    window.showEditor();
    await wait(() => status().join(',') === 'saved,saved,saved');
    assert.equal(conflict(), null);
    assert.equal(window.requests, 0);

    // Invalid support geometry never appears as a detail on the plan.
    rotation = 0;
    window.showEditor('pending');
    await wait(() => document.body.textContent.includes('Page 9 preview unavailable'));
    assert.equal(mark('West elevation pitch evidence on page 9'), null);
    assert.equal(mark('West elevation pitch evidence on page 7'), null);
    rotation = 90;
    button(/^Retry$/).click();
    await wait(() => mark('West elevation pitch evidence on page 9'));

    // One choice can cover two linked faces without spreading to an unrelated bay.
    window.showEditor('grouped');
    await wait(() => conflict()?.textContent.includes('F2') && status().length === 4);
    assert.deepEqual(status(), ['needs-checking', 'needs-checking', 'pending', 'pending']);
    assert.equal(conflict().querySelectorAll('button').length, 2);
    button(/^26°.*page 9/i).click();
    await wait(() => choice(1).value === '26' && choice(2).value === '26');
    assert.equal(choice(3).value, '');
    assert.equal(choice(4).value, '');
    button(/^Confirm pitches/).click();
    await wait(() => window.saved.length === 3);
    assert.deepEqual(serial(window.saved[2].faces), [
      {faceId:'scan-face-1',pitch:26}, {faceId:'scan-face-2',pitch:26},
    ]);
    window.showEditor();
    await wait(() => status().join(',') === 'saved,saved,pending,pending');
    button(/^Use 29\.2° for F3$/).click();
    button(/^Use 29\.2° for F4$/).click();
    await wait(() => choice(3).value === '29.2' && choice(4).value === '29.2');
    button(/^Confirm pitches/).click();
    await wait(() => window.saved.length === 4);
    assert.deepEqual(serial(window.saved[3].faces).map(face => face.pitch), [26,26,29.2,29.2]);

    window.showEditor('split');
    await wait(() => choice('1a') && status().length === 4);
    const faceMap = mark('Top-down roof plan by pitch');
    assert.deepEqual([...faceMap.querySelectorAll('text')].map(node => node.textContent.trim()), ['1a · ?', '1b · ?', '2 · 29.2°', '3 · 29.2°']);
    assert.deepEqual([...faceMap.querySelectorAll('title')].map(node => node.textContent.split(' · ')[0]), ['Face 1a','Face 1b','Face 2','Face 3']);
    assert.deepEqual([...document.querySelectorAll('select[aria-label^="Choose a drawing pitch for face"]')]
      .map(node => node.getAttribute('aria-label')), ['1a','1b','2','3'].map(label => 'Choose a drawing pitch for face ' + label));
    for (const child of ['1a','1b']) {
      assert.equal(choice(child).value,'');
      assert.doesNotMatch(choice(child).parentElement.textContent,/Suggested from|Inferred from|Drawing readings differ/);
    }

    // A legacy job can inspect the original PDF without spending an AI request.
    window.showEditor('legacy');
    await wait(() => button(/1 AI request/i) && button(/Measure a slope on page 9/));
    button(/Measure a slope on page 9/).click();
    await wait(() => mark('Mark a slope on the original drawing'));
    const tool = mark('Mark a slope on the original drawing');
    assert.equal(tool.querySelector('image').getAttribute('href'), 'blob:section');
    // Supply the SVG coordinate transform missing from JSDOM. Both points
    // are outside the smaller plan, and a 1:2 rise/run measures 26.6°.
    window.DOMPoint = class {
      constructor(x, y) { this.x = x; this.y = y; }
      matrixTransform(matrix) { return {x: matrix.a * this.x, y: matrix.d * this.y}; }
    };
    tool.getScreenCTM = () => ({inverse: () => ({a: 3, d: 3})});
    for (const [clientX, clientY] of [[500, 400], [700, 300]]) {
      tool.dispatchEvent(new window.MouseEvent('click', {bubbles: true, clientX, clientY}));
    }
    await wait(() => button(/^Use as a pitch option/));
    assert.match(document.body.textContent, /26\.6°/);
    button(/^Use as a pitch option/).click();
    await wait(() => choice(1));
    assert.deepEqual(choices(1), ['', '26.6']);
    assert.equal(choice(1).value, '');
    choice(1).value = '26.6';
    choice(1).dispatchEvent(new window.Event('change', {bubbles: true}));
    await wait(() => !button(/^Confirm pitches/).disabled);
    assert.equal(window.requests, 0);
    assert.equal(window.saved.length, 4);
    button(/^Confirm pitches/).click();
    await wait(() => window.saved.length === 5);
    assert.deepEqual(serial(window.saved[4].faces), [{faceId: 'scan-face-1', pitch: 26.6}]);
    assert.match(window.saved[4].evidence, /Page 9.*26\.6°.*1500,1200.*2100,900/);
    button(/1 AI request/i).click();
    await wait(() => window.requests === 1);
    assert.deepEqual(errors, []);
    console.log('Cross-page pitch editor, partial save, resume, source identity and consent passed');
  } finally {
    window.unmount?.();
    window.close();
  }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
