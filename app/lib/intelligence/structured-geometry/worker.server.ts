import 'server-only';
import { parseSupplierPdf } from '../owner-pilot/bip-pdf-supplier';
import { parseDocument, type ModelSource, MAX_MODEL } from './core';
import { parseDossier } from './roof-recognition';
import { parsePdfPaths } from './pdf-evidence';
import { createHash } from 'node:crypto';
import type { supportTrace } from '../owner-pilot/diagnostics';
type Trace = ReturnType<typeof supportTrace>;
export function geometryWorkerConfigured() {
  return (
    process.env.QC_INTELLIGENCE_GEOMETRY === 'true' &&
    !!process.env.QC_GEOMETRY_WORKER_URL &&
    !!process.env.QC_GEOMETRY_TOKEN
  );
}
export function ifcWorkerQualified() {
  return geometryWorkerConfigured() && process.env.QC_INTELLIGENCE_IFC_QUALIFIED === 'true';
}
async function worker(
  bytes: Buffer,
  format: ModelSource['format'] | 'pdf' | 'pdf-dossier' | 'pdf-supplier',
  layer: string,
  trace?: Trace,
  timeoutMs = 90000,
) {
  if (bytes.length > MAX_MODEL || !bytes.length)
    throw Error('Native processor supports files up to 50 MiB');
  if (!geometryWorkerConfigured())
    throw Error('Native model processor is not configured. Your original is retained.');
  if (format === 'ifc' && !ifcWorkerQualified())
    throw Error('IFC kernel has not been qualified in this environment. Original retained.');
  const url = new URL(process.env.QC_GEOMETRY_WORKER_URL!);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/extract'
  )
    throw Error('Invalid private geometry worker configuration');
  const token = process.env.QC_GEOMETRY_TOKEN!;
  if (token.length < 32) throw Error('Invalid private worker token');
  trace?.log('worker', 'start');
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
        'X-Geometry-Format': format,
        'X-Geometry-Layer': encodeURIComponent(layer),
        ...(trace?.ref ? { 'X-QC-Support-Ref': trace.ref } : {}),
      },
      body: new Uint8Array(bytes),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const reader = res.body?.getReader();
    if (!reader) throw Error('Model processor returned no result');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const r = await reader.read();
        if (r.done) break;
        size += r.value.length;
        if (size > 2 * 1024 * 1024) throw Error('Model result exceeds pilot limit');
        chunks.push(r.value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const raw = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!res.ok)
      throw Error(
        'Model extraction held: ' +
          (typeof raw.error === 'string' ? raw.error.slice(0, 350) : 'processor unavailable'),
      );
    trace?.log('worker', 'ok');
    return raw;
  } catch (error) {
    trace?.log('worker', 'error', error);
    throw error;
  }
}

export async function extractModel(
  bytes: Buffer,
  source: ModelSource,
  layer: string,
  trace?: Trace,
) {
  if (createHash('sha256').update(bytes).digest('hex') !== source.hash)
    throw Error('Original model changed');
  return parseDocument(await worker(bytes, source.format, layer, trace), source);
}
export async function extractPdfPaths(
  bytes: Buffer,
  hash: string,
  page: number,
  trace?: Trace,
  topology = false,
  timeoutMs = 90000,
) {
  if (createHash('sha256').update(bytes).digest('hex') !== hash)
    throw Error('Original PDF changed');
  return parsePdfPaths(
    await worker(bytes, 'pdf', String(page) + (topology ? ':roof' : ''), trace, timeoutMs),
    hash,
    page,
  );
}

export async function extractDossier(
  bytes: Buffer,
  hash: string,
  trace?: Trace,
  timeoutMs = 90000,
) {
  if (createHash('sha256').update(bytes).digest('hex') !== hash)
    throw Error('Original PDF changed');
  return parseDossier(await worker(bytes, 'pdf-dossier', '', trace, timeoutMs), hash);
}

export function supplierPdfQualified() {
  return (
    geometryWorkerConfigured() && process.env.QC_INTELLIGENCE_BIP_SUPPLIER_PDF_QUALIFIED === 'true'
  );
}
export async function extractSupplierPdf(bytes: Buffer, hash: string, trace?: Trace) {
  if (!supplierPdfQualified() || createHash('sha256').update(bytes).digest('hex') !== hash)
    throw Error('Supplier PDF unavailable or original changed');
  return parseSupplierPdf(await worker(bytes, 'pdf-supplier', '', trace), hash);
}
