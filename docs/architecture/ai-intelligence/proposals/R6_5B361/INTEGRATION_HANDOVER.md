# Gavin — R6.5B3.6.1 bounded measurement investigation pilot

Experimental, patch-only; read B36 handover, real-plan qualification, architecture and existing admission/worker policies first. New operator-run pilot is a research harness, NOT an application endpoint, not a replacement for shared intelligence runtime, and not production qualification. No live provider calls, no credentials, no private documents, no deployment or canonical writes. Pricing remains deferred.

## Reproduce
From cumulative repository root, `export NODE_TYPES_ROOT=$(npm root -g)/ts-node/node_modules/@types` if needed, then `bash docs/architecture/ai-intelligence/proposals/R6_5B361/RUN_CANDIDATE.sh`. Requires Node 22, TypeScript, Python with PyMuPDF and Shapely, Tesseract for the image-only test, optionally Python Playwright and Chromium. All older patches applied in a disposable tree in sequence. New patch applied after B36 only. Earlier source files untouched.

## Operator pilot (only after owner authorization)
Work in a disposable patched tree, private Linux filesystem directory, restrictive file permissions and isolated provider project. Never use normal testing or production. Set a provider-side spend limit and rotate/revoke test credentials. The CLI deliberately performs no automatic retries or application writes. `store:false` is not a guarantee of zero data retention; confirm organization terms, region, consent and data controls before sending even a crop. No reference labels or reviewer answers in model inputs. The pilot is an experiment on selected reviewed crops, not full-scope estimation.

1. Obtain consent for exact projects and scope. Create a local source manifest in the following format; document SHA-256 from original bytes, page count independently reviewed, rect in unrotated PDF points (top-left origin), pageIndex zero-based. Native findings are evidence-linked issues only, not answer keys. All paths are local and private.

```json
{"pilotId":"approved-pilot","projectId":"anonymous-project","revision":"r1","documents":[{"file":"plan.pdf","sha256":"REPLACE_WITH_REAL_SHA256","pageCount":1}],"crops":[{"id":"dim-region-1","documentHash":"REPLACE_WITH_REAL_SHA256","pageIndex":0,"rect":[30,20,370,180]}],"nativeFindings":["Check ambiguous dimension span."]}
```

2. `python3 scripts/intelligence-pilot/prepare_sources.py manifest.json /private/new-packet [--ocr-crop dim-region-1]`. Source preparation verifies PDF hashes/page counts, renders exact bounded crops, retains vector observations and optionally one image-only crop's OCR hypotheses, original boxes and confidence. OCR is not a verified reading; does not establish units, span, topology or complete scope. Mixed vector/raster regions with any selectable text skip OCR. Rotated pages explicitly held; no unattended semantic discovery. Output directory may remain partially populated on error; no completed packet means do not dispatch. Review all source pages and crop coverage independently.
3. Compile from patched root:

```sh
TYPES=$(npm root -g)/ts-node/node_modules/@types
tsc --target ES2022 --module commonjs --moduleResolution node --strict --esModuleInterop --skipLibCheck --typeRoots "$TYPES" --types node --rootDir . --outDir /private/pilot-build scripts/intelligence-pilot/run-pilot.ts
node /private/pilot-build/scripts/intelligence-pilot/run-pilot.js inspect /private/new-packet/packet.json
```

4. Review exact source fingerprint and original source. Copy `PILOT_CONFIG_DISABLED.json` to private config; it is deliberately invalid/off. Operator must fill pilot ID, consent reference, expiration, budget in integer USD micros, attempt limit, allowedProjects and allowedSources (exact inspect hashes). Configure each `profiles` entry as `{id,model,effort,inputCeiling,outputCeiling,inputRateMicros,outputRateMicros,rateVersion}`. Verify model, effort, endpoint, limits, current rates and service tier with provider docs. `inputCeiling` must conservatively cover actual provider accepted input limit (not optimistic tokens guessed from crop bytes); `outputCeiling` is enforced in API request. Rates are **upper bounds** including long-context/cache-write possibilities; `costMicros` is conservative usage-derived estimate, not invoice settlement. Unknown usage/overage/ceiling breach hold. Use provider project cap as independent safeguard: this local ledger is not a guarantee against unexpected provider billing. No budget imposed without operator approval. See pilot matrix and official sources below. Alias returned differently from requested model is held until configuration reviewed; pin version when actually offered. No profiles are automatically qualified.
5. Initialize once, then explicitly dispatch a selected profile:

```sh
node /private/pilot-build/scripts/intelligence-pilot/run-pilot.js init /private/config.json /private/new-ledger
# Set OPENAI_API_KEY securely in environment (never place it in config or logs).
node /private/pilot-build/scripts/intelligence-pilot/run-pilot.js dispatch /private/config.json /private/new-ledger /private/new-packet/packet.json sol-high investigate --authorize-live
# A separately configured model can challenge identical original sources:
node /private/pilot-build/scripts/intelligence-pilot/run-pilot.js dispatch /private/config.json /private/new-ledger /private/new-packet/packet.json astra-high independent_review --authorize-live
```

The latter removes prior findings/answers from request and requires a different canonical configured model and same source hash. It is a **blind evidence comparison experiment**, not the B36 operational sequence. It does not prove independence, native recheck, agreement, or complete geometry. The operator must perform native reconstruction/recheck and independent adjudication. Do not feed these receipts as `agrees` or qualified profile flags into B36. All outputs remain evidence hypotheses with `approval:false`.

6. Review evidence locally: `python3 scripts/intelligence-pilot/build_review.py /private/new-packet /private/source-review.html`. The standalone HTML contains source images, do not publish. Viewer highlights text locations, zooms to selected evidence, toggles overlay and displays source hashes/census. Not mounted in the native React application.

## What the pilot safeguards actually do
- Private single-host file ledger: exclusive directory creation, directory lock, pending reservation committed using fsync/atomic rename, settlement based on provider envelope usage, unknown spend retained, exact source/config fingerprints, no duplicate attempt, bounded attempts, deadline, image/request/response limits, fixed Responses endpoint and no tools/redirects. A pending receipt or stale lock fails closed; do not delete/reinitialize to clear it. Reconcile via authorized operator using actual provider logs; no implemented recovery/adjustment tool. Must be one operator, trusted local directory and local filesystem, not multi-tenant/distributed accounting. No external cancellation guarantee; abort can leave charges. Actual provider-side billing may differ; no exact invoice meter. A corrupt/modified ledger cannot prove authenticity. Do not store credentials or customer information in shared repo. Reference data and model result notes remain untrusted.
- Source grant binds declared document census (including uncropped PDFs), evidence IDs/rect locators and image hashes. CLI rehashes original PDF bytes and crops; trusted Python generator supplies page counts and coordinate mapping. It does not prove independent human consent or complete drawing inventory. Keep source package/observations immutable. Evidence locators and crops must be independently reviewed; crop hashes do not prove semantic association. Config hash pins grant and profile choices, not server-issued permissions.
- Actual B36 validator rejects invented IDs, quantity fields and approval flags. No provider result is consumed by native reconstruction automatically. Separate B36 pure routing policy remains unchanged; production requires authenticated scoped state, transactional shared company/job budgets, native replay, independent comparison, retries/cancellation policy, receipt reconciliation, versioned prompts and live integration. Do not set qualification flags from mock tests or OCR confidence.

## Real plan pilot: next required input
Use `CORPUS_INTAKE_TEMPLATE.csv` and `MEASUREMENT_REFERENCE_TEMPLATE.csv` privately. Start with 10–20 consented, genuinely distinct projects (not supplied here), varied gable/hip, valley/dormer, multi-level, nonuniform scales, image-only and conflicting or incomplete sets. Independent two-estimator adjudication plus measured human baseline; keep labels isolated. Reserve a separate blind project holdout and agree task tolerances before testing. Run identical original source crops through Sol medium/high/xhigh and Astra high/xhigh, independently compare against source truth, track misses, false-ready, correct holds, correction minutes, actual provider usage, elapsed and actual invoice spend. Compare end-to-end single versus adaptive only when full workflow is connected. Native geometry/material quantity gates and no pricing remain unchanged. B36 qualification screen is not an authorization.

## API documentation checked 2026-11-28
- https://developers.openai.com/api/reference/resources/responses/methods/create
- https://developers.openai.com/api/docs/models/gpt-6.2-sol
- https://developers.openai.com/api/docs/models/gpt-6.2-astra
- https://developers.openai.com/api/docs/guides/reasoning
- https://developers.openai.com/api/docs/pricing
These document vision, structured output, reasoning and usage; verify actual deployed provider snapshot and rate tier. No network provider dispatch was performed.
