# Gavin — R6.5B3.5.1 evidence and adaptive reasoning handover

Read `START_HERE.md`, `docs/architecture/ai-intelligence/REFINEMENT_R6_5B351.md`, `proposals/R6_5B351/MODEL_EVALUATION_PROTOCOL.md` under that architecture directory, prior B35/B34 and critical review. Cumulative review repository contains previous overlay and new patch, not applied source. Apply only after A2, B1, B2, B22, B3, B32, B33, B34, B35 to a disposable tree. Preserve protected files, compare exact experimental SHA before integration. No normal testing/production, deployment, pricing connection, approved or canonical quantity writes.

## Reproduce
From cumulative repo root, set `NODE_TYPES_ROOT=$(npm root -g)/ts-node/node_modules/@types` if using global Node types; use Node 22, TypeScript, patch, Python PyMuPDF and Shapely. Run `bash docs/architecture/ai-intelligence/proposals/R6_5B351/RUN_CANDIDATE.sh`. Full runner exited 0; 772 established, 101 additional native, 22 unchanged pricing assertions, prior numerical/geometry/PDF oracles, original 128 PDF page benchmark and React TSX syntax. Seven target exact before/after hashes. Additional assembly benchmark after applying all patches in a disposable copy:

```sh
OUT=$(mktemp -d)
tsc --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$NODE_TYPES_ROOT" --types node --rootDir . --outDir "$OUT/compiled" tests/convergence/r65b35-source-association.test.ts tests/convergence/r65b351-reasoning.test.ts
node --test "$OUT/compiled/tests/convergence/r65b35-source-association.test.js" "$OUT/compiled/tests/convergence/r65b351-reasoning.test.js"
python3 docs/architecture/ai-intelligence/proposals/R6_5B351/assembly-fixtures.py "$OUT/fixtures"
node tests/plan-r65b35/check-worker.mjs "$OUT/compiled/app/lib/takeoff" "$OUT/fixtures" public/pdf.worker.min.mjs
python3 docs/architecture/ai-intelligence/proposals/R6_5B351/score_measurement_eval.py --self-test
```

61 focused tests; new 128 generated PDF pages incl. 32 valid mixed dimension symbols and 32 adverse held; 192 quantity and 320 endpoint checks. Neither benchmark is a blind real-plan extraction test. No field labelled corpus or actual model evaluation was available. Review the logs and separate critical review prototype history; do not reapply the old prototype after B351. No full app/SDK typecheck, mounted UI, DB, transport, API dispatch or actual usage metering.

## Integration and acceptance gates
- Verified independent source inventory/roles, immutable document/raster/page/view/revision, native source binding and trusted human disposition ledger (no model authority). Expand source census and semantic recovery; verify secondary view rendering parity and geometry/topology registration. Review per-quantity UI, scope holds and explicit source disposition. A proposed investigation task is not performed automatically.
- Implement authorized provider adapter under existing native worker/orchestration policies, not a new assistant. Model registry profile ID distinct from canonical provider model ID and reasoning effort. Qualify each config on independently labelled blind real-plan holdout; rank measured outcomes per stage. Verify model snapshot, rate/context tier, token bounds, structured response validation; atomic reservation, tenant/job/revision permission, attempt/time/cancel, usage ledger, no automatic unbounded retry. High-quality policy may choose stronger model within cap; hold if no qualified route fits, require explicit budget increase. Independent review sees original evidence before comparison; disagreement or inadequate evidence holds. Native checks always required; no generated number or annotation accepted as trusted solely because model agrees.
- Compare Terra low/medium, Sol medium/high/xhigh, Astra high/xhigh, single-model and adaptive policies; optional max/pro experiments only if supported; manual baseline. No live qualified model today. Rates dated 2026-11-28, verify before dispatch. Use scorer and actual end-to-end metrics; do not substitute synthetic scores for real performance.
- Retain all previous integration gates and establish field tolerances with owner/estimator. Validate installed/purchased/cut/stock/waste/coverage and edges/openings, material acceptance before pricing integration. Return exact SHA and review logs, real labelled evaluation and correction-time/cost results, full app build and mounted interface test. No acceptance claim based on isolated suite.
