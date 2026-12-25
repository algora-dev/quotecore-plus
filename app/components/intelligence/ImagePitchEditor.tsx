'use client';

import {useEffect, useRef, useState, type MouseEvent} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import type {Plan, Point, State} from '@/app/lib/intelligence/owner-pilot/core';
import {currentRoofPitchReadings} from '@/app/lib/intelligence/owner-pilot/saved-roof-review';
import {currentPageScan} from '@/app/lib/intelligence/owner-pilot/page-image-binding';
import {currentImageCandidate} from '@/app/lib/intelligence/owner-pilot/source-engine-adapters';
import {imageFaceLabel} from '@/app/lib/intelligence/owner-pilot/image-junction-decisions';
import {imageRoofReview} from '@/app/lib/intelligence/owner-pilot/image-scale-evidence';
import {readDrawingPitchObservations, suggestedRoofPitches, type DrawingPitchObservation} from '@/app/lib/intelligence/owner-pilot/drawing-pitch-evidence';
import {pendingPitchPages, pitchSupportPages, retainedPitchPlans} from '@/app/lib/intelligence/owner-pilot/pitch-support-pages';
import {renderJobPdfPage} from './job-pdf-render';
import {DrawingEvidenceDetail} from './DrawingEvidenceDetail';
import {useRetainedDrawingImage} from './native-plan-preview';
import {useRoofSvgViewport} from './useRoofSvgViewport';
import {roofFaceColor} from '@/app/lib/intelligence/structured-geometry/roof-review-display';
import {faceLabelPoint} from '@/app/lib/intelligence/structured-geometry/roof-proposal-consistency';

type Props = {
  state: State;
  busy: boolean;
  open: () => Promise<string>;
  openSource?: () => Promise<string>;
  scanElevations?: () => Promise<unknown>;
  save: (correction: Record<string, unknown>) => Promise<unknown>;
};

export function ImagePitchEditor(props: Props) {
  const {state} = props;
  const {source, plan} = state;
  const scan = currentPageScan(state);
  if (!source || !plan || !scan) return <p>Open a retained roof scan before editing its pitches.</p>;
  return <PitchFields key={`${source.hash}:${plan.hash}:${plan.page}:${scan.requestId}:${state.imagePitchCorrection?.version ?? 0}`} {...props}/>;
}

function PitchFields({state, busy, open, openSource, scanElevations, save}: Props) {
  const source = state.source!, plan = state.plan!, scan = currentPageScan(state)!;
  const effective = currentImageCandidate(source, plan, scan, state.imagePitchCorrection,state.imageJunctionDecisions);
  const sourceFace = (index:number) => Number.parseInt(imageFaceLabel(effective.faceIds[index]).slice(1),10)-1;
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [manual, setManual] = useState<DrawingPitchObservation[]>([]);
  const [measuring, setMeasuring] = useState(false);
  const [supportPage, setSupportPage] = useState<number | null>(null);
  const [evidence, setEvidence] = useState('');
  const [selectedFace, setSelectedFace] = useState<number | null>(() => {
    const unresolved = effective.geometry.faces.findIndex(face => face.pitch === null);
    return unresolved >= 0 ? unresolved : null;
  });
  const {pitchIssue, coverageIssue, pitchEvidence} = imageRoofReview(state);
  const confirmed = new Map((state.imagePitchCorrection?.faces ?? []).map(face => [face.faceId, face.pitch]));
  const visibleIndices = effective.faceIds.flatMap((id, index) => effective.pricingFaceIds.includes(id) ? [index] : []);
  const savedCount = visibleIndices.filter(index => !effective.pendingFaceIds.includes(effective.faceIds[index]) &&
    effective.geometry.faces[index].pitch !== null).length;
  const supportPlans = retainedPitchPlans(state);
  const preferredPages = [...new Set([...pitchSupportPages(state),...pitchEvidence.map(item => item.page)])].filter(page => page !== plan.page);
  const pageCount = state.dossier?.sourceHash === source.hash ? state.dossier.pageCount : state.estimatingAgent?.triage?.pageCount ?? 0;
  const supportingPages = openSource ? [...new Set([...preferredPages,...Array.from({length:Math.min(pageCount,500)},(_,i)=>i+1)])]
    .filter(page => page !== plan.page) : [];
  const chosenPage = supportPage ?? supportingPages[0];
  const readings = [...currentRoofPitchReadings(state), ...manual];
  const unassigned = readings.filter(item => !item.faceMatches?.length);
  const {preview, retry} = useRetainedDrawingImage(open, plan);
  const background = typeof preview === 'object' ? preview.url : '';
  const pageOf = (item: DrawingPitchObservation) => item.page ?? plan.page;
  const suggestions = suggestedRoofPitches(readings, scan.geometry.faces.length);
  const suggestedDegrees = effective.faceIds.map((id, index) => {
    const linked = suggestions[sourceFace(index)].preferred;
    const uncheckedCallout = pitchIssue && linked?.kind === 'printed' &&
      pitchEvidence.some(note => note.page !== pageOf(linked) && note.degrees !== linked.degrees &&
        !readings.some(item => pageOf(item) === note.page && item.degrees === note.degrees && item.faceMatches?.length));
    return /[ab]$/.test(id) || uncheckedCallout ? undefined : suggestions[sourceFace(index)].degrees;
  });
  const values = effective.geometry.faces.map((face, index) =>
    edits[index] ?? (effective.pendingFaceIds.includes(effective.faceIds[index]) ? '' : face.pitch?.toString() ?? ''));
  const mapPitches: FaceMapPitch[] = values.map((value, index) => {
    const preview = edits[index] === undefined && !value ? suggestedDegrees[index]?.toString() ?? '' : value;
    const degrees = Number(preview);
    if (!preview.trim() || !Number.isFinite(degrees) || degrees < 0 || degrees > 75) {
      return {degrees: null, status: 'needs-checking'};
    }
    return {degrees, status: effective.geometry.faces[index].pitch === degrees && !effective.pendingFaceIds.includes(effective.faceIds[index]) ? 'saved' : 'pending'};
  });
  const readingsFor = (index: number) => readings.filter(item => !item.faceMatches?.length ||
    item.faceMatches.some(match => match.faceNumber === sourceFace(index) + 1));
  const conflicts = new Map<string, {indices:number[]; choices:DrawingPitchObservation[]}>();
  for (const index of visibleIndices) {
    if (confirmed.has(effective.faceIds[index]) || /[ab]$/.test(effective.faceIds[index]) || !suggestions[sourceFace(index)].conflicts) continue;
    const choices = readingsFor(index).filter(item => item.faceMatches?.length);
    const key = JSON.stringify([...new Set(choices.map(item => `${pageOf(item)}:${item.degrees}`))].sort());
    const group = conflicts.get(key);
    if (group) group.indices.push(index);
    else conflicts.set(key, {indices:[index],choices});
  }
  const valid = values.every(value => !value.trim() || (Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 75));
  const editedFaces = visibleIndices.flatMap(index => {
    const faceId = effective.faceIds[index], value = values[index];
    return value.trim() && (confirmed.has(faceId) || effective.pendingFaceIds.includes(faceId) || Number(value) !== scan.geometry.faces[sourceFace(index)].pitch)
      ? [{faceId,pitch:Number(value)}] : [];
  });
  const retainedParents=(state.imagePitchCorrection?.faces??[]).filter(f=>effective.decisions.some(d=>d.kind==='split-ridge'&&d.faceId===f.faceId));
  const faces=[...editedFaces,...retainedParents];
  const references = editedFaces.map(face => {
    if (confirmed.get(face.faceId) === face.pitch) return {full:state.imagePitchCorrection!.evidence,short:'Previously confirmed face pitches'};
    const index = effective.faceIds.indexOf(face.faceId);
    const suggestion = suggestions[sourceFace(index)];
    const matching = readingsFor(index).filter(item => item.degrees === face.pitch);
    const item = (suggestion?.degrees === face.pitch ? suggestion.preferred : undefined) ??
      matching.find(item => item.faceMatches?.length) ?? matching[0];
    if (!item) return null;
    const match = item.faceMatches?.find(match => match.faceNumber === sourceFace(index) + 1);
    const citation = `Page ${pageOf(item)}, ${item.view}: ${item.kind === 'elevation' ? 'approx. ' : ''}${item.degrees}° (image endpoints ${Math.round(item.a.x)},${Math.round(item.a.y)} to ${Math.round(item.b.x)},${Math.round(item.b.y)})`;
    const full = match?.inferred ? `${citation} · Face ${sourceFace(index)+1} inferred: ${match.reason}` : citation;
    return {full,short:`Page ${pageOf(item)} · ${item.degrees}°`};
  });
  const needsReference = !references.length || references.some(item => item === null);
  const combineReferences = (key: 'full' | 'short') => [evidence.trim(),
    ...new Set(references.flatMap(item => item && !evidence.includes(item[key]) ? [item[key]] : []))].filter(Boolean).join('; ');
  const detailedReference = combineReferences('full');
  const reference = detailedReference.length <= 1000 ? detailedReference : combineReferences('short');
  const change = (index: number, value: string) => setEdits(old => ({...old, [index]: value}));
  const selected = selectedFace === null ? null : {
    number: imageFaceLabel(effective.faceIds[selectedFace]).slice(1),
    name: effective.geometry.faces[selectedFace].name,
    pitch: mapPitches[selectedFace],
    suggestion: /[ab]$/.test(effective.faceIds[selectedFace]) ? undefined : suggestions[sourceFace(selectedFace)],
    readings: readings.flatMap(item => {
      const match = item.faceMatches?.find(match => match.faceNumber === sourceFace(selectedFace) + 1);
      return match ? [{item, match}] : [];
    }),
  };

  return <section className="qc-owner-card" aria-label="Review roof pitches">
    <h3>Review roof pitches</h3>
    {pitchIssue && <p className="qc-owner-warning">{pitchIssue}</p>}
    <p role="status">{savedCount} of {visibleIndices.length} face pitches saved. You can confirm pitches before setting scale.</p>
    {coverageIssue && <p>Pitch changes apply to the faces shown in the scan.</p>}
    {preview === 'loading' && <p role="status">Loading the saved drawing…</p>}
    {preview === 'failed' && <p role="status">Drawing preview unavailable. <QcButton size="sm" onClick={retry}>Retry preview</QcButton></p>}
    {!!background && <FaceMap plan={plan} background={background} faces={effective.geometry.faces} faceIds={effective.faceIds} pitches={mapPitches}
      selectedFace={selectedFace} onSelect={setSelectedFace}/>}
    {!!conflicts.size && <section className="qc-owner-form" aria-label="Conflicting pitch options">
      {[...conflicts.values()].map(({indices,choices}) => <div key={indices.join(',')} className="qc-owner-warning">
        <strong>Which pitch applies to {indices.map(index => imageFaceLabel(effective.faceIds[index])).join(', ')}?</strong>
        <div className="qc-owner-actions">
          {[...new Map(choices.map(item => [`${pageOf(item)}:${item.degrees}`,item])).values()].map(item =>
            <QcButton key={`${pageOf(item)}:${item.degrees}`} size="sm" disabled={busy}
              onClick={() => {
                setEdits(previous => ({...previous,...Object.fromEntries(indices.map(index => [index,String(item.degrees)]))}));
                if (pageOf(item) !== plan.page) setSupportPage(pageOf(item));
              }}>
              {item.kind === 'elevation' ? '≈' : ''}{item.degrees}° · page {pageOf(item)}
            </QcButton>)}
        </div>
      </div>)}
    </section>}
    {selected && <section className="qc-owner-card" aria-label="Selected face pitch evidence" aria-live="polite">
      <h4 className="font-semibold">Face {selected.number} · {selected.name}</h4>
      <p>{selected.pitch.degrees === null ? 'Needs checking' : `${selected.pitch.degrees}° · ${selected.pitch.status === 'saved' ? 'Saved' : 'Pending confirmation'}`}</p>
      {selected.pitch.status !== 'saved' && selected.suggestion?.conflicts && <p>Linked drawing readings differ. Check the evidence before choosing a pitch.</p>}
      {selected.suggestion?.degrees !== undefined && selected.suggestion.preferred &&
        selected.suggestion.degrees !== selected.suggestion.preferred.degrees &&
        <p>Grouped at {selected.suggestion.degrees}° with nearby estimates.</p>}
      {selected.readings.length ? <ul className="grid gap-2">
        {selected.readings.map(({item, match}, index) => <li key={index}>
          <strong>Page {pageOf(item)} · {item.view} · {item.kind === 'elevation' ? '≈' : ''}{item.degrees}°{match.inferred ? ' · Inferred' : ''}</strong>
          <p>{match.reason}</p>
        </li>)}
      </ul> : <p>No drawing reading is linked to this face.</p>}
    </section>}
    {!!readings.length && <details open={selected?.pitch.degrees === null && unassigned.length > 0 || undefined}>
      <summary>Drawing pitch evidence ({readings.length})</summary>
      {!!unassigned.length && <p>Use the marked slope to check which face an unassigned reading belongs to.</p>}
      <div className="qc-owner-grid">
      {readings.map((item, index) => <div key={index}>
        <strong>{item.kind === 'elevation' ? '≈' : ''}{item.degrees}° · {item.view} · page {pageOf(item)}</strong>
        {pageOf(item) === plan.page && background && <DrawingEvidenceDetail plan={plan} background={background} a={item.a} b={item.b}
          label={`${item.view} pitch evidence on page ${plan.page}`} box={item.kind === 'printed'}/>}
        {supportingPages.includes(pageOf(item)) && <QcButton size="sm" onClick={() => setSupportPage(pageOf(item))}>Show page {pageOf(item)}</QcButton>}
        {!!item.faceMatches?.length && <ul>{item.faceMatches.map(match => <li key={match.faceNumber}>
          <strong>Face {match.faceNumber}{match.inferred ? ' · Inferred' : ''}</strong> · {match.reason}
        </li>)}</ul>}
      </div>)}
      </div>
    </details>}
    {openSource && supportingPages.length > 0 && <details open>
      <summary>Supporting elevations and sections</summary>
      <label>Drawing page
        <select className="qc-owner-input" value={chosenPage} onChange={event => setSupportPage(Number(event.target.value))}>
          {supportingPages.map(page => <option key={page} value={page}>Page {page}{preferredPages.includes(page) ? ' · supporting drawing' : ''}</option>)}
        </select>
      </label>
      {pitchEvidence.filter(item => item.page === chosenPage).map(item =>
        <p key={`${item.page}:${item.degrees}`}>Page {item.page} note · {item.degrees}° · Check which face it describes.</p>)}
      {scanElevations && pendingPitchPages(state).length > 0 &&
        <div className="qc-owner-actions"><QcButton size="sm" disabled={busy} onClick={() => void scanElevations()}>
          Check elevations for missing pitches (1 AI request)
        </QcButton></div>}
      <SupportingPitchPage key={chosenPage} page={chosenPage} sourceHash={source.hash} open={openSource} busy={busy}
        frame={supportPlans.find(frame => frame.page === chosenPage)}
        readings={readings.filter(item => pageOf(item) === chosenPage)}
        onAdd={item => setManual(previous => [...previous.slice(-2),item])}/>
    </details>}
    <div className="qc-owner-actions">
      <QcButton size="sm" disabled={busy || !background} onClick={() => setMeasuring(!measuring)}>{measuring ? 'Close drawing tool' : 'Measure a pitch on the drawing'}</QcButton>
    </div>
    {measuring && background && <MarkSlope plan={plan} background={background} busy={busy} onAdd={item => {
      setManual(old => [...old.slice(-2), {...item, view:`Owner-marked elevation ${old.length + 1}`}]);
      setMeasuring(false);
    }}/>}
    <div className="qc-owner-grid">{visibleIndices.map(index => {
      const face = effective.geometry.faces[index];
      const faceId = effective.faceIds[index];
      const label = imageFaceLabel(faceId).slice(1);
      const suggestion = suggestedDegrees[index];
      const choices = [...new Set([...(suggestions[sourceFace(index)].degrees === undefined ? [] :
        [suggestions[sourceFace(index)].degrees!]), ...readingsFor(index).map(item => item.degrees)])].sort((a,b) => a-b);
      return <div key={effective.faceIds[index]}>
      <label>{imageFaceLabel(effective.faceIds[index])} · {face.name} · pitch (°)
        <input className="qc-owner-input" type="number" min="0" max="75" step="any"
          disabled={busy} value={values[index]} placeholder={suggestion === undefined ? 'Unknown' : `${suggestion}° suggested`}
          onChange={event => change(index, event.target.value)}/>
      </label>
      {!/[ab]$/.test(faceId) && mapPitches[index].status !== 'saved' && (suggestions[sourceFace(index)].conflicts ? <p className="qc-owner-warning">Drawing readings differ for this face. Check the evidence and choose a pitch.</p> :
        suggestions[sourceFace(index)].preferred && <p>{suggestions[sourceFace(index)].match?.inferred ? 'Inferred from' : 'Suggested from'} {suggestions[sourceFace(index)].preferred?.view}</p>)}
      {suggestion !== undefined && !values[index] && <QcButton size="sm" disabled={busy}
        onClick={() => change(index, String(suggestion))}>Use {suggestion}° for F{label}</QcButton>}
      {!!choices.length && <select className="qc-owner-input" aria-label={`Choose a drawing pitch for face ${label}`}
        disabled={busy} value={choices.some(value => String(value) === values[index]) ? values[index] : ''}
        onChange={event => change(index, event.target.value)}>
        <option value="">Choose a drawing pitch</option>
        {choices.map(value => <option key={value} value={value}>{value}°</option>)}
      </select>}
    </div>;
    })}</div>
    {!valid && <p role="alert" className="qc-owner-warning">Enter a pitch from 0 to 75 degrees or leave the face unresolved.</p>}
    {state.imagePitchCorrection && <details><summary>Saved pitch reference</summary><p>{state.imagePitchCorrection.evidence}</p></details>}
    {needsReference && <label>Pitch reference
      <input className="qc-owner-input" maxLength={1000} disabled={busy} value={evidence}
        placeholder="For example, a pitch note on page 2" onChange={event => setEvidence(event.target.value)}/>
    </label>}
    {reference.length > 1000 && <p role="alert">Shorten the pitch reference before saving.</p>}
    <div className="qc-owner-actions">
      {state.imagePitchCorrection && <QcButton disabled={busy} onClick={() => setEdits(Object.fromEntries(effective.faceIds.map((_, index) => [index, scan.geometry.faces[sourceFace(index)].pitch?.toString() ?? ''])))}>
        Restore original pitch entries
      </QcButton>}
      <QcButton variant="primary" disabled={busy || !valid || (!faces.length && !state.imagePitchCorrection?.faces.length) ||
          (needsReference && !evidence.trim()) || reference.length > 1000}
        onClick={() => void save({sourceHash:source.hash,imageHash:plan.hash,page:plan.page,scanId:scan.requestId,confirmed:true,evidence:reference,faces})}>
        Confirm pitches and recalculate
      </QcButton>
    </div>
  </section>;
}

function SupportingPitchPage({page,sourceHash,open,busy,frame,readings,onAdd}: {
  page:number;
  sourceHash:string;
  open:()=>Promise<string>;
  busy:boolean;
  frame?:Plan;
  readings:DrawingPitchObservation[];
  onAdd:(reading:DrawingPitchObservation)=>void;
}) {
  const [preview, setPreview] = useState<{url:string;plan:Plan} | 'failed' | null>(null);
  const [retry, setRetry] = useState(0);
  const [measure, setMeasure] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    void (async () => {
      try {
        const rendered = await renderJobPdfPage(await openRef.current(),sourceHash,page,controller.signal);
        const expected = frame?.renderFrame;
        if (expected && (expected.rotation !== rendered.frame.rotation ||
          Math.abs(expected.width-rendered.frame.width)>1e-3 || Math.abs(expected.height-rendered.frame.height)>1e-3)) throw Error('Different elevation frame');
        const bitmap = await createImageBitmap(rendered.blob);
        const {width,height} = bitmap;
        bitmap.close();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(rendered.blob);
        setPreview({url,plan:{hash:sourceHash,page,width,height,bytes:rendered.blob.size,renderFrame:rendered.frame}});
      } catch {
        if (!controller.signal.aborted) setPreview('failed');
      }
    })();
    return () => {controller.abort(); if (url) URL.revokeObjectURL(url);};
  }, [frame?.renderFrame,page,retry,sourceHash]);

  if (preview === 'failed') return <p>Page {page} preview unavailable. <QcButton size="sm" onClick={() => {
    setPreview(null); setRetry(value => value + 1);
  }}>Retry</QcButton></p>;
  if (!preview) return <p role="status">Loading page {page}…</p>;
  return <div className="qc-owner-form">
    <div className="qc-owner-grid">
      {frame && readings.filter(item => item.imageHash === frame.hash).map((item,index) => <div key={index}>
        <strong>{item.kind === 'elevation' ? '≈' : ''}{item.degrees}° · {item.view}</strong>
        <DrawingEvidenceDetail plan={frame} background={preview.url} a={item.a} b={item.b}
          label={`${item.view} pitch evidence on page ${page}`} box={item.kind === 'printed'}/>
      </div>)}
    </div>
    <div className="qc-owner-actions">
      <QcButton size="sm" disabled={busy} onClick={() => setMeasure(value => !value)}>{measure ? 'Close slope tool' : `Measure a slope on page ${page}`}</QcButton>
    </div>
    {measure ? <MarkSlope plan={preview.plan} background={preview.url} busy={busy} onAdd={item => {
      onAdd({...item,page,view:`Owner-marked slope on page ${page}`}); setMeasure(false);
    }}/> : <img src={preview.url} alt={`Supporting drawing, page ${page}`} className="max-h-96 w-full object-contain"/>}
  </div>;
}

function MarkSlope({plan,background,busy,onAdd}: {plan: Plan; background: string; busy: boolean; onAdd: (value: DrawingPitchObservation) => void}) {
  const viewport = useRoofSvgViewport({x:0,y:0,width:plan.width,height:plan.height}, plan.hash);
  const [marks, setMarks] = useState<Point[]>([]);
  const reading = marks.length === 2 ? readDrawingPitchObservations([{view:'Marked elevation',kind:'elevation',a:marks[0],b:marks[1],printedDegrees:null}], plan)[0] : undefined;
  function mark(event: MouseEvent<SVGSVGElement>) {
    if (busy) return;
    const transform = event.currentTarget.getScreenCTM();
    if (!transform) return;
    const {x, y} = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
    if (x < 0 || y < 0 || x > plan.width || y > plan.height) return;
    setMarks(current => current.length === 1 ? [...current, {x,y}] : [{x,y}]);
  }
  return <div>
    <p>Pick two points on one straight eave-to-ridge line in a square-on elevation or section. Use the longest clear span.</p>
    <div className="qc-owner-actions">
      <QcButton size="sm" aria-label="Zoom in" onClick={() => viewport.zoom(1.5)}>+</QcButton>
      <QcButton size="sm" aria-label="Zoom out" onClick={() => viewport.zoom(1 / 1.5)}>−</QcButton>
      <QcButton size="sm" onClick={viewport.reset}>Fit page</QcButton>
      <QcButton size="sm" disabled={!marks.length} onClick={() => setMarks([])}>Clear points</QcButton>
    </div>
    <svg ref={viewport.ref} {...viewport.handlers} role="group" aria-label="Mark a slope on the original drawing" tabIndex={0}
      className="qc-owner-plan" viewBox={viewport.viewBox} style={{width:'100%',height:'min(65vw, 420px)',touchAction:'none',cursor:'crosshair'}}
      onClick={mark}>
      <image href={background} width={plan.width} height={plan.height} preserveAspectRatio="none"/>
      {marks.length === 2 && <line x1={marks[0].x} y1={marks[0].y} x2={marks[1].x} y2={marks[1].y}
        stroke="#c2410c" strokeWidth={3} vectorEffect="non-scaling-stroke"/>}
      {marks.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r={viewport.view.width / 145} fill="#c2410c"/>)}
    </svg>
    <div className="qc-owner-actions">
      {marks.length === 2 && <p role="status">{reading ? `Estimated pitch ≈${reading.degrees}°` : 'Choose a longer, sloping line.'}</p>}
      {reading && <QcButton disabled={busy} onClick={() => onAdd(reading)}>Use as a pitch option</QcButton>}
    </div>
  </div>;
}

type FaceMapPitch = {
  degrees: number | null;
  status: 'needs-checking' | 'pending' | 'saved';
};

function FaceMap({plan, background, faces, faceIds, pitches, selectedFace, onSelect}: {
  plan: Plan;
  background: string;
  faces: {name: string; points: Point[]}[];
  faceIds: string[];
  pitches: FaceMapPitch[];
  selectedFace: number | null;
  onSelect: (index: number) => void;
}) {
  const points = faces.flatMap(face => face.points);
  const left = Math.min(...points.map(point => point.x)), top = Math.min(...points.map(point => point.y));
  const width = Math.max(...points.map(point => point.x)) - left, height = Math.max(...points.map(point => point.y)) - top;
  const pad = Math.max(width, height) * 0.07;
  const angles = [...new Set(pitches.flatMap(pitch => pitch.degrees === null ? [] : [pitch.degrees]))].sort((a, b) => a - b);
  const colors = new Map(angles.map((degrees, index) => [degrees, roofFaceColor(`pitch-${index + 1}`)]));
  const uncheckedColor = '#94a3b8';
  const legend = angles.map(degrees => ({label: `${degrees}°`, color: colors.get(degrees)!, unchecked: false}));
  if (pitches.some(pitch => pitch.status === 'needs-checking')) {
    legend.push({label: 'Needs checking', color: uncheckedColor, unchecked: true});
  }
  const pending = pitches.some(pitch => pitch.status === 'pending');

  return <figure className="grid gap-2" aria-label="Roof pitch map">
    <ul className="qc-owner-actions" aria-label="Pitch legend">
      {legend.map(({label, color, unchecked}) => <li key={label} className="inline-flex items-center gap-1.5 text-sm">
        <span aria-hidden="true" className="inline-block size-3 rounded-sm border border-slate-500"
          style={{backgroundColor: color, borderStyle: unchecked ? 'dashed' : 'solid'}}/>
        {label}
      </li>)}
    </ul>
    {pending && <small>Dashed pitch outlines are pending confirmation.</small>}
    <p>Select a face to see its pitch evidence.</p>
    <svg role="group" aria-label="Top-down roof plan by pitch" viewBox={`${left - pad} ${top - pad} ${width + pad * 2} ${height + pad * 2}`}
      style={{width: '100%', height: 'clamp(220px, 48vw, 380px)'}}>
      <image href={background} width={plan.width} height={plan.height} preserveAspectRatio="none"/>
      {faces.map((face, index) => {
        const pitch = pitches[index];
        const color = pitch.degrees === null ? uncheckedColor : colors.get(pitch.degrees);
        const selected = selectedFace === index;
        const label=imageFaceLabel(faceIds[index]).slice(1);
        return <polygon key={faceIds[index]} data-pitch-face={label} data-pitch-status={pitch.status}
          role="button" tabIndex={0} aria-label={`Review pitch for face ${label} · ${face.name}`} aria-pressed={selected}
          points={face.points.map(point => `${point.x},${point.y}`).join(' ')}
          fill={color} fillOpacity={pitch.degrees === null ? 0.24 : 0.52} stroke={selected ? '#0f172a' : '#475569'}
          strokeWidth={selected ? 3 : 1.5} strokeDasharray={pitch.status === 'saved' ? undefined : '5 3'}
          vectorEffect="non-scaling-stroke" className="cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2"
          onClick={() => onSelect(index)} onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            onSelect(index);
          }}/>;
      })}
      {faces.map((face, index) => {
        const {degrees, status} = pitches[index];
        const label = imageFaceLabel(faceIds[index]).slice(1);
        const [x, y] = faceLabelPoint(face.points.map(point => [point.x, point.y]));
        const pitchLabel = degrees === null ? '?' : `${degrees}°`;
        const caption = status === 'needs-checking' ? 'needs checking' : status === 'pending' ? `${pitchLabel} pending confirmation` : `${pitchLabel} saved`;
        return <g key={index}>
          <title>Face {label} · {face.name} · {caption}</title>
          <text x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={Math.max(width, height) / 23}
            pointerEvents="none" fontWeight={700} fill="#111827" stroke="white" strokeWidth={3} paintOrder="stroke" vectorEffect="non-scaling-stroke">
            {label} · {pitchLabel}
          </text>
        </g>;
      })}
    </svg>
  </figure>;
}
