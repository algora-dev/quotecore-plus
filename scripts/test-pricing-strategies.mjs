// Generic Trades Phase 6 regression — pricing strategy math.
//
// Pure-math unit-style tests against computeMaterialCostByStrategy. No DB
// writes — exercises the engine helper directly so each strategy's
// round-up behaviour is verified at known boundaries.
//
// Run from projects/quotecore-plus:
//   node scripts/test-pricing-strategies.mjs

import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

// Compile the ACTUAL native sources, including their shared decimal primitive.
// The strict TypeScript regression runner separately checks type correctness.
// No .env.local, DB, provider or copied pricing formula is needed.
const require = createRequire(import.meta.url);
const ts = require('typescript');
const work = mkdtempSync(join(tmpdir(), 'qc-native-pricing-'));
let native;
try {
  for (const name of ['engine', 'decimal-quantity']) {
    const source = readFileSync(new URL(`../app/lib/pricing/${name}.ts`, import.meta.url), 'utf8');
    const out = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }, reportDiagnostics: true });
    if (out.diagnostics?.some(d => d.category === ts.DiagnosticCategory.Error)) throw new Error(`Cannot transpile native ${name}`);
    writeFileSync(join(work, `${name}.js`), out.outputText);
  }
  native = require(join(work, 'engine.js'));
} finally { rmSync(work, { recursive: true, force: true }); }
const computeMaterialCostByStrategy = args => native.computeMaterialCostByStrategy(args).cost;

const log = (...a) => console.log(new Date().toISOString(), ...a);
const fail = (msg) => { console.error('FAIL:', msg); process.exit(1); };
const pass = (msg) => log('PASS:', msg);

let passes = 0;
function expect(label, actual, expected) {
  if (!Number.isFinite(actual) || actual !== expected) fail(`${label}: expected ${expected}, got ${actual}`);
  pass(`${label}: ${actual}`);
  passes++;
}

// --- per_unit: current behaviour ------------------------------------------
expect('per_unit: 12m * $5/m',
  computeMaterialCostByStrategy({ strategy: 'per_unit', totalQuantity: 12, materialRate: 5, packPrice: null, packSize: null, packCoverageM2: null }),
  60);
expect('per_unit: 0qty -> 0',
  computeMaterialCostByStrategy({ strategy: 'per_unit', totalQuantity: 0, materialRate: 5, packPrice: null, packSize: null, packCoverageM2: null }),
  0);

// --- per_pack_length: cable in 20m rolls @ $50 -----------------------------
expect('per_pack_length: 21m -> 2 rolls -> $100 (Shaun cable example)',
  computeMaterialCostByStrategy({ strategy: 'per_pack_length', totalQuantity: 21, materialRate: 0, packPrice: 50, packSize: 20, packCoverageM2: null }),
  100);
expect('per_pack_length: exactly 20m -> 1 roll -> $50 (no over-round)',
  computeMaterialCostByStrategy({ strategy: 'per_pack_length', totalQuantity: 20, materialRate: 0, packPrice: 50, packSize: 20, packCoverageM2: null }),
  50);
expect('per_pack_length: 20.0001m -> 2 rolls -> $100 (boundary +epsilon)',
  computeMaterialCostByStrategy({ strategy: 'per_pack_length', totalQuantity: 20.0001, materialRate: 0, packPrice: 50, packSize: 20, packCoverageM2: null }),
  100);
expect('per_pack_length: 0m -> $0',
  computeMaterialCostByStrategy({ strategy: 'per_pack_length', totalQuantity: 0, materialRate: 0, packPrice: 50, packSize: 20, packCoverageM2: null }),
  0);

// --- per_pack_area: underlay in 50m² rolls @ $60 ---------------------------
expect('per_pack_area: 280m² -> 6 rolls -> $360 (Shaun underlay example)',
  computeMaterialCostByStrategy({ strategy: 'per_pack_area', totalQuantity: 280, materialRate: 0, packPrice: 60, packSize: 50, packCoverageM2: null }),
  360);
expect('per_pack_area: 250m² -> 5 rolls -> $300 (exact)',
  computeMaterialCostByStrategy({ strategy: 'per_pack_area', totalQuantity: 250, materialRate: 0, packPrice: 60, packSize: 50, packCoverageM2: null }),
  300);
expect('per_pack_area: 251m² -> 6 rolls -> $360 (round-up captures the next pack)',
  computeMaterialCostByStrategy({ strategy: 'per_pack_area', totalQuantity: 251, materialRate: 0, packPrice: 60, packSize: 50, packCoverageM2: null }),
  360);

// --- per_pack_coverage: paint in 20L buckets, covers 50m² @ $100 -----------
expect('per_pack_coverage: 320m² -> 7 buckets -> $700 (Shaun paint example)',
  computeMaterialCostByStrategy({ strategy: 'per_pack_coverage', totalQuantity: 320, materialRate: 0, packPrice: 100, packSize: 20, packCoverageM2: 50 }),
  700);
expect('per_pack_coverage: 350m² -> 7 buckets exactly -> $700',
  computeMaterialCostByStrategy({ strategy: 'per_pack_coverage', totalQuantity: 350, materialRate: 0, packPrice: 100, packSize: 20, packCoverageM2: 50 }),
  700);
expect('per_pack_coverage: 351m² -> 8 buckets -> $800',
  computeMaterialCostByStrategy({ strategy: 'per_pack_coverage', totalQuantity: 351, materialRate: 0, packPrice: 100, packSize: 20, packCoverageM2: 50 }),
  800);

// --- per_pack_volume: concrete in 5m³ units @ $100 -------------------------
expect('per_pack_volume: 302m³ -> 61 units -> $6100 (Shaun concrete example)',
  computeMaterialCostByStrategy({ strategy: 'per_pack_volume', totalQuantity: 302, materialRate: 0, packPrice: 100, packSize: 5, packCoverageM2: null }),
  6100);
expect('per_pack_volume: 300m³ -> 60 units -> $6000 (exact)',
  computeMaterialCostByStrategy({ strategy: 'per_pack_volume', totalQuantity: 300, materialRate: 0, packPrice: 100, packSize: 5, packCoverageM2: null }),
  6000);

// --- defensive: missing pack data falls back to 0 --------------------------
expect('per_pack_length: missing pack_size -> $0',
  computeMaterialCostByStrategy({ strategy: 'per_pack_length', totalQuantity: 10, materialRate: 0, packPrice: 50, packSize: null, packCoverageM2: null }),
  0);
expect('per_pack_length: missing pack_price -> $0',
  computeMaterialCostByStrategy({ strategy: 'per_pack_length', totalQuantity: 10, materialRate: 0, packPrice: null, packSize: 20, packCoverageM2: null }),
  0);
expect('per_pack_coverage: missing pack_coverage_m2 -> $0',
  computeMaterialCostByStrategy({ strategy: 'per_pack_coverage', totalQuantity: 100, materialRate: 0, packPrice: 100, packSize: 20, packCoverageM2: null }),
  0);
expect('per_pack_length: pack_size=0 -> $0 (defensive divide-by-zero guard)',
  computeMaterialCostByStrategy({ strategy: 'per_pack_length', totalQuantity: 10, materialRate: 0, packPrice: 50, packSize: 0, packCoverageM2: null }),
  0);

// Invalid pricing must be distinguished from approved zero pricing, not merely
// produce the same numeric cost. These assertions directly inspect the engine.
const example = { strategy: 'per_pack_area', totalQuantity: 0.28, materialRate: 0, packPrice: 100, packSize: 0.04, packCoverageM2: null };
assert.deepEqual(native.computeMaterialCostByStrategy(example), { cost: 700, packDataMissing: false }); passes++;
assert.deepEqual(native.computeMaterialCostByStrategy({ ...example, packPrice: null }), { cost: 0, packDataMissing: true }); passes++;
assert.deepEqual(native.computeMaterialCostByStrategy({ ...example, packPrice: 0 }), { cost: 0, packDataMissing: false }); passes++;
assert.deepEqual(native.computeMaterialCostByStrategy({ ...example, totalQuantity: 0.2801 }), { cost: 800, packDataMissing: false }); passes++;
log(`---`);
log(`All ${passes} pricing strategy assertions passed.`);
process.exit(0);
