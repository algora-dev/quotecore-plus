# QuoteCore+ Intelligence — R6.5B3.6.3 design decision

Status: proposed architecture and acceptance contract following R6.5B3.6.2; not a new code candidate or approval to activate pricing. Preserve the existing measurement-first gate. No API dispatch, code patch, database migration, production change or quote write in this design step.

## 1. Source and native architecture review

Reviewed the R6.5B362 cumulative repository's `app/lib/pricing/engine.ts`, `quantityCalculations.ts`, `app/lib/pricing-setup/domain.ts`, `roofing-rules.ts`, `docs/architecture/ai-intelligence/REFINEMENT_R6_5A.md`, `REFINEMENT_R6_5A2.md` and B362 handover. Native contracts already include raw/final input, plan/actual pitch handling, waste modes (including fixed per segment), cover width, units per area, spacing and pack strategies. The prior A2 review candidate explicitly separates installed area, purchased lineal, effective cover and profile area, and flags saved-vs-live library drift, incomplete trusted snapshots and non-atomic save/recalculation as outstanding. Retain these engines, test their actual callers and extend contracts only where evidence shows a gap. Do not treat staged patches as applied production code.

## 2. Three layers and quantity ledger

A. Source/measurement: immutable source observations with document/page/revision/hash, original text or pixel/vector coordinates, calibration, units, measurement method, provenance, physical feature ID, geometry revision, evidence/conflicts and verification state. Store separately projected length/area, true 3D length/surface area, gross/net/openings, pitch and slope direction. Corrections supersede observations rather than delete history; no material/waste adjustments here. Unsupported/unresolved values are unknown, not zero. Record whether pitch is already applied to each result. A reconstructed geometry candidate is not necessarily verified.

B. Material: versioned scenario referencing measurement revision and exact approved product/rule snapshots. Store installed demand, pre-allowance demand, each transformation, procurement demand, purchase rounding, stock schedule, waste/usable residuals, and independent labour basis. Units and semantic quantity basis travel together (projected area, actual surface, installed net/gross, effective cover, physical profile, linear stock, purchased pack, count, etc.). Each step has input/output IDs, algorithm/version, rule source, applicability, assumptions, consumed allowance categories and independent verification result. Never overwrite layer A. Never sum alternative plans. Actual pitch conversion and waste are applied once per relevant basis; separately authorised spares or damage allowance may follow an optimized plan only if not already included. Different components may legitimately use different demand bases.

C. Commercial: an authorised workspace pricing library and revision, compatible components and rates, commercial snapshots, currency/region, labour quantity basis, tax/margin policy. Selection of a library for interpreting material rules can be read-only before commercial integration. No costs or write authority implied. Later explicit reprice uses a new snapshot, not silently current prices. Existing protected native A2 integration and transaction/recovery gates remain.

## 3. Method registry and review selection

Proposed typed calculation method records, not arbitrary model-generated formulae. Each method declares supported material family, required geometry and product facts, units, native implementation, allowance semantics, validation, fallback policy and revision. Suggested methods: measured surface + approved allowance; longrun sheet layout without reuse; native offcuts layout with reuse; fixed-stock cut list; pack coverage; actual runs and junction fittings; spacing/fastener pattern; count; multi-layer coverage. Use native helpers where appropriate; test unsupported geometries and missing rules fail closed. Geometry complexity triggers recommendation or an optional/required specialist run according to library policy, not an invented universal threshold. Bound solver computation separately from AI budget. A failed solver never masquerades as a verified plan. A simple estimate may remain visible as provisional if the detailed method is unavailable.

For Lot 7, conditional physical surface 186.039668 m², projection 168.6092 m², pitch 25°, 10 manually associated faces. A hypothetical 10% area allowance produces 204.643635 m² prior to pack rounding; not a shingles rule or actual order. B362 hypothetical 750 mm longrun per-lane 276.088 lm / 207.066 m², bank-first 271.454 lm / 203.5905 m². Quote #1003 selected offcuts material supply 294.5 lm / 220.88 m² (user confirmed meaning of area). These are distinct scenarios, not additive. Offcuts may yield more or less material than a blanket waste factor; no assumed savings. Exact actual rules/layout unavailable; Quote #1003 Lot 2 label and corrugate vs source trapezoid remain unresolved. No calibration to match summary totals. Preserve scope and per-face evidence. Changing material never changes underlying roof surface; switching profile invalidates affected layout and purchase outputs only, unless new source changes geometry.

## 4. Nuance/dispatch catalogue (proposed)

| Scenario | Measurement basis | Material computation / review trigger |
|---|---|---|
| Simple longrun | Face geometry + fall | Native sheet lanes, cover width, stock limits; compare allowed area estimate |
| Hipped/valley longrun | Faces, cuts, edges, openings | Native offcuts plan; validate fit, overlap, direction and reuse; select verified layout or explicitly provisional alternative |
| Shingle/tile | True installed area and perimeter/openings | Product pack effective cover, exposure, starter/ridge/hip products, approved waste; not longrun optimizer |
| Membrane/underlay | Roof or substrate surface | Roll width, lap, upstands and roll count; not purchased roofing area unless rule explicitly requires it |
| Ridge/hip/valley/barge | Unique true lengths, segment and junction identities | Product laps, fixed/per-segment allowances, stock lengths; no second pitch on true lengths; non-45-degree edge uses actual 3D |
| Gutter/fascia | Horizontal runs + corner topology | Stock, joints, ends, outlets, fittings; run-based fixing spacing and approved end rules |
| Screws/purlins | Face direction, fastening pattern, rows | Specified pattern or approved area/spacing rule, end zones, pack sizes; no arbitrary universal units/m² |
| Downpipes | Count + vertical/horizontal routes | Stock, offsets/bends, brackets; heights/route evidence required |
| Cladding | Elevation faces, openings, orientation | Profile cover, stock cuts, trim and junctions; different labour/deduction rules |
| Flooring | Net room polygons and direction | Roll/board layout, seams, packs, offcut constraints, transitions |
| Paint | Actual surface and opening basis | Coats, coverage rate, substrate, pack size; not volume alone |
| Framing/linear stock | Individual members and lengths | Stock cutting, kerf, grade, splice rules; avoid aggregate-only ceil if cuts matter |
| Concrete | Verified geometry and volume | Depth, pour scope, allowed overage, delivery increments |

For all: material variants can coexist in zones/trades. Never infer missing required product constraints from a convenient default. Project-specific rules override only with recorded authority and explicit scope; incompatible specifications are held, not silently substituted.

## 5. Pricing library matching

Two-stage matching: (1) classify project scopes/trades and material systems from plans, elevations, sections, schedules, specifications and reviewed instructions; (2) retrieve only authorised libraries and components and compare structured fields. Exact user selection is respected subject to incompatibility warnings. Candidate eligibility: workspace permission, active/approved status, scope, required system/product compatibility, compatible units and valid calculation rules. Region/currency, supplier and commercial availability also gate later pricing. Incomplete required rules block corresponding calculation. Multiple valid alternatives or conflicts trigger comparison, not arbitrary pick. Mixed systems require scoped bindings rather than assuming one library for the entire job. No new library, price, waste or substitute product fabricated by AI. Native candidate ranking/eligibility should be deterministic where facts permit; AI interprets unstructured evidence and proposes associations. Track evidence refs, contradiction, missing fields, alternatives, reasoned recommendation and separate confidence for document interpretation, library fit, product/rule completeness and quantities. A model's self-reported percentage is not calibrated probability. Initially human-confirm library choice; later permit auto-selection of uniquely compatible approved options only under explicit tenant policy and empirical qualification. Record user overrides and rerun affected dependent calculations. Keep library rule versions and original source identity.

## 6. Review interface

Side-by-side original drawing with measurement overlays and source evidence; immutable physical ledger; per-zone product/library binding and compatibility findings; compare quantity methods with installed basis, allowance, purchase quantity/stock schedule, residuals, validation and assumptions; chosen scenario and why; optional separate spares; independent labour basis; change library/material and recalculate dependent scenarios without remeasuring; select standard allowance or checked offcuts result only when permitted by product rules and completeness policy. Explicit provisional/held states; selected does not mean approved. Show affected downstream dependencies when source or profile changes. No commercial prices at this measurement development gate.

## 7. Implementation and acceptance gates

- R6.5B3.6.3A: audit native quantity-basis paths (including finalOffcutMetric, manual entries and A2 candidate); implement typed quantity ledger and read-only rule adapter; tests for source immutability, known pitch basis, fixed-per-segment, no double waste, explicit unknowns and stale dependency invalidation.
- B3.6.3B: native specialist scenario dispatch and review, initially Lot 7 longrun versus an illustrative approved area-rule fixture, plus genuine product fixtures as available. Check physical balance, native purchased-root ledger, exact pack boundary, no reuse duplication, independent labour basis, deterministic replays and method rejection. Add separate raw-vs-purchase benchmarks for diverse material families. No claim that Lot 7 is independently validated or actual profile matched.
- B3.6.3C: read-only authorised library candidate matching, mixed scopes, wrong product/unit, missing/expired/unauthorised library, contradictory drawing and override cases. Initial explicit confirmation, blind project calibration for any automatic selection. No prices or persistence enabled.
- B3.6.3D: mounted review tests and source/material change scenarios, approval/audit and transactional integration design. Preserve old baseline and rerun cumulative suites. Live model qualification remains outstanding; reuse offline fixtures and local engines; paid experiments only where needed.
- Commercial integration later: only after measurement and material acceptance, authorised snapshots, rule and quantity parity, atomic write/readback, manual override behavior, currency/tax/margin decisions and Gavin/owner approval. No automatic quote generation or pricing connection in this design.

### Minimum adversarial acceptance cases
1. Plan area pitched once vs actual surface passed without pitch; arbitrary hip direction not forced to 45°.
2. Standard area allowance vs selected offcut material cannot both be counted; explicit spares are separately labelled and rule-approved.
3. Profile change cannot reuse stale layout; a waste/rate-only change does not mutate geometry; old calculation snapshots retained.
4. Missing openings, pitch, supplier width or required lap rules hold dependent quantities; no zero fallback or hidden guess.
5. Repeated shared edges and reused root stock counted once; incompatible or non-fit offcut held.
6. Pack/stock and spacing rounding match native semantics with independent numerical oracle.
7. Different material systems in different roof zones do not share stock without compatibility; mixed scopes do not cross-assign libraries.
8. Wrong trade, stale/unauthorised library, ambiguous library candidates, document/product conflict and user override audited; no automatic approval from score alone.
9. Labour on installed area versus purchasing basis explicitly tested.
10. Real-project benchmark compare matching source revision, raw measures, exact product rules and selected layout before judging accuracy; synthetic tests alone cannot qualify production.
