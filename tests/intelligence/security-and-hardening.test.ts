import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  OWNER_JOB_LIST_SELECT,
  ownerClientResult,
  projectedOwnerJob,
} from '../../app/lib/intelligence/owner-pilot/client-result';
import {
  WorkerResponseError,
  readWorkerResponse,
  workerTransportError,
} from '../../app/lib/intelligence/structured-geometry/worker-response';
import {
  canRetryNativePdf,
  recoverNativePdf,
} from '../../app/lib/intelligence/owner-pilot/agent-intake';
import { recoverScanAssistCandidate } from '../../app/lib/intelligence/owner-pilot/scanassist-provider-core';
import { initialState } from '../../app/lib/intelligence/owner-pilot/core';
import { AGENT_MODEL } from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import { coveringProfileEvidence } from '../../app/lib/intelligence/roofing/component-vocabulary';

test('takeoff actions enforce tenant+quote storage path validation on all page image writers', () => {
  const actionsSrc = readFileSync(
    resolve(process.cwd(), 'app/(auth)/[workspaceSlug]/quotes/[id]/takeoff/actions.ts'),
    'utf8',
  );
  assert.match(actionsSrc, /function assertQuoteStoragePath\(/);
  assert.match(actionsSrc, /const validatedImagePath = assertQuoteStoragePath/);
  assert.match(actionsSrc, /let validatedImagePath = assertQuoteStoragePath/);
  assert.match(actionsSrc, /const validatedPath = assertQuoteStoragePath/);
  assert.match(actionsSrc, /\.from\('quote_files'\)/);
});

test('OWNER_JOB_LIST_SELECT omits full drawing blobs and projectedOwnerJob builds accurate summary', () => {
  assert.ok(!OWNER_JOB_LIST_SELECT.split(',').includes('state'));
  const rawRow = {
    id: 'job-1',
    revision: 3,
    updated_at: '2026-12-15T10:00:00Z',
    title: '12 Eccles Green',
    archived: null,
    sourceName: 'eccles.pdf',
    agentStage: 'review',
    readyPage: 14,
    reviewed: null,
    progress: 'review',
    multi: '1',
    file0: 'ready',
    excluded0: null,
    file1: 'ready',
    excluded1: 'true',
    modelSource: null,
    modelReviewed: null,
    modelHash: null,
    modelBasis: null,
    firstFace: null,
  };
  const projected = projectedOwnerJob(rawRow);
  assert.equal(projected.summary.status, 'Prepared for review');
  assert.equal(projected.summary.sourceCount, 1);
  assert.equal(projected.state.title, '12 Eccles Green');
  const wrapped = ownerClientResult({ jobs: [rawRow] }) as unknown as { jobs: ReturnType<typeof projectedOwnerJob>[] };
  assert.equal(wrapped.jobs[0].summary.status, 'Prepared for review');
  assert.equal(wrapped.jobs[0].summary.sourceCount, 1);
});

test('worker response classifier distinguishes auth, timeout, transport, non-json and oversized results', async () => {
  await assert.rejects(
    readWorkerResponse(new Response('denied', { status: 401 })),
    (err: unknown) => err instanceof WorkerResponseError && err.category === 'worker_auth',
  );
  await assert.rejects(
    readWorkerResponse(new Response('<html>502</html>', { status: 502, headers: { 'content-type': 'text/html' } })),
    (err: unknown) => err instanceof WorkerResponseError && err.category === 'worker_bad_gateway',
  );
  await assert.rejects(
    readWorkerResponse(new Response('<html>ok</html>', { status: 200, headers: { 'content-type': 'text/html' } })),
    (err: unknown) => err instanceof WorkerResponseError && err.category === 'worker_invalid_result',
  );
  await assert.rejects(
    readWorkerResponse(new Response('0'.repeat(2 * 1024 * 1024 + 1), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })),
    (err: unknown) => err instanceof WorkerResponseError && err.category === 'worker_result_too_large',
  );
  const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  const mappedTimeout = workerTransportError(timeout);
  assert.ok(mappedTimeout instanceof WorkerResponseError && mappedTimeout.category === 'worker_timeout');
  const mappedNet = workerTransportError(new TypeError('fetch failed'));
  assert.ok(mappedNet instanceof WorkerResponseError && mappedNet.category === 'worker_network');
});

test('canRetryNativePdf and recoverNativePdf re-enter native extraction without spending a new AI call', () => {
  const hash = 'a'.repeat(64);
  const state = {
    ...initialState('Retry test', 'Covering'),
    source: { name: 'plan.pdf', hash, bytes: 1024 },
    dossier: {
      schemaVersion: 1 as const,
      sourceHash: hash,
      pageCount: 2,
      truncated: false,
      engine: 'pypdf',
      pages: [
        { page: 1, status: 'text' as const, drawingIndex: false, roles: ['roof-plan' as const], hits: [] },
        { page: 2, status: 'text' as const, drawingIndex: false, roles: ['elevation' as const], hits: [] },
      ],
    },
    estimatingAgent: {
      version: 1 as const,
      sourceHash: hash,
      mode: 'agent' as const,
      extraction: 'image' as const,
      stage: 'review' as const,
      page: 1,
      tried: [],
      group: null,
      receipts: [],
      layer: null,
      message: 'Image failed',
      revision: 3,
    },
  };
  assert.equal(canRetryNativePdf(state), true);
  const recovered = recoverNativePdf(state, 4);
  assert.equal(recovered.extraction, 'native');
  assert.equal(recovered.stage, 'extract');
  assert.equal(recovered.page, 1);
  assert.equal(recovered.mode, 'native');
});

test('recoverScanAssistCandidate collapses collinear vertices on straight edges', () => {
  const sourceHash = 'a'.repeat(64);
  const imageHash = 'b'.repeat(64);
  const rawGeometry = {
    faces: [
      {
        name: 'North slope',
        points: [
          { x: 100, y: 100 },
          { x: 500, y: 100 },
          { x: 500, y: 300 },
          { x: 100, y: 300 },
        ],
        pitch: 22,
      },
    ],
    edges: [
      {
        kind: 'ridge',
        points: [
          { x: 100, y: 200 },
          { x: 300, y: 200 },
          { x: 500, y: 200 },
        ],
      },
    ],
    dimension: null,
    notes: [],
  };
  const recovered = recoverScanAssistCandidate(
    {
      source: { name: 'plan.pdf', hash: sourceHash, bytes: 1000 },
      plan: { page: 1, hash: imageHash, bytes: 1000, width: 1000, height: 800 },
      scope: 'Covering',
      rules: [],
    },
    {
      id: 'att-1',
      started: '2026-12-15T08:00:00.000Z',
      state: 'failed',
      sourceHash,
      imageHash,
      sourcePage: 1,
      receipt: {
        requestId: 'resp_1',
        model: AGENT_MODEL,
        usage: { input: 100, output: 50 },
        rawOutput: JSON.stringify(rawGeometry),
      },
    },
  );
  assert.ok(recovered);
  assert.equal(recovered.scan.geometry.edges[0].points.length, 2);
});

test('component vocabulary identifies shingle roofs as non-sheet family', () => {
  const hash = 'c'.repeat(64);
  const state = {
    ...initialState('Shingle house', 'Covering'),
    source: { name: 'shingle.pdf', hash, bytes: 500 },
    pdfNativePage: 1,
    dossier: {
      schemaVersion: 1 as const,
      sourceHash: hash,
      pageCount: 1,
      truncated: false,
      engine: 'pypdf',
      pages: [
        {
          page: 1,
          status: 'text' as const,
          drawingIndex: false,
          roles: ['roof-plan' as const],
          hits: [{ kind: 'covering' as const, line: 1, excerpt: 'Asphalt roof shingles over plywood', degrees: [] }],
        },
      ],
    },
  };
  assert.equal(coveringProfileEvidence(state), 'shingle');
});
