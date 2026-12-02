# R6.5B3.7.7 — Connected owner pilot

## Installer: Gavin

The `application/` directory is the applied candidate, not the earlier review baseline. Do not run PREPARE_ISOLATED_APP.sh again. Preserve the current deployed branch, merge/reconcile the applied source (particularly your own branch changes), and do not replace the database or existing working functionality. Use the isolated Intelligence Vercel project with an isolated Supabase project containing only authorized test data. Do not point the migration or service role at production. Read AGENTS.md. Use the pinned dependency lockfile with `npm ci`; run `npx tsc --noEmit` and `npm run build`. The offline environment here lacked npm dependency zwitch, so these checks and the authenticated browser smoke test have not been run. Do not suppress build errors or claim deployment without them.

Apply `supabase/migrations/20261130150000_intelligence_owner_pilot.sql` **only in the isolated database**, after verifying the existing schema and migration history. It creates 3 service-role-only tables, private bucket, restrictive storage policy, and transactional call reservation RPC. It does not modify commercial quote tables. Verify storage signed-upload behavior with the restrictive policy and direct browser access denied. Verify another company/user cannot read, mutate, or mint URLs for the test job. If SQL fails, stop and reconcile; do not remove isolation controls. Regenerate database types as appropriate. No data migration from older experimental snapshot paths is required. Old B376 test-quote guards remain separate.

Server-only environment (values are examples; configure actual isolated company UUID and project):

```
QC_INTELLIGENCE_ENVIRONMENT=isolated
QC_INTELLIGENCE_OWNER_PILOT=true
QC_INTELLIGENCE_OWNER_HOST=quotecore-plus-intelligence.vercel.app
QC_INTELLIGENCE_OWNER_COMPANY=<actual isolated company UUID>
QC_INTELLIGENCE_OWNER_OPENAI=false
QC_INTELLIGENCE_OWNER_MAX_CALLS=8
QC_INTELLIGENCE_VISION_MODEL=gpt-6.1-terra
OPENAI_API_KEY=<owner's authorized API project key, server only>
```

Use existing isolated `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and required existing app configuration. Never put the OpenAI or service key into NEXT_PUBLIC variables, logs, screenshots, repository or this package. Verify the actual OpenAI project/model entitlement; current official model documentation for suggested vision/structured output model: https://developers.openai.com/api/docs/models/gpt-6.1-terra . Configuration must be a supported vision model with Chat Completions strict JSON schema and max_completion_tokens support. No Z.ai application calls. A separate key in a dedicated OpenAI project and monitoring are recommended. This is a hard transactional call-count allowance, not a guaranteed dollar budget. Default 8 across company, 4 attempts/job, 2 completed responses/job; failed/unknown attempts count; raise cap explicitly only after reviewing usage (1–20). No auto-refunds. Each call bounded to 6000 completion tokens, 90 seconds, no SDK retries. Only enable `QC_INTELLIGENCE_OWNER_OPENAI=true` when the owner consents and setup checks pass. Vercel must support the 120s route timeout. Actual model charges and model capability not verified here. Existing unrelated app provider paths are unchanged; no global API spend guarantee. 

## Zero-paid-call acceptance before owner access

1. Sign in as authorized company owner/admin on the exact host. Verify regular quotes/new and navigation still work. New **Start with Intelligence** card and sidebar **Intelligence** entry should appear. If absent, check host, tenant UUID, entitlement, role, impersonation and flags, deployed commit and actual build. Do not use a production fallback.
2. Click Start with Intelligence, create a named test job with roofing scope. This is a separate test job; no commercial quote ID or operator snapshot is required. Open an original PDF up to 50 MB. Select roof page 14 of Lot 7, or another actual roof plan. Check original is retained, page is recorded and plan overlay background appears. Refresh and reopen the job from saved list. Test cancel, signed-upload retry and interrupted registration. Wrong page already registered requires new test job (immutable fixed path). Browser PNG is separately verified by hash but not independently proven to derive from the specified PDF page. Compare against original manually.
3. Verify Teach Intelligence tab: save a uniquely named company rule and a user rule, reopen, revoke test rules. Ensure non-authorized roles cannot read or modify. Rule text is approved before storing and is injected into future scan requests (not model retraining or full global memory system). No rule proposal model call needed.
4. Run optional zero-paid smoke script with private authenticated Playwright storage state kept outside source, authorized Lot 7 file and isolated host. It creates a persistent test job, intentionally blocks scan POSTs and checks navigation/upload/page selection/reopen. `npx playwright install chromium` if necessary.

```
QC_PILOT_URL=https://quotecore-plus-intelligence.vercel.app \
QC_PILOT_WORKSPACE=<workspace-slug> QC_PILOT_AUTH_STATE=/private/auth.json \
QC_PRIVATE_PDF=/private/Lot7.pdf QC_PILOT_SMOKE_CONFIRM=isolated \
node scripts/intelligence-pilot/owner-browser-smoke.mjs
```

5. Verify regular quote data unchanged, unauthorized cross-tenant job and storage actions rejected, no OpenAI calls when disabled. Test mobile layout, plan preview, and registration retries. Collect screenshots and errors. Only then give owner the isolated URL and enable live OpenAI with consent. Gavin need not exhaust his personal development subscription performing paid qualification.

## Owner test, after deployment checks

* Open Quotes > Start a quote > Start with Intelligence (or sidebar Intelligence > New test job).
* Give job a name, describe the scope, upload original Lot 7 PDF, choose roof plan page 14 (not guaranteed complete scope). Click Start Intelligence after consent. Up to two separate model interpretations run sequentially, with no first result passed into second. A failed/unknown call is retained and not automatically retried. If interrupted, refresh; recovery only after 3 minutes. If company allowance is exhausted, stop. If model or rule set changes between successful scans, start a new job for a like-for-like comparison.
* Check the drawing and both overlays. Click the two endpoints of a known printed dimension, enter metres, and confirm. The model's suggested span is optional, never auto-accepted. Both candidates share calibration and the same raster; repeatability is not independently established absolute accuracy. Roof face matching is approximate spatial overlap, edge comparisons by category totals/counts, not edge identity. Missing pitch stays unknown. Model-derived outlines may be incomplete or inaccurate. 
* Review projected quantities, conditional pitched gross area, counts and projected edge lengths. Adjust tolerance (default 1%, reason for relaxing) and conditional waste; material allowance never changes original area. Compare against original drawing and independently reviewed reference. Do not treat gross as net. 
* Click Find candidate library items: read-only active catalogue name/slot suggestions, not approved exact mapping or labour computation. Compare native per-lane and bank-first offcuts if two scans, confirmed calibration and actual product inputs/each face direction and pitch. Calculations are conditional and not orderable. Offcut form/results are session-only; original candidate, calibration, rules, attempts and review notes are persistent. Record review notes and optionally teach from correction. The note does not change geometry; no approval of commercial quantities occurs.
* Teach Intelligence: approve company/user rules in plain language, list saved rules, revoke as required, return to Jobs. Company/user precedence by normalized subject, latest approval wins within same scope. Rules are transmitted on future authorized calls, not trained into model weights. Separate pilot store, not yet integrated with existing full knowledge lifecycle.

## Boundaries / not delivered

The full multi-document, multi-page interpretation pipeline; native Scan Assist canonical measurement acquisition; source-linked vector/raster provenance and truly independent native scan; absolute measurement accuracy, missing-component completeness and geometry correction/supersession; full sloping component lengths, net openings, fixings/labour, supplier rules, full native library associations; advanced conversational teaching/proposal generation, documents as learning, project-specific persistent rule hierarchy; actual spend calculation/dollar cap, model routing and cost dashboards; durable offcuts scenario state; existing job integration and quote approval; production deployment are **not complete**. No claim that this candidate can automatically estimate the whole Lot 7 job. The limited owner pilot is coded, but its full runtime has not been verified. Do not expose as production-ready. Revisit these gaps using actual test results. 

## Developer tests

`bash scripts/intelligence-pilot/run-applied-regression.sh` runs established local suites plus new convergence tests on a disposable copy (no patch reapplication, no OpenAI). Optional private original-PDF fixture `QC_PRIVATE_PDF=/private/Lot7.pdf`. Install local typescript and Node types from the app dependencies; optional Python fitz/shapely/Chromium used by prior suites. New core tests `tests/convergence/r65b377-owner-pilot.test.ts` cover known synthetic geometry, rejection, limits, rule precedence and actual native offcuts. See packaged test evidence for exact results and limitations. Browser smoke script is not a substitute for the real live scan; build, auth, database and provider tests still outstanding.
