import {isReservedPilotQuote,PILOT_TAKEOFF_HOLD} from '@/app/lib/intelligence/quantities/pilot-takeoff-guard';
import { withPurchasedScan } from '@/app/lib/billing/custom/usage/scan-server';
import { resolveBillingType } from '@/app/lib/billing/company-type';
/**
 * AI Takeoff V3 - 3-scan pipeline.
 *
 * Scan 1: Outline only (GPT traces roof perimeter)
 * Scan 2: Internal line detection (GPT traces visible lines, angle-snapped)
 * Scan 3: Classification only (GPT names each labeled line)
 *
 * Each scan does ONE thing → simpler prompts → better accuracy.
 *
 * Stages are called sequentially by the client:
 *   POST { stage: 'scan1', image, quoteId, pageId }
 *   POST { stage: 'scan2', image, quoteId, pageId, outlinePoints, analysisDimensions }
 *   POST { stage: 'scan3', image, quoteId, pageId, outlinePoints, lines, analysisDimensions }
 *
 * After Scan 3, post-processing (perimeterAccountingPass etc.) runs
 * and the result is mapped to the existing AiScanData format for client compatibility.
 */

import { isDemoCompany } from '@/app/lib/demo/context';
import { servePreparedDemoScan } from '@/app/lib/demo/takeoff.server';
import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';
import { AI_MODELS } from '@/app/lib/ai/models';
import sharp from 'sharp';
import { createSupabaseServerClient, requireCompanyContext } from '@/app/lib/supabase/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import type { Database } from '@/app/lib/supabase/database.types';
import {
  V3_SCAN1_SCHEMA,
  V3_SCAN2_SCHEMA,
  V3_SCAN3_SCHEMA,
  buildV3OutlinePrompt,
  buildV3LineDetectionPrompt,
  buildV3ClassificationPrompt,
  type V3Point,
  type V3Line,
  type V3Classification,
} from '@/app/lib/takeoff/ai-prompt-v3';
import {
  renderOutlineOverlay,
  renderLineOverlay,
  renderCleanOverlay,
  renderScan2AuditOverlay,
  outlineToEdgeLines,
} from '@/app/lib/takeoff/scanOverlay';
import { perimeterAccountingPass } from '@/app/lib/takeoff/applyAiResults';
import { classifyCandidateStrokeStyles, NEAR_EMPTY_DUTY_CYCLE } from '@/app/lib/takeoff/strokeStyle';
import { mergeArtificialCollinearSplits, removeIslandMicroClusters, findIsolatedClosedLoopLineIds } from '@/app/lib/takeoff/scanPostprocess';
import { getAiScanPointCost } from '@/app/lib/takeoff/pointCost';
import {
  classifyOutlineVertices,
  matchEndpointsToVertices,
  enforceHipValleyVertexRule,
  enforceHipValleyAngleRule,
  type AugmentedLine,
} from '@/app/lib/takeoff/outlineGeometry';
import { computeScanTolerances, pxPerMmToImageSpace, roofDiagonalPx } from '@/app/lib/takeoff/scanTolerances';
import { cornerCompletenessPass, nearPairReviewRule } from '@/app/lib/takeoff/cornerCompleteness';
import { topologyCompletionPass } from '@/app/lib/takeoff/topologyCompletion';

export const runtime = 'nodejs';
export const maxDuration = 300;

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || 'placeholder' });

// ── Types (match existing AiScanData for client compatibility) ──────────

interface LineEntry { points: Array<{ x: number; y: number }> }
interface RoofAreaEntry { name: string; points: Array<{ x: number; y: number }>; pitch_degrees: number | null }
/** Corner with no line and no review candidate: rendered as a pink circle so
 *  the user sees exactly which internal/external corner needs attention. */
interface CornerMarkerEntry { x: number; y: number; cornerType: 'concave' | 'convex'; reason: string }
interface AiScanResult {
  scale: { detected: boolean; ratio: string | null; dimension_line: { p1: { x: number; y: number }; p2: { x: number; y: number }; real_length: number; unit: string } | null };
  pitch: { detected: boolean; global_degrees: number | null };
  roof_areas: RoofAreaEntry[];
  components: {
    ridges: LineEntry[]; hips: LineEntry[]; valleys: LineEntry[];
    broken_hips: LineEntry[]; barges: LineEntry[]; spouting: LineEntry[];
    uncertain: LineEntry[];
  };
  /** Corners the completeness pass could not resolve (pink circle markers). */
  unresolved_corners?: CornerMarkerEntry[];
  /** Stage statistics persisted through the Scan 3 save for diagnosis. */
  stats?: Record<string, unknown>;
  notes: string[];
  error?: string;
}

// ── Timing & logging ────────────────────────────────────────────────────

function makeTimer() {
  const marks: Array<{ label: string; ms: number }> = [];
  const start = Date.now();
  let last = start;
  return {
    mark(label: string) {
      const now = Date.now();
      marks.push({ label, ms: now - last });
      last = now;
    },
    summary() {
      const total = Date.now() - start;
      return { total, marks };
    },
  };
}

function logRequest(params: {
  requestId: string;
  stage: string;
  timer: ReturnType<typeof makeTimer>;
  quality?: string;
  tokens?: { scan1: number; scan2: number; scan3: number };
  extra?: Record<string, unknown>;
}) {
  const { requestId, stage, timer, quality, tokens, extra } = params;
  const { total, marks } = timer.summary();
  console.log(`[ai-scan-v3:${requestId}] stage=${stage}${quality ? ` quality=${quality}` : ''}${tokens ? ` tokens=${JSON.stringify(tokens)}` : ''} total=${total}ms`, {
    marks: marks.map(m => `${m.label}=${m.ms}ms`).join(', '),
    ...extra,
  });
}

// ── Helpers ─────────────────────────────────────────────────────────────

function emptyComponents(): AiScanResult['components'] {
  return { ridges: [], hips: [], valleys: [], broken_hips: [], barges: [], spouting: [], uncertain: [] };
}

function scalePoint(point: { x: number; y: number }, scaleX: number, scaleY: number) {
  return { x: Math.round(point.x * scaleX), y: Math.round(point.y * scaleY) };
}

function scaleResult(result: AiScanResult, scaleX: number, scaleY: number): AiScanResult {
  const scaleLine = (entry: LineEntry): LineEntry => ({
    points: entry.points.map(p => scalePoint(p, scaleX, scaleY)),
  });
  return {
    ...result,
    roof_areas: result.roof_areas.map(area => ({
      ...area,
      points: area.points.map(p => scalePoint(p, scaleX, scaleY)),
    })),
    components: {
      ridges: result.components.ridges.map(scaleLine),
      hips: result.components.hips.map(scaleLine),
      valleys: result.components.valleys.map(scaleLine),
      broken_hips: result.components.broken_hips.map(scaleLine),
      barges: result.components.barges.map(scaleLine),
      spouting: result.components.spouting.map(scaleLine),
      uncertain: result.components.uncertain.map(scaleLine),
    },
  };
}

// ── Debug image storage ────────────────────────────────────────────────

async function saveDebugImage(
  buffer: Buffer,
  quoteId: string,
  label: string,
): Promise<string | null> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return null;
    const client = createServiceClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const path = `scan-debug/${quoteId}/${label}-${Date.now()}.png`;
    const uint8 = new Uint8Array(buffer);
    const { error } = await client.storage
      .from('QUOTE-DOCUMENTS')
      .upload(path, uint8, { contentType: 'image/png', upsert: false });
    if (error) {
      console.warn(`[ai-scan-v3] debug image upload failed: ${error.message}`);
      return null;
    }
    const { data: signedData, error: signedErr } = await client.storage
      .from('QUOTE-DOCUMENTS')
      .createSignedUrl(path, 86400); // 24-hour signed URL
    if (signedErr || !signedData?.signedUrl) {
      console.warn(`[ai-scan-v3] debug signed URL failed: ${signedErr?.message}`);
      return null;
    }
    return signedData.signedUrl;
  } catch (err) {
    console.warn('[ai-scan-v3] debug image save error:', err);
    return null;
  }
}

// ── Vision call helper ──────────────────────────────────────────────────

async function callVisionModel(
  prompt: string,
  images: Array<{ dataUrl: string; label?: string; detail?: 'high' | 'low' }>,
  schema: Record<string, unknown>,
  model: string,
  options: { reasoningEffort?: 'low' | 'medium' | 'high'; maxCompletionTokens: number },
): Promise<{ parsed: unknown; responseId: string | null; usage: { promptTokens: number; completionTokens: number; totalTokens: number; reasoningTokens: number | null } | null }> {
  const contentParts: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
    { type: 'text', text: prompt },
  ];
  for (const img of images) {
    if (img.label) {
      contentParts.push({ type: 'text', text: img.label });
    }
    contentParts.push({
      type: 'image_url',
      image_url: { url: img.dataUrl, detail: img.detail ?? 'high' },
    });
  }

  // reasoning_effort is only supported by o-series and GPT-5.x/6.x models.
  // GPT-4.1 / 4o don't accept this parameter.
  const supportsReasoningEffort = /^o\d|^gpt-[56]/i.test(model);
  const createParams: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
    model,
    max_completion_tokens: options.maxCompletionTokens,
    messages: [{ role: 'user', content: contentParts }],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'roof_plan_analysis',
        strict: true,
        schema,
      },
    },
  };
  if (supportsReasoningEffort && options.reasoningEffort) {
    createParams.reasoning_effort = options.reasoningEffort;
  }

  const response = await openai.chat.completions.create(createParams);

  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error('AI returned an empty response.');

  return {
    parsed: JSON.parse(content),
    responseId: response.id ?? null,
    usage: response.usage ? {
      promptTokens: response.usage.prompt_tokens,
      completionTokens: response.usage.completion_tokens,
      totalTokens: response.usage.total_tokens,
      reasoningTokens: response.usage.completion_tokens_details?.reasoning_tokens ?? null,
    } : null,
  };
}

// ── Image preprocessing ────────────────────────────────────────────────

const MAX_OUTPUT_PX = 2000;

async function preprocessImage(rawBuffer: Buffer): Promise<Buffer> {
  let pipeline = sharp(rawBuffer).rotate();
  const metadata = await pipeline.metadata();
  const longestSide = Math.max(metadata.width ?? 0, metadata.height ?? 0);
  if (longestSide > MAX_OUTPUT_PX) {
    pipeline = pipeline.resize({
      width: MAX_OUTPUT_PX,
      height: MAX_OUTPUT_PX,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }
  return pipeline.png({ compressionLevel: 8 }).toBuffer();
}

// ── Polygon validation ─────────────────────────────────────────────────

interface PolygonValidation {
  valid: boolean;
  cleanedPoints: V3Point[];
  errors: string[];
}

/**
 * Validate and clean a polygon array from AI output.
 * - Filters non-finite/out-of-bounds points
 * - Removes consecutive duplicate points
 * - Removes zero-length edges
 * - Handles explicit closure (first === last) by dropping the duplicate
 * - Requires at least 4 unique vertices for a meaningful polygon
 */
function validatePolygon(rawPoints: unknown[], imgW: number, imgH: number): PolygonValidation {
  const errors: string[] = [];

  // Parse and filter points
  const parsed: V3Point[] = [];
  for (const p of rawPoints) {
    if (typeof p !== 'object' || p === null) { errors.push('Non-object point rejected'); continue; }
    const obj = p as Record<string, unknown>;
    const x = typeof obj.x === 'number' ? Math.round(obj.x) : NaN;
    const y = typeof obj.y === 'number' ? Math.round(obj.y) : NaN;
    if (!Number.isFinite(x) || !Number.isFinite(y)) { errors.push('Non-finite point rejected'); continue; }
    // Clamp to image bounds with small tolerance
    const clampedX = Math.max(0, Math.min(x, imgW - 1));
    const clampedY = Math.max(0, Math.min(y, imgH - 1));
    parsed.push({ x: clampedX, y: clampedY });
  }

  // Remove consecutive duplicate points
  const deduped: V3Point[] = [];
  for (const p of parsed) {
    const last = deduped[deduped.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) {
      deduped.push(p);
    }
  }
  // Remove explicit closure point (first === last)
  if (deduped.length >= 2 && deduped[0].x === deduped[deduped.length - 1].x && deduped[0].y === deduped[deduped.length - 1].y) {
    deduped.pop();
  }
  // Remove zero-length edges (consecutive points that are the same after dedup)
  const cleaned: V3Point[] = [];
  for (const p of deduped) {
    const last = cleaned[cleaned.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) {
      cleaned.push(p);
    }
  }

  // Check for self-intersection (simple O(n²) segment crossing test)
  function segmentsIntersect(a1: V3Point, a2: V3Point, b1: V3Point, b2: V3Point): boolean {
    const d1 = (a2.x - a1.x) * (b1.y - a1.y) - (a2.y - a1.y) * (b1.x - a1.x);
    const d2 = (a2.x - a1.x) * (b2.y - a1.y) - (a2.y - a1.y) * (b2.x - a1.x);
    const d3 = (b2.x - b1.x) * (a1.y - b1.y) - (b2.y - b1.y) * (a1.x - b1.x);
    const d4 = (b2.x - b1.x) * (a2.y - b1.y) - (b2.y - b1.y) * (a2.x - b1.x);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }
  let hasSelfIntersection = false;
  for (let i = 0; i < cleaned.length; i++) {
    const a1 = cleaned[i];
    const a2 = cleaned[(i + 1) % cleaned.length];
    for (let j = i + 2; j < cleaned.length; j++) {
      // Skip adjacent edges and the wrap-around edge
      if (j === cleaned.length - 1 && i === 0) continue;
      if (j === i + 1) continue;
      const b1 = cleaned[j];
      const b2 = cleaned[(j + 1) % cleaned.length];
      if (segmentsIntersect(a1, a2, b1, b2)) {
        hasSelfIntersection = true;
        break;
      }
    }
    if (hasSelfIntersection) break;
  }
  if (hasSelfIntersection) {
    errors.push('Polygon self-intersection detected');
  }

  // Need at least 4 unique vertices for a meaningful roof outline
  const uniqueCount = new Set(cleaned.map(p => `${p.x},${p.y}`)).size;
  if (uniqueCount < 4) {
    errors.push(`Polygon has only ${uniqueCount} unique vertices (need ≥ 4)`);
    return { valid: false, cleanedPoints: cleaned, errors };
  }

  const valid = errors.filter(e => e.includes('self-intersection')).length === 0;
  return { valid, cleanedPoints: cleaned, errors: errors.length ? errors : [] };
}

// ── Angle snapping (deterministic post-Scan 2) ──────────────────────────

const ANGLE_TOLERANCE = 5; // degrees - lines within this of 0/45/90/135 are snapped (matches prompt ±5°)
const ALLOWED_ANGLES = [0, 45, 90, 135];

function lineAngle(start: V3Point, end: V3Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (dx === 0 && dy === 0) return 0;
  let angle = Math.atan2(-dy, dx) * 180 / Math.PI;
  if (angle < 0) angle += 360;
  return angle;
}

function nearestAllowedAngle(angle: number): number | null {
  let best: number | null = null;
  let bestDiff = 360;
  for (const allowed of ALLOWED_ANGLES) {
    for (const candidate of [allowed, (allowed + 180) % 360]) {
      let diff = Math.abs(angle - candidate);
      if (diff > 180) diff = 360 - diff;
      if (diff < bestDiff) {
        bestDiff = diff;
        best = candidate % 180;
      }
    }
  }
  return bestDiff <= ANGLE_TOLERANCE ? best : null;
}

// Snap is cosmetic cleanup for small model jitter. It must never move an
// endpoint far enough to change network topology (10-15px tolerances), so a
// snapped result is only accepted when both endpoints stay within this bound.
const MAX_SNAP_ENDPOINT_MOVEMENT_PX = 8;

function snapLineToAngle(line: V3Line): V3Line {
  const angle = lineAngle(line.start, line.end);
  const targetAngle = nearestAllowedAngle(angle);
  if (targetAngle === null) return line;

  const midX = (line.start.x + line.end.x) / 2;
  const midY = (line.start.y + line.end.y) / 2;
  const length = Math.sqrt((line.end.x - line.start.x) ** 2 + (line.end.y - line.start.y) ** 2);
  const halfLen = length / 2;
  const rad = targetAngle * Math.PI / 180;
  const dx = Math.cos(rad);
  const dy = -Math.sin(rad);

  const snappedStart = { x: Math.round(midX - dx * halfLen), y: Math.round(midY - dy * halfLen) };
  const snappedEnd = { x: Math.round(midX + dx * halfLen), y: Math.round(midY + dy * halfLen) };

  // Endpoint-movement guard: long lines with a small angular correction can
  // otherwise shift endpoints by 20-35px, silently breaking vertex matching
  // and junction connectivity. Fall back to the model's original geometry.
  const startMoved = Math.hypot(snappedStart.x - line.start.x, snappedStart.y - line.start.y);
  const endMoved = Math.hypot(snappedEnd.x - line.end.x, snappedEnd.y - line.end.y);
  if (startMoved > MAX_SNAP_ENDPOINT_MOVEMENT_PX || endMoved > MAX_SNAP_ENDPOINT_MOVEMENT_PX) {
    return line;
  }

  return {
    ...line,
    start: snappedStart,
    end: snappedEnd,
  };
}

function filterAngleValid(lines: V3Line[]): { valid: V3Line[]; rejected: V3Line[] } {
  // Keep snap for near-canonical lines, but accept ALL angles (no hard reject).
  // Previously rejected lines >5° from 0/45/90/135, which silently dropped broken hips.
  const valid: V3Line[] = [];
  const rejected: V3Line[] = [];
  for (const line of lines) {
    const angle = lineAngle(line.start, line.end);
    const target = nearestAllowedAngle(angle);
    if (target !== null) {
      valid.push(snapLineToAngle(line));
    } else {
      // Non-canonical angle - keep the line as-is, don't reject it
      valid.push(line);
    }
  }
  return { valid, rejected };
}

// ── Collinear split merge (deterministic, post-Scan 3) ──────────────────
// Two collinear segments meeting at a point where no other real line
// terminates is an artificial junction (typically created by a dotted plan
// line that Scan 2 treated as a break). Merge them back into one segment
// and unify their classification. Genuine hip/valley changeovers always
// happen at a real network junction (e.g. a ridge crossing), which this
// rule deliberately leaves alone.

const MERGE_ENDPOINT_TOLERANCE = 12;
const MERGE_COLLINEAR_TOLERANCE = 3; // degrees

export function mergeCollinearSplitLines(
  lines: V3Line[],
  outlinePoints: V3Point[],
  classifications: Array<{ line_id: string; type: string; confidence: number; reason: string }>,
): { lines: V3Line[]; classifications: Array<{ line_id: string; type: string; confidence: number; reason: string }>; merges: Array<{ kept: string; removed: string }> } {
  let currentLines = lines.filter(l => !l.id.startsWith('E'));
  const edgeLines = lines.filter(l => l.id.startsWith('E'));
  let currentClass = classifications.map(c => ({ ...c }));
  const merges: Array<{ kept: string; removed: string }> = [];

  const classMap = () => new Map(currentClass.map(c => [c.line_id, c]));

  const rank = (type: string): number => {
    if (type === 'hip' || type === 'valley') return 3;
    if (type === 'ridge') return 2;
    if (type === 'uncertain') return 0;
    return 1;
  };

  const dist = (a: V3Point, b: V3Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const dirOf = (l: V3Line) => {
    const dx = l.end.x - l.start.x;
    const dy = l.end.y - l.start.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  };
  const angleBetween = (a: V3Line, b: V3Line) => {
    const da = dirOf(a);
    const db = dirOf(b);
    const dot = Math.max(-1, Math.min(1, da.x * db.x + da.y * db.y));
    const directed = Math.acos(dot) * 180 / Math.PI;
    // Undirected: a segment has no semantic direction, and the far-endpoint
    // continuation check already proves opposite extension, so compare the
    // acute line angle (0..90) regardless of stored start/end ordering.
    return Math.min(directed, 180 - directed);
  };

  const nearOutline = (p: V3Point): boolean => {
    for (let i = 0; i < outlinePoints.length; i++) {
      if (pointToSegmentDistance(p, outlinePoints[i], outlinePoints[(i + 1) % outlinePoints.length]) <= MERGE_ENDPOINT_TOLERANCE) return true;
    }
    return false;
  };

  let merged = true;
  while (merged) {
    merged = false;
    const cmap = classMap();

    outer: for (let i = 0; i < currentLines.length; i++) {
      for (let j = i + 1; j < currentLines.length; j++) {
        const a = currentLines[i];
        bCandidate: for (const [ai, bi] of [[0, 0], [0, 1], [1, 0], [1, 1]] as const) {
          const pa = ai === 0 ? a.start : a.end;
          const B = currentLines[j];
          const pb = bi === 0 ? B.start : B.end;
          if (dist(pa, pb) > MERGE_ENDPOINT_TOLERANCE) continue bCandidate;

          // Continuation check: far endpoints must be on opposite sides of the shared point
          const farA = ai === 0 ? a.end : a.start;
          const farB = bi === 0 ? B.end : B.start;
          const vA = { x: farA.x - pa.x, y: farA.y - pa.y };
          const vB = { x: farB.x - pb.x, y: farB.y - pb.y };
          const lenA = Math.hypot(vA.x, vA.y) || 1;
          const lenB = Math.hypot(vB.x, vB.y) || 1;
          const dot = (vA.x * vB.x + vA.y * vB.y) / (lenA * lenB);
          if (dot > -0.9985) continue bCandidate; // not a straight continuation

          if (angleBetween(a, B) > MERGE_COLLINEAR_TOLERANCE) continue bCandidate;
          if (nearOutline(pa)) continue bCandidate;

          // Degree check: no other non-uncertain line endpoint at this junction
          const clsB = cmap.get(B.id);
          const clsA = cmap.get(a.id);
          if (!clsA || !clsB) continue bCandidate;
          const othersAtJunction = currentLines.some(other => {
            if (other.id === a.id || other.id === B.id) return false;
            const oc = cmap.get(other.id);
            if (oc && oc.type === 'uncertain') return false;
            return dist(other.start, pa) <= MERGE_ENDPOINT_TOLERANCE || dist(other.end, pa) <= MERGE_ENDPOINT_TOLERANCE;
          });
          if (othersAtJunction) continue bCandidate;

          // Merge: keep `a`, extend to B's far endpoint
          const newA: V3Line = {
            ...a,
            start: farA,
            end: farB,
            confidence: Math.min(a.confidence, B.confidence),
          };
          currentLines = currentLines.map(l => (l.id === a.id ? newA : l)).filter(l => l.id !== B.id);

          // Unify classification: keep the higher-rank (hip/valley first), tie-break confidence
          const keepA = rank(clsA.type) > rank(clsB.type) || (rank(clsA.type) === rank(clsB.type) && clsA.confidence >= clsB.confidence);
          const keptClass = keepA ? clsA : clsB;
          currentClass = currentClass
            .filter(c => c.line_id !== a.id && c.line_id !== B.id)
            .concat([{ ...keptClass, line_id: a.id, reason: `${keptClass.reason} [collinear merge of ${a.id}+${B.id}]` }]);

          merges.push({ kept: a.id, removed: B.id });
          merged = true;
          break outer;
        }
      }
    }
  }

  return { lines: [...currentLines, ...edgeLines], classifications: currentClass, merges };
}

      // Dotted-line raster detection (deterministic) - see lib/takeoff/strokeStyle.ts
      // (moved to an early, evidence-based classifier that runs in Scan 2 before
      // topology/overlays are built; this route-local duty-cycle detector was retired).

// ── Connectivity validation ─────────────────────────────────────────────

function pointToSegmentDistance(p: V3Point, a: V3Point, b: V3Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return Math.sqrt((p.x - a.x) ** 2 + (p.y - a.y) ** 2);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.sqrt((p.x - projX) ** 2 + (p.y - projY) ** 2);
}

function validateConnectivity(
  lines: V3Line[],
  outlinePoints: V3Point[],
  tolerance = 10,
): { connected: V3Line[]; floating: V3Line[] } {
  const connected: V3Line[] = [];
  const floating: V3Line[] = [];

  const endpoints: Array<{ x: number; y: number; lineId: string; isStart: boolean }> = [];
  for (const line of lines) {
    endpoints.push({ x: line.start.x, y: line.start.y, lineId: line.id, isStart: true });
    endpoints.push({ x: line.end.x, y: line.end.y, lineId: line.id, isStart: false });
  }

  function pointNearOutline(p: V3Point): boolean {
    for (let i = 0; i < outlinePoints.length; i++) {
      const a = outlinePoints[i];
      const b = outlinePoints[(i + 1) % outlinePoints.length];
      if (pointToSegmentDistance(p, a, b) <= tolerance) return true;
    }
    return false;
  }

  function pointNearOtherEndpoint(p: V3Point, ownLineId: string, ownIsStart: boolean): boolean {
    for (const ep of endpoints) {
      if (ep.lineId === ownLineId && ep.isStart === ownIsStart) continue;
      if (Math.sqrt((ep.x - p.x) ** 2 + (ep.y - p.y) ** 2) <= tolerance) return true;
    }
    return false;
  }

  // T-junction awareness: an endpoint touching the BODY of another line counts
  // as connected (same topology definition the micro-cluster filter trusts).
  // Without this, a legitimate spur meeting the middle of a ridge is dropped
  // as "floating" before later passes can protect it.
  function pointNearOtherLineSegment(p: V3Point, ownLineId: string): boolean {
    for (const other of lines) {
      if (other.id === ownLineId) continue;
      if (pointToSegmentDistance(p, other.start, other.end) <= tolerance) return true;
    }
    return false;
  }

  for (const line of lines) {
    const startConnected = pointNearOutline(line.start) || pointNearOtherEndpoint(line.start, line.id, true) || pointNearOtherLineSegment(line.start, line.id);
    const endConnected = pointNearOutline(line.end) || pointNearOtherEndpoint(line.end, line.id, false) || pointNearOtherLineSegment(line.end, line.id);
    if (startConnected || endConnected) {
      connected.push(line);
    } else {
      floating.push(line);
    }
  }

  return { connected, floating };
}

// ── Convert classifications → AiScanResult components ───────────────────

function classificationsToComponents(
  lines: V3Line[],
  outlinePoints: V3Point[],
  classifications: V3Classification[],
): AiScanResult['components'] {
  const components = emptyComponents();
  const lineMap = new Map<string, V3Line>();
  for (const l of lines) lineMap.set(l.id, l);

  const edgeLines = outlineToEdgeLines(outlinePoints);
  for (const e of edgeLines) lineMap.set(e.id, e);

  for (const c of classifications) {
    const line = lineMap.get(c.line_id);
    if (!line) continue;

    const lineEntry: LineEntry = {
      points: [{ x: line.start.x, y: line.start.y }, { x: line.end.x, y: line.end.y }],
    };

    switch (c.type) {
      case 'ridge': components.ridges.push(lineEntry); break;
      case 'hip': components.hips.push(lineEntry); break;
      case 'valley': components.valleys.push(lineEntry); break;
      case 'broken_hip': components.broken_hips.push(lineEntry); break;
      case 'broken_barge': components.barges.push(lineEntry); break;
      case 'barge': components.barges.push(lineEntry); break;
      case 'spouting': components.spouting.push(lineEntry); break;
      case 'uncertain': components.uncertain.push(lineEntry); break;
    }
  }

  return components;
}

// ── Usage logging ───────────────────────────────────────────────────────

function logScanUsage(params: { companyId: string; quoteId: string; userId: string; pageId?: string | null; success: boolean; model: string; error?: string; tokens?: { promptTokens: number; completionTokens: number; totalTokens: number; reasoningTokens?: number | null } | null; durationMs?: number }) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  const client = createServiceClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  client.from('ai_scan_usage').insert({
    company_id: params.companyId, quote_id: params.quoteId, user_id: params.userId,
    page_id: params.pageId ?? null, success: params.success, model: params.model, error: params.error,
    prompt_tokens: params.tokens?.promptTokens ?? null,
    completion_tokens: params.tokens?.completionTokens ?? null,
    total_tokens: params.tokens?.totalTokens ?? null,
    duration_ms: params.durationMs ?? null,
    reasoning_tokens: params.tokens?.reasoningTokens ?? null,
  }).then(() => {}, (err) => console.warn('[ai-scan-v3] usage log failed:', err.message));
}

// ── Route handler ───────────────────────────────────────────────────────

async function handleScanPost(req: NextRequest, customMetered = false) {
  const requestId = `v3_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const timer = makeTimer();
  timer.mark('auth_start');

  try {
    let profile;
    try {
      profile = await requireCompanyContext();
    } catch {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const supabase = await createSupabaseServerClient();
    if (await isDemoCompany(profile.company_id)) return servePreparedDemoScan(req, profile.company_id);

    if (process.env.AI_TAKEOFF_ENABLED !== 'true') {
      return NextResponse.json({ success: false, error: 'AI Takeoff is not enabled.' }, { status: 403 });
    }

    const body = await req.json() as Record<string, unknown>;
    const stage = typeof body.stage === 'string' ? body.stage : null;
    const quoteId = typeof body.quoteId === 'string' ? body.quoteId : null;
    const pageId = typeof body.pageId === 'string' ? body.pageId : null;
    const canvasDims = body.canvasDimensions as { width?: number; height?: number } | undefined;
    const canvasW = typeof canvasDims?.width === 'number' ? canvasDims.width : 800;
    const canvasH = typeof canvasDims?.height === 'number' ? canvasDims.height : 600;

    if (!quoteId) {
      return NextResponse.json({ success: false, error: 'Missing required field: quoteId.' }, { status: 400 });
    }

    const { data: quote, error: quoteError } = await supabase.from('quotes')
      .select('id, company_id').eq('id', quoteId).eq('company_id', profile.company_id).single();
    if (quoteError || !quote) {
      return NextResponse.json({ success: false, error: 'Quote not found.' }, { status: 404 });
    }
    if (isReservedPilotQuote(quoteId)) return NextResponse.json({success:false,error:PILOT_TAKEOFF_HOLD},{status:409});
    const { data: company } = await supabase.from('companies')
      .select('default_trade').eq('id', profile.company_id).single();
    if (company?.default_trade !== 'roofing') {
      return NextResponse.json({ success: false, error: 'AI Takeoff is available for roofing companies only.' }, { status: 403 });
    }

    timer.mark('auth_done');

    // Quality level from client (low / high). Default: low.
    const qualityLevel = typeof body.qualityLevel === 'string' && ['low', 'high'].includes(body.qualityLevel)
      ? body.qualityLevel
      : 'low';

    // Model per quality level: Simple roof uses GPT-6 Luna; Medium+ roof uses GPT-6.1 Sol.
    const MODEL_BY_QUALITY: Record<string, string> = {
      low: AI_MODELS.takeoffScanLow,
      high: AI_MODELS.takeoffScanHigh,
    };
    const model = MODEL_BY_QUALITY[qualityLevel] || AI_MODELS.takeoffScanDefault;

    const effortMap = { low: 'low', high: 'low' } as const;
    const userReasoningEffort = effortMap[qualityLevel as keyof typeof effortMap] || 'low';
    // Token limits: complex (high) tier gets bumped limits regardless of
    // reasoning effort - complex plans produce more lines and longer output.
    const tokenLimits = qualityLevel === 'high'
      ? { scan1: 8000, scan2: 12000, scan3: 12000 }
      : { scan1: 5000, scan2: 8000, scan3: 8000 };

    // ── AI Assist points quota ──────────────────────────────────────
    // Point cost per quality level: simple=2, medium+=10 (pointCost.ts).
    // Per-scan billing (owner 2026-10-04): the AREA scan (scan1) charges its
    // tier; the COMPONENT scan charges the tier chosen for it when it starts
    // (scan2). Scan3 is the tail of the component pass - no deduction.
    // Canonical point costs (2/10) - shared constant, keep in sync with
    // pointCost.ts and the SQL queue path (see parity checklist).
    const pointsToSpend = getAiScanPointCost(qualityLevel);

    // Legacy AI-points quota applies to legacy companies only (single
    // resolver decision, company-type.ts): custom_metered runs the purchased
    // scan path in the wrapper, admin-granted custom setups run unmetered
    // until the live-switch (2026-10-17 deferral), and the legacy points RPC
    // is not valid for ANY custom_setup company: it failed there with a 500
    // quota-verify error on main (2026-10-19 scan incident).
    const legacyQuotaCompany = !customMetered
      && (await resolveBillingType(profile.company_id)).kind === 'legacy';
    if (legacyQuotaCompany && (stage === 'scan1' || stage === 'scan2')) {
      const admin = createServiceClient<Database>(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { persistSession: false, autoRefreshToken: false } }
      );
      const { data: pointsResult, error: pointsError } = await admin
        .rpc('check_and_deduct_ai_points', {
          p_company_id: profile.company_id,
          p_points_to_spend: pointsToSpend,
        });

      if (pointsError) {
        console.error('[ai-scan-v3] points check error:', pointsError);
        return NextResponse.json(
          { success: false, error: 'Failed to verify AI Assist quota. Please try again.' },
          { status: 500 }
        );
      }

      const resultRows = pointsResult as { allowed: boolean; remaining: number; point_limit: number | null; error: string | null }[] | null;
      const result = resultRows?.[0] ?? null;
      if (!result?.allowed) {
        return NextResponse.json(
          {
            success: false,
            error: result?.error || 'AI Assist points limit reached.',
            pointsExhausted: true,
            pointsRemaining: result?.remaining ?? 0,
            pointsLimit: result?.point_limit ?? null,
          },
          { status: 402 }
        );
      }
    }
    const usage = (success: boolean, error?: string, tokens?: { promptTokens: number; completionTokens: number; totalTokens: number; reasoningTokens?: number | null } | null) => logScanUsage({
      companyId: profile.company_id, quoteId, userId: profile.id,
      pageId, success, model, error: error ? `${stage}: ${error}` : undefined, tokens,
      durationMs: timer.summary().total,
    });

    // ══════════════════════════════════════════════════════════════════
    // SCAN 1: OUTLINE ONLY
    // ══════════════════════════════════════════════════════════════════
    if (stage === 'scan1') {
      const base64Image = typeof body.image === 'string' ? body.image : null;
      if (!base64Image) {
        return NextResponse.json({ success: false, error: 'Missing required field: image.' }, { status: 400 });
      }

      timer.mark('image_decode_start');
      const rawBuffer = Buffer.from(base64Image.replace(/^data:[^;]+;base64,/, ''), 'base64');
      const processedBuffer = await preprocessImage(rawBuffer);
      const meta = await sharp(processedBuffer).metadata();
      const imgW = meta.width ?? 800;
      const imgH = meta.height ?? 600;
      timer.mark('image_decode_done');

      if (imgW < 200 || imgH < 200) {
        return NextResponse.json({ success: false, error: 'Image is too small for analysis.' }, { status: 400 });
      }

      timer.mark('scan1_call_start');
      const originalDataUrl = `data:image/png;base64,${processedBuffer.toString('base64')}`;

      let result;
      try {
        result = await callVisionModel(
          buildV3OutlinePrompt(imgW, imgH),
          [
            { dataUrl: originalDataUrl, label: 'IMAGE 1: ORIGINAL PLAN (the raw architectural roof plan)' },
          ],
          V3_SCAN1_SCHEMA,
          model,
          { reasoningEffort: userReasoningEffort, maxCompletionTokens: tokenLimits.scan1 },
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        usage(false, message);
        return NextResponse.json({ success: false, error: `Outline detection failed: ${message}` }, { status: 502 });
      }
      timer.mark('scan1_call_done');

      console.log(`[ai-scan-v3:${requestId}] scan1: responseId=${result.responseId} usage=`, result.usage);

      const raw = result.parsed as Record<string, unknown>;
      const roofAreasRaw = (Array.isArray(raw.roof_areas) ? raw.roof_areas : [])
        .filter((a): a is Record<string, unknown> => typeof a === 'object' && a !== null)
        .map((a, idx) => {
          const points = (Array.isArray(a.points) ? a.points : [])
            .filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null)
            .map(p => ({
              x: typeof p.x === 'number' ? Math.round(p.x) : 0,
              y: typeof p.y === 'number' ? Math.round(p.y) : 0,
            }));
          return {
            name: typeof a.name === 'string' ? a.name : `Area ${idx + 1}`,
            points,
            pitch_degrees: typeof a.pitch_degrees === 'number' ? a.pitch_degrees : null,
          };
        });

      // Validate polygon
      const polygonRaw = roofAreasRaw[0]?.points ?? [];
      const validation = validatePolygon(polygonRaw, imgW, imgH);

      if (!validation.valid || validation.cleanedPoints.length < 4) {
        usage(false, `Scan 1 polygon invalid: ${validation.errors.join('; ')}`);
        return NextResponse.json({ success: false, error: 'AI could not detect a valid roof outline.' }, { status: 422 });
      }

      const finalPolygon = validation.cleanedPoints;
      const notes = Array.isArray(raw.notes) ? raw.notes.filter((n): n is string => typeof n === 'string') : [];
      console.log(`[ai-scan-v3:${requestId}] scan1: ${finalPolygon.length} vertices after validation`);

      const roofAreaName = roofAreasRaw[0]?.name ?? 'Area 1';
      const pitchDegrees = roofAreasRaw[0]?.pitch_degrees ?? null;

      const scaleX = canvasW / imgW;
      const scaleY = canvasH / imgH;
      const roofAreasCanvas = [{
        name: roofAreaName,
        points: finalPolygon.map(p => scalePoint(p, scaleX, scaleY)),
        pitch_degrees: pitchDegrees,
      }];

      if (pageId) {
        const scan1Data = {
          roof_areas: roofAreasCanvas,
          analysisDimensions: { width: imgW, height: imgH },
          canvasDimensions: { width: canvasW, height: canvasH },
          notes,
        };
        await supabase.from('takeoff_pages')
          .update({ ai_scan_result: JSON.parse(JSON.stringify(scan1Data)) })
          .eq('id', pageId).eq('quote_id', quoteId);
      }

      usage(true, undefined, result.usage);
      logRequest({
        requestId, stage: 'scan1_complete', timer, quality: userReasoningEffort, tokens: tokenLimits,
        extra: { areas: roofAreasCanvas.length, vertices: roofAreasCanvas[0]?.points.length ?? 0, modelUsage: result.usage },
      });

      // Debug: save scan images to storage for inspection
      const scan1OutlineOverlayBuf = await renderOutlineOverlay(processedBuffer, finalPolygon, imgW, imgH);
      const scan1DebugUrls: Record<string, string> = {};
      const s1Original = await saveDebugImage(processedBuffer, quoteId, 'scan1-original');
      const s1Outline = await saveDebugImage(scan1OutlineOverlayBuf, quoteId, 'scan1-outline-overlay');
      if (s1Original) scan1DebugUrls.original = s1Original;
      if (s1Outline) scan1DebugUrls.outlineOverlay = s1Outline;

      return NextResponse.json({
        success: true,
        stage: 'scan1',
        data: { roof_areas: roofAreasCanvas, notes },
        analysisDimensions: { width: imgW, height: imgH },
        canvasDimensions: { width: canvasW, height: canvasH },
        summary: { areas: roofAreasCanvas.length, vertices: roofAreasCanvas[0]?.points.length ?? 0, notes },
        debugImages: scan1DebugUrls,
      });
    }

    // ══════════════════════════════════════════════════════════════════
    // SCAN 2: INTERNAL LINE DETECTION
    // ══════════════════════════════════════════════════════════════════
    if (stage === 'scan2') {
      const base64Image = typeof body.image === 'string' ? body.image : null;
      const outlinePointsCanvas = body.outlinePoints as V3Point[] | undefined;
      const analysisDims = body.analysisDimensions as { width: number; height: number } | undefined;

      if (!base64Image || !outlinePointsCanvas || !analysisDims) {
        return NextResponse.json({ success: false, error: 'Missing image, outlinePoints, or analysisDimensions.' }, { status: 400 });
      }

      timer.mark('image_decode_start');
      const rawBuffer = Buffer.from(base64Image.replace(/^data:[^;]+;base64,/, ''), 'base64');
      const processedBuffer = await preprocessImage(rawBuffer);
      const meta = await sharp(processedBuffer).metadata();
      const imgW = meta.width ?? analysisDims.width;
      const imgH = meta.height ?? analysisDims.height;
      timer.mark('image_decode_done');

      const scaleX = imgW / canvasW;
      const scaleY = imgH / canvasH;
      const outlinePoints: V3Point[] = outlinePointsCanvas.map(p => ({
        x: Math.round(p.x * scaleX),
        y: Math.round(p.y * scaleY),
      }));

      // Calibration-aware tolerances (owner rule 2026-10-02): fixed pixel
      // limits are replaced by real-world 150mm distances derived from the
      // user's own calibration when available; legacy pixel behaviour is the
      // fallback so uncalibrated scans are neither blocked nor loosened.
      const pxPerMmCanvas2 = typeof body.pxPerMm === 'number' && Number.isFinite(body.pxPerMm) ? body.pxPerMm : null;
      const tolerances2 = computeScanTolerances(pxPerMmToImageSpace(pxPerMmCanvas2, imgW, canvasW), roofDiagonalPx(outlinePoints));
      console.log(`[ai-scan-v3:${requestId}] scan2 tolerances: ${tolerances2.legacy ? 'legacy px (no calibration supplied)' : `calibration snap=${Math.round(tolerances2.snap)}px (150mm)`}`);

      const outlineOverlayBuffer = await renderOutlineOverlay(processedBuffer, outlinePoints, imgW, imgH);
      timer.mark('overlay_done');

      timer.mark('scan2_call_start');
      const originalDataUrl = `data:image/png;base64,${processedBuffer.toString('base64')}`;
      const overlayDataUrl = `data:image/png;base64,${outlineOverlayBuffer.toString('base64')}`;

      let result;
      try {
        result = await callVisionModel(
          buildV3LineDetectionPrompt({ width: imgW, height: imgH, outlinePoints }),
          [
            { dataUrl: overlayDataUrl, label: 'IMAGE 1: OUTLINE OVERLAY (original plan with confirmed roof outline drawn as a thick blue line)' },
            { dataUrl: originalDataUrl, label: 'IMAGE 2: ORIGINAL PLAN (for context)' },
          ],
          V3_SCAN2_SCHEMA,
          model,
          { reasoningEffort: userReasoningEffort, maxCompletionTokens: tokenLimits.scan2 },
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        usage(false, message);
        return NextResponse.json({ success: false, error: `Line detection failed: ${message}` }, { status: 502 });
      }
      timer.mark('scan2_call_done');

      console.log(`[ai-scan-v3:${requestId}] scan2: responseId=${result.responseId} usage=`, result.usage);

      const raw = result.parsed as Record<string, unknown>;
      const rawLines = (Array.isArray(raw.lines) ? raw.lines : [])
        .filter((l): l is Record<string, unknown> => typeof l === 'object' && l !== null)
        .map((l, idx) => {
          const start = l.start as Record<string, unknown> | undefined;
          const end = l.end as Record<string, unknown> | undefined;
          return {
            id: `L${idx + 1}`,
            start: { x: typeof start?.x === 'number' ? Math.round(start.x) : 0, y: typeof start?.y === 'number' ? Math.round(start.y) : 0 },
            end: { x: typeof end?.x === 'number' ? Math.round(end.x) : 0, y: typeof end?.y === 'number' ? Math.round(end.y) : 0 },
            confidence: 0.5,
          } as V3Line;
        })
        .filter(l => {
          const len = Math.sqrt((l.end.x - l.start.x) ** 2 + (l.end.y - l.start.y) ** 2);
          return len >= 5 && l.start.x >= 0 && l.start.x < imgW && l.start.y >= 0 && l.start.y < imgH
            && l.end.x >= 0 && l.end.x < imgW && l.end.y >= 0 && l.end.y < imgH;
        });

      const notes = Array.isArray(raw.notes) ? raw.notes.filter((n): n is string => typeof n === 'string') : [];

      timer.mark('postprocess_start');
      // ── Early stroke-style classification (BEFORE angle snap / connectivity / overlays) ──
      // Dotted/dashed plan lines are never roof components. Remove high-confidence
      // dashed candidates here so they cannot create phantom junctions, split real
      // components, or be redrawn as solid orange lines in the Scan 3 overlays.
      // Borderline strokes stay as 'ambiguous' for review downstream.
      const strokeMap = await classifyCandidateStrokeStyles(processedBuffer, rawLines);
      const dashedRawIds = new Set([...strokeMap.entries()].filter(([, e]) => e.style === 'dashed').map(([id]) => id));
      const ambiguousStrokeCount = [...strokeMap.values()].filter(e => e.style === 'ambiguous').length;
      if (dashedRawIds.size > 0) {
        console.log(`[ai-scan-v3:${requestId}] scan2 stroke-style: removed ${dashedRawIds.size} dashed candidate(s): ${[...dashedRawIds].map(id => {
          const e = strokeMap.get(id);
          return `${id}(duty=${e?.dutyCycle ?? '?'},gaps=${e?.gapRuns ?? '?'})`;
        }).join(', ')}`);
      }
      const strokeFilteredLines = rawLines.filter(l => !dashedRawIds.has(l.id));

      const { valid: angleValidLines, rejected: angleRejectedLines } = filterAngleValid(strokeFilteredLines);
      const { connected: connectedLines, floating: floatingLines } = validateConnectivity(angleValidLines, outlinePoints, tolerances2.connectivity);

      // ── Pre-Scan-3 artificial split healing (classification-independent) ──
      // After dashed removal, merge collinear fragments that meet where no other
      // retained line terminates, so Scan 3 sees repaired continuous candidates.
      const healResult = mergeArtificialCollinearSplits(connectedLines, outlinePoints);
      if (healResult.merges.length > 0) {
        console.log(`[ai-scan-v3:${requestId}] scan2 pre-heal: ${healResult.merges.length} collinear merge(s): ${healResult.merges.map(m => `${m.removed}->${m.kept}`).join(', ')}`);
      }

      // ── Island micro-cluster removal ──
      // Short fragments the model traces around dashed rectangular plan features
      // (annotation boxes, symbols) form closed loops or isolated clusters that
      // never join the real roof network - remove them before Scan 3.
      const clusterResult = removeIslandMicroClusters(healResult.lines, outlinePoints);
      if (clusterResult.removed.length > 0) {
        for (const rec of clusterResult.removed) {
          console.log(`[ai-scan-v3:${requestId}] scan2 micro-cluster: removed ${rec.removedIds.join(',')} (${rec.reason})`);
        }
      }
      const scan2aLines: V3Line[] = clusterResult.lines.map((l, i) => ({ ...l, id: `L${i + 1}` }));
      const finalLines: V3Line[] = scan2aLines;
      // Owner rule: no silent losses. Angle-rejected and floating candidates
      // are carried to Scan 3 as review lines instead of disappearing - they
      // feed the corner completeness pass or surface as pink review lines.
      const reviewLines: V3Line[] = [...angleRejectedLines, ...floatingLines]
        .filter(l => {
          const len = Math.hypot(l.end.x - l.start.x, l.end.y - l.start.y);
          return len >= 5;
        })
        .map((l, i) => ({ id: `R${i + 1}`, start: l.start, end: l.end, confidence: l.confidence }));
      timer.mark('postprocess_done');

      console.log(`[ai-scan-v3:${requestId}] scan2 postprocess: raw=${rawLines.length} dashedRemoved=${dashedRawIds.size} ambiguous=${ambiguousStrokeCount} angleValid=${angleValidLines.length} connected=${connectedLines.length} preHealed=${healResult.merges.length} rejected(angle)=${angleRejectedLines.length} floating=${floatingLines.length} reviewLines=${reviewLines.length}`);

      const canvasScaleX = canvasW / imgW;
      const canvasScaleY = canvasH / imgH;
      const linesCanvas = finalLines.map(l => ({
        ...l,
        start: scalePoint(l.start, canvasScaleX, canvasScaleY),
        end: scalePoint(l.end, canvasScaleX, canvasScaleY),
      }));
      const reviewLinesCanvas = reviewLines.map(l => ({
        ...l,
        start: scalePoint(l.start, canvasScaleX, canvasScaleY),
        end: scalePoint(l.end, canvasScaleX, canvasScaleY),
      }));
      const outlineCanvas = outlinePoints.map(p => scalePoint(p, canvasScaleX, canvasScaleY));

      if (pageId) {
        const scan2Data = {
          roof_areas: [{ name: 'Area 1', points: outlineCanvas, pitch_degrees: null }],
          lines: linesCanvas,
          review_lines: reviewLinesCanvas,
          analysisDimensions: { width: imgW, height: imgH },
          canvasDimensions: { width: canvasW, height: canvasH },
          notes,
          stats: { rawLines: rawLines.length, dashedRemoved: dashedRawIds.size, ambiguousStrokes: ambiguousStrokeCount, preHealedMerges: healResult.merges.length, angleValid: angleValidLines.length, connected: connectedLines.length, angleRejected: angleRejectedLines.length, floating: floatingLines.length, reviewLines: reviewLines.length },
        };
        await supabase.from('takeoff_pages')
          .update({ ai_scan_result: JSON.parse(JSON.stringify(scan2Data)) })
          .eq('id', pageId).eq('quote_id', quoteId);
      }

      usage(true, undefined, result.usage);
      logRequest({
        requestId, stage: 'scan2_complete', timer, quality: userReasoningEffort, tokens: tokenLimits,
        extra: { rawLines: rawLines.length, finalLines: finalLines.length, angleRejected: angleRejectedLines.length, floating: floatingLines.length, modelUsage: result.usage },
      });

      // Debug: save scan images to storage for inspection
      const scan2DebugUrls: Record<string, string> = {};
      try {
        const auditOverlayBuf = await renderScan2AuditOverlay(processedBuffer, outlinePoints, finalLines, imgW, imgH);
        const s2Audit = await saveDebugImage(auditOverlayBuf, quoteId, 'scan2-audit-overlay');
        if (s2Audit) scan2DebugUrls.scan2AuditOverlay = s2Audit;
      } catch (debugErr) {
        console.warn(`[ai-scan-v3:${requestId}] debug image render failed:`, debugErr);
      }

      return NextResponse.json({
        success: true,
        stage: 'scan2',
        data: { lines: linesCanvas, reviewLines: reviewLinesCanvas, outlinePoints: outlineCanvas, notes },
        analysisDimensions: { width: imgW, height: imgH },
        canvasDimensions: { width: canvasW, height: canvasH },
        summary: { rawLines: rawLines.length, finalLines: finalLines.length, dashedRemoved: dashedRawIds.size, preHealedMerges: healResult.merges.length, angleRejected: angleRejectedLines.length, floating: floatingLines.length, reviewLines: reviewLines.length, notes },
        debugImages: scan2DebugUrls,
      });
    }

    // ══════════════════════════════════════════════════════════════════
    // SCAN 3: CLASSIFICATION ONLY
    // ══════════════════════════════════════════════════════════════════
    if (stage === 'scan3') {
      const base64Image = typeof body.image === 'string' ? body.image : null;
      const outlinePointsCanvas = body.outlinePoints as V3Point[] | undefined;
      const linesCanvas = body.lines as V3Line[] | undefined;
      const analysisDims = body.analysisDimensions as { width: number; height: number } | undefined;

      if (!base64Image || !outlinePointsCanvas || !linesCanvas || !analysisDims) {
        return NextResponse.json({ success: false, error: 'Missing image, outlinePoints, lines, or analysisDimensions.' }, { status: 400 });
      }

      timer.mark('image_decode_start');
      const rawBuffer = Buffer.from(base64Image.replace(/^data:[^;]+;base64,/, ''), 'base64');
      const processedBuffer = await preprocessImage(rawBuffer);
      const meta = await sharp(processedBuffer).metadata();
      const imgW = meta.width ?? analysisDims.width;
      const imgH = meta.height ?? analysisDims.height;
      timer.mark('image_decode_done');

      const scaleX = imgW / canvasW;
      const scaleY = imgH / canvasH;
      const outlinePoints: V3Point[] = outlinePointsCanvas.map(p => ({
        x: Math.round(p.x * scaleX), y: Math.round(p.y * scaleY),
      }));
      let lines: V3Line[] = linesCanvas.map(l => ({
        id: l.id,
        start: { x: Math.round(l.start.x * scaleX), y: Math.round(l.start.y * scaleY) },
        end: { x: Math.round(l.end.x * scaleX), y: Math.round(l.end.y * scaleY) },
        confidence: l.confidence,
      }));

      // Calibration-aware tolerances + review lines from Scan 2 (owner rule:
      // no silent losses - angle-rejected and floating candidates feed the
      // corner completeness pass or surface as pink review lines).
      const pxPerMmCanvas3 = typeof body.pxPerMm === 'number' && Number.isFinite(body.pxPerMm) ? body.pxPerMm : null;
      const tolerances3 = computeScanTolerances(pxPerMmToImageSpace(pxPerMmCanvas3, imgW, canvasW), roofDiagonalPx(outlinePoints));
      const reviewLines: V3Line[] = (Array.isArray(body.reviewLines) ? body.reviewLines : [])
        .filter((l): l is V3Line => !!l && typeof l === 'object' && !!l.start && !!l.end)
        .map(l => ({
          id: typeof l.id === 'string' && l.id ? l.id : `R${Math.random().toString(36).slice(2, 6)}`,
          start: { x: Math.round(l.start.x * scaleX), y: Math.round(l.start.y * scaleY) },
          end: { x: Math.round(l.end.x * scaleX), y: Math.round(l.end.y * scaleY) },
          confidence: typeof l.confidence === 'number' ? l.confidence : 0.5,
        }));
      console.log(`[ai-scan-v3:${requestId}] scan3 tolerances: ${tolerances3.legacy ? 'legacy px (no calibration supplied)' : `calibration snap=${Math.round(tolerances3.snap)}px (150mm)`}; reviewLines=${reviewLines.length}`);

      const edgeLines = outlineToEdgeLines(outlinePoints);
      const allLines = [...lines, ...edgeLines];

      // ── Backend vertex classification + endpoint matching ──
      // Classify outline vertices as convex/concave/collinear deterministically.
      // Match internal line endpoints to outline vertices within tolerance.
      // This data is passed to Scan 3 as authoritative metadata.
      let vertexMetadata: Array<{ id: string; index: number; x: number; y: number; cornerType: string }> = [];
      let augmentedLines: AugmentedLine[] = [];
      try {
        const classifiedVertices = classifyOutlineVertices(outlinePoints);
        vertexMetadata = classifiedVertices.map(v => ({
          id: v.id, index: v.index, x: v.x, y: v.y, cornerType: v.cornerType,
        }));
        // Only match internal lines (not edge lines) - edges ARE the outline
        augmentedLines = matchEndpointsToVertices(allLines, classifiedVertices, tolerances3.snap);
        console.log(`[ai-scan-v3:${requestId}] scan3: vertex classification: ${classifiedVertices.length} vertices (${classifiedVertices.filter(v => v.cornerType === 'convex').length} convex, ${classifiedVertices.filter(v => v.cornerType === 'concave').length} concave, ${classifiedVertices.filter(v => v.cornerType === 'collinear').length} collinear)`);
      } catch (vertexError) {
        console.warn(`[ai-scan-v3:${requestId}] scan3: vertex classification failed:`, vertexError instanceof Error ? vertexError.message : vertexError);
      }

      timer.mark('overlay_start');
      const annotatedBuffer = await renderLineOverlay(processedBuffer, outlinePoints, lines, imgW, imgH);
      const cleanBuffer = await renderCleanOverlay(outlinePoints, lines, imgW, imgH);
      timer.mark('overlay_done');

      timer.mark('scan3_call_start');
      const annotatedDataUrl = `data:image/png;base64,${annotatedBuffer.toString('base64')}`;
      const cleanDataUrl = `data:image/png;base64,${cleanBuffer.toString('base64')}`;
      const originalDataUrl = `data:image/png;base64,${processedBuffer.toString('base64')}`;

      let result;
      try {
        result = await callVisionModel(
          buildV3ClassificationPrompt({ outlinePoints, lines: allLines, vertexMetadata, augmentedLines }),
          [
            { dataUrl: annotatedDataUrl, label: 'IMAGE 1: ANNOTATED ORIGINAL (original plan with outline and labeled lines)' },
            { dataUrl: cleanDataUrl, label: 'IMAGE 2: CLEAN OVERLAY (outline + labeled lines only, no plan)' },
            { dataUrl: originalDataUrl, label: 'IMAGE 3: ORIGINAL PLAN (for reference)' },
          ],
          V3_SCAN3_SCHEMA,
          model,
          { reasoningEffort: userReasoningEffort, maxCompletionTokens: tokenLimits.scan3 },
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        usage(false, message);
        return NextResponse.json({ success: false, error: `Classification failed: ${message}` }, { status: 502 });
      }
      timer.mark('scan3_call_done');

      console.log(`[ai-scan-v3:${requestId}] scan3: responseId=${result.responseId} usage=`, result.usage);

      const raw = result.parsed as Record<string, unknown>;
      const classifications = (Array.isArray(raw.classifications) ? raw.classifications : [])
        .filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null)
        .map(c => ({
          line_id: typeof c.line_id === 'string' ? c.line_id : '',
          type: (['ridge', 'hip', 'valley', 'barge', 'spouting', 'broken_hip', 'broken_barge', 'uncertain'].includes(c.type as string) ? c.type : 'uncertain') as V3Classification['type'],
          confidence: typeof c.confidence === 'number' ? c.confidence : 0.5,
          reason: typeof c.reason === 'string' ? c.reason : '',
        }))
        .filter(c => c.line_id);

      // ── Backend hip/valley enforcement ──
      // Using authoritative vertex data, correct any hip ↔ valley misclassifications.
      // Conservative: only touches hip/valley. All other types left untouched.
      let enforcementCorrections: Array<{ line_id: string; from: string; to: string; reason: string }> = [];
      let finalClassifications = classifications;
      if (augmentedLines.length > 0 && vertexMetadata.length > 0) {
        const enforcement = enforceHipValleyVertexRule(classifications, augmentedLines);
        finalClassifications = enforcement.classifications as typeof classifications;
        enforcementCorrections = enforcement.corrections;
        if (enforcementCorrections.length > 0) {
          console.log(`[ai-scan-v3:${requestId}] scan3: enforcement corrections: ${enforcementCorrections.length}`);
          for (const cor of enforcementCorrections) {
            console.log(`[ai-scan-v3:${requestId}]   ${cor.line_id}: ${cor.from} → ${cor.to} (${cor.reason})`);
          }
        }
        // Angle gate: hips/valleys must run ~45 deg to the corner edges.
        // Demotes non-diagonal hips/valleys to uncertain (never relabels).
        try {
          const classified = classifyOutlineVertices(outlinePoints);
          const angleGate = enforceHipValleyAngleRule(finalClassifications, augmentedLines, classified);
          finalClassifications = angleGate.classifications as typeof classifications;
          if (angleGate.corrections.length > 0) {
            console.log(`[ai-scan-v3:${requestId}] scan3: angle gate corrections: ${angleGate.corrections.length}`);
            for (const cor of angleGate.corrections) {
              console.log(`[ai-scan-v3:${requestId}]   ${cor.line_id}: ${cor.from} → ${cor.to} (${cor.reason})`);
            }
            enforcementCorrections.push(...angleGate.corrections);
          }
        } catch (angleErr) {
          console.warn(`[ai-scan-v3:${requestId}] angle gate skipped:`, angleErr instanceof Error ? angleErr.message : angleErr);
        }
      }

      // Floating-line safety net: lines whose endpoints touch neither the
      // outline nor another line endpoint are forced to uncertain (shown to
      // the user for manual review) instead of being trusted or silently lost.
      const { floating: scan3Floating } = validateConnectivity(allLines, outlinePoints);
      if (scan3Floating.length > 0) {
        const floatingIds = new Set(scan3Floating.map(l => l.id));
        finalClassifications = finalClassifications.map(c =>
          floatingIds.has(c.line_id) && c.type !== 'uncertain'
            ? { ...c, type: 'uncertain' as const, reason: `Backend: line is not connected to the roof network - marked uncertain for manual review` }
            : c
        );
        console.log(`[ai-scan-v3:${requestId}] scan3: forced uncertain on ${scan3Floating.length} floating line(s)`);
      }

      // Dotted-line raster filter: sample pixels along each line; a low
      // ink duty-cycle with repeated gaps = dotted plan line = never a
      // component. Drop entirely before merging, so phantom dotted junctions
      // disappear first.
      // Stroke-style raster safety net (same classifier as Scan 2): any line that
      // arrives here still raster-proven DASHED is dropped regardless of its
      // semantic classification - dotted plan lines are never components. Most
      // dashed candidates were already removed in Scan 2; this catches lines that
      // survived the client round-trip. Conflicts are logged for the benchmark.
      const strokeMap3 = await classifyCandidateStrokeStyles(processedBuffer, lines);
      const dashedIds = new Set([...strokeMap3.entries()].filter(([, e]) => e.style === 'dashed').map(([id]) => id));
      // Near-empty ambiguous traces (ultra-fine dotted styles the classifier cannot
      // confirm as dashed) must never be trusted as real components - demote any
      // confident classification to uncertain for manual review instead of deleting.
      const nearEmptyIds = new Set([...strokeMap3.entries()]
        .filter(([, e]) => e.style === 'ambiguous' && e.dutyCycle <= NEAR_EMPTY_DUTY_CYCLE)
        .map(([id]) => id));
      if (nearEmptyIds.size > 0) {
        console.log(`[ai-scan-v3:${requestId}] scan3: demoted ${nearEmptyIds.size} near-empty stroke(s) to uncertain: ${[...nearEmptyIds].join(', ')}`);
        finalClassifications = finalClassifications.map(c =>
          nearEmptyIds.has(c.line_id) && c.type !== 'uncertain'
            ? { ...c, type: 'uncertain' as const, reason: `Backend: stroke shows almost no ink (duty<=${NEAR_EMPTY_DUTY_CYCLE}) - likely fine dotted plan line, marked uncertain for review` }
            : c
        );
      }
      if (dashedIds.size > 0) {
        for (const id of dashedIds) {
          const cls = finalClassifications.find(c => c.line_id === id);
          if (cls && cls.type !== 'uncertain') {
            const e = strokeMap3.get(id);
            console.warn(`[ai-scan-v3:${requestId}] scan3: raster-dashed line ${id} (duty=${e?.dutyCycle},gaps=${e?.gapRuns}) classified '${cls.type}' - dropping anyway (dashed strokes are never components)`);
          }
        }
        console.log(`[ai-scan-v3:${requestId}] scan3: dropped ${dashedIds.size} dashed line(s): ${[...dashedIds].join(', ')}`);
        lines = lines.filter(l => !dashedIds.has(l.id));
        finalClassifications = finalClassifications.filter(c => !dashedIds.has(c.line_id));
      }

      // ── Isolated closed-loop demotion (annotation-box suspicion) ──
      // Solid borders of plan annotation features (skylight/solar symbols)
      // traced as long lines would otherwise be classified as ridges. A
      // closed loop with no junction to the wider roof network is not real
      // roof geometry: demote to uncertain (pink, deletable) - never trust,
      // never delete silently.
      const loopDemotions = findIsolatedClosedLoopLineIds(lines);
      for (const rec of loopDemotions.records) {
        console.log(`[ai-scan-v3:${requestId}] scan3: annotation-box loop demoted (${rec.lineIds.join(',')}): ${rec.reason}`);
      }
      if (loopDemotions.ids.size > 0) {
        finalClassifications = finalClassifications.map(c =>
          loopDemotions.ids.has(c.line_id) && c.type !== 'uncertain'
            ? { ...c, type: 'uncertain' as const, reason: 'Backend: part of an isolated closed loop with no junction to the roof network - likely a traced annotation box, marked uncertain for review' }
            : c
        );
      }

      // Collinear split merge: undo artificial junctions (typically created
      // by dotted plan lines Scan 2 treated as breaks). A valley split into
      // valley + hip at a phantom junction is merged back into one component.
      const mergeResult = mergeCollinearSplitLines(lines, outlinePoints, finalClassifications);
      if (mergeResult.merges.length > 0) {
        console.log(`[ai-scan-v3:${requestId}] scan3: collinear merges: ${mergeResult.merges.length}`);
        for (const m of mergeResult.merges) {
          console.log(`[ai-scan-v3:${requestId}]   merged ${m.removed} into ${m.kept}`);
        }
        lines = mergeResult.lines;
        finalClassifications = mergeResult.classifications as typeof finalClassifications;
      }

      // ── Near-pair review rule (owner rule, calibration-based 150mm) ──
      // Two parallel-ish internal lines closer than the calibration distance
      // at any point are surfaced for review instead of being trusted; a hip
      // next to a valley further apart than 150mm keeps its classification.
      const classificationByLineId = new Map(finalClassifications.map(c => [c.line_id, { type: c.type }]));
      if (tolerances3.nearPair !== null) {
        const nearPair = nearPairReviewRule({ lines, classificationByLineId, nearPairTolerance: tolerances3.nearPair });
        if (nearPair.reviewIds.size > 0) {
          console.log(`[ai-scan-v3:${requestId}] scan3 near-pair review: ${[...nearPair.reviewIds].join(', ')}`);
          finalClassifications = finalClassifications.map(c =>
            nearPair.reviewIds.has(c.line_id) && c.type !== 'uncertain'
              ? { ...c, type: 'uncertain' as const, reason: nearPair.reasons.get(c.line_id) ?? c.reason }
              : c);
        }
      }

      // ── Corner completeness pass (owner hard rule 2026-10-02) ──
      // Every concave corner (and qualifying convex spouting corners) must
      // have a line: promote review candidates that reconnect to the network
      // (valley/hip), surface others as pink review lines, and mark corners
      // with no candidate at all (pink circle markers).
      const edgeLineById = new Map(edgeLines.map(e => [e.id, { start: e.start, end: e.end, type: classificationByLineId.get(e.id)?.type ?? '' }]));
      const corner = cornerCompletenessPass({
        outlinePoints, lines, classificationByLineId, edgeLineById,
        reviewLines, snapTolerance: tolerances3.snap,
      });
      if (corner.promoted.length || corner.reviewSurfaced.length || corner.cornerMarkers.length) {
        console.log(`[ai-scan-v3:${requestId}] scan3 corner completeness: promoted=${corner.promoted.length} surfaced=${corner.reviewSurfaced.length} markers=${corner.cornerMarkers.length}`);
      }
      for (const p of corner.promoted) {
        lines.push(p.line);
        finalClassifications.push({ line_id: p.line.id, type: p.type, confidence: 0.6, reason: p.reason });
      }
      const surfacedReviewIds = new Set(corner.reviewSurfaced.map(s => s.line.id));

      // AI output is a proposal, not a complete roof. Recover obvious
      // missing boundaries from the approved outline and retained network.
      const topology = topologyCompletionPass({
        outlinePoints,
        lines,
        cornerMarkers: corner.cornerMarkers,
        snapTolerance: tolerances3.snap,
      });
      if (topology.promoted.length || topology.reviewCandidates.length) {
        console.log(`[ai-scan-v3:${requestId}] topology completion: auto=${topology.promoted.length} review=${topology.reviewCandidates.length} origins=${topology.stats.origins} candidates=${topology.stats.candidates}`);
      }
      for (const p of topology.promoted) {
        lines.push(p.line);
        finalClassifications.push({ line_id: p.line.id, type: p.type, confidence: p.score, reason: p.reason });
      }
      const topologyCornerKeys = new Set([
        ...topology.promoted.map(p => `${Math.round(p.line.start.x)},${Math.round(p.line.start.y)}`),
        ...topology.reviewCandidates.map(p => `${Math.round(p.line.start.x)},${Math.round(p.line.start.y)}`),
      ]);
      const remainingCornerMarkers = corner.cornerMarkers.filter(m =>
        !topologyCornerKeys.has(`${Math.round(m.x)},${Math.round(m.y)}`));

      const notes = Array.isArray(raw.notes) ? raw.notes.filter((n): n is string => typeof n === 'string') : [];

      // Build AiScanResult
      const components = classificationsToComponents(lines, outlinePoints, finalClassifications);
      // Deterministic recovery candidates remain visible as pink uncertain
      // lines and use the existing assign/delete review UX.
      for (const candidate of topology.reviewCandidates) {
        components.uncertain.push({ points: [{ x: candidate.line.start.x, y: candidate.line.start.y }, { x: candidate.line.end.x, y: candidate.line.end.y }] });
      }
      // No silent losses: corner-surfaced review lines anchor their corner;
      // any remaining unconsumed review lines surface as plain uncertain.
      for (const s of corner.reviewSurfaced) {
        components.uncertain.push({ points: [{ x: s.line.start.x, y: s.line.start.y }, { x: s.line.end.x, y: s.line.end.y }] });
      }
      for (const rl of reviewLines) {
        if (surfacedReviewIds.has(rl.id)) continue;
        if (corner.promoted.some(p => p.line.id === rl.id)) continue;
        components.uncertain.push({ points: [{ x: rl.start.x, y: rl.start.y }, { x: rl.end.x, y: rl.end.y }] });
      }

      const aiResult: AiScanResult = {
        scale: { detected: false, ratio: null, dimension_line: null },
        pitch: { detected: false, global_degrees: null },
        roof_areas: [{ name: 'Area 1', points: outlinePoints, pitch_degrees: null }],
        components,
        unresolved_corners: remainingCornerMarkers.map(m => ({ x: m.x, y: m.y, cornerType: m.cornerType, reason: m.reason })),
        notes: [
          ...notes,
          ...topology.reviewCandidates.map(c => c.reason),
        ],
      };

      // Run perimeter accounting pass (barge/spouting correction)
      const perimeterCorrected = perimeterAccountingPass(aiResult);
      const correctedResult: AiScanResult = { ...aiResult, components: perimeterCorrected };

      // Scale to canvas dimensions
      const canvasResult = scaleResult(correctedResult, canvasW / imgW, canvasH / imgH);
      canvasResult.roof_areas = [{ name: 'Area 1', points: outlinePointsCanvas, pitch_degrees: null }];

      // Persist scan-stage stats through the Scan 3 save (observability: the
      // next occurrence of a missing-valley scan is diagnosable from the DB).
      const scan2Summary = body.scan2Summary && typeof body.scan2Summary === 'object'
        ? body.scan2Summary as Record<string, unknown>
        : null;
      canvasResult.stats = {
        scan2: scan2Summary,
        scan3: {
          totalLines: lines.length,
          classified: finalClassifications.length,
          reviewLinesIn: reviewLines.length,
          cornerPromoted: corner.promoted.length,
          cornerSurfaced: corner.reviewSurfaced.length,
          cornerMarkers: remainingCornerMarkers.length,
          topologyCompletion: topology.stats,
        },
      };

      // Persist final result
      if (pageId) {
        await supabase.from('takeoff_pages')
          .update({ ai_scan_result: JSON.parse(JSON.stringify(canvasResult)) })
          .eq('id', pageId).eq('quote_id', quoteId);
      }

      usage(true, undefined, result.usage);
      logRequest({
        requestId, stage: 'scan3_complete', timer, quality: userReasoningEffort, tokens: tokenLimits,
        extra: {
          totalLines: allLines.length,
          classified: finalClassifications.length,
          ridges: canvasResult.components.ridges.length,
          hips: canvasResult.components.hips.length,
          valleys: canvasResult.components.valleys.length,
          broken_hips: canvasResult.components.broken_hips.length,
          barges: canvasResult.components.barges.length,
          spouting: canvasResult.components.spouting.length,
          uncertain: canvasResult.components.uncertain.length,
          modelUsage: result.usage,
        },
      });

      return NextResponse.json({
        success: true,
        stage: 'scan3',
        data: canvasResult,
        summary: {
          areas: canvasResult.roof_areas.length,
          unresolvedCorners: canvasResult.unresolved_corners?.length ?? 0,
          components: canvasResult.components.ridges.length + canvasResult.components.hips.length + canvasResult.components.valleys.length + canvasResult.components.broken_hips.length + canvasResult.components.barges.length + canvasResult.components.spouting.length + canvasResult.components.uncertain.length,
          ridges: canvasResult.components.ridges.length,
          hips: canvasResult.components.hips.length,
          valleys: canvasResult.components.valleys.length,
          broken_hips: canvasResult.components.broken_hips.length,
          barges: canvasResult.components.barges.length,
          spouting: canvasResult.components.spouting.length,
          uncertain: canvasResult.components.uncertain.length,
          notes: canvasResult.notes,
        },
        classificationDetails: finalClassifications,
        enforcementCorrections: enforcementCorrections.length > 0 ? enforcementCorrections : undefined,
      });
    }

    return NextResponse.json({ success: false, error: `Unknown stage: ${stage}` }, { status: 400 });
  } catch (error) {
    console.error('[ai-scan-v3] unhandled error:', error);
    return NextResponse.json({
      success: false,
      error: `Server error: ${error instanceof Error ? error.message : 'Unknown error'}`,
    }, { status: 500 });
  }
}

/** P2 custom admission wraps the unchanged geometry/model pipeline. */
export async function POST(req: NextRequest) {
  // Refuse before the purchased/legacy scan admission can reserve tokens.
  // Only the explicitly isolated pilot is affected.
  if (isReservedPilotQuote(process.env.QC_INTELLIGENCE_QUOTE??'')) {
    if (Number(req.headers.get('content-length')??0)>26*1024*1024) return NextResponse.json({success:false,error:'Plan image too large.'},{status:413});
    try {const body=await req.clone().json();if(isReservedPilotQuote(body?.quoteId))return NextResponse.json({success:false,error:PILOT_TAKEOFF_HOLD},{status:409});}
    catch{return NextResponse.json({success:false,error:'Invalid scan request.'},{status:400});}
  }
  return withPurchasedScan(req, handleScanPost);
}
