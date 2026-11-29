# Make your QuoteCore+ libraries Intelligence-ready

Start with the work you actually quote, not a generic list of products. Tell Intelligence which trades, materials, installation methods and services your company handles, which components are normally separate, and which are supplied as part of packages. Examples below are guidance, not required items or rates.

## Library setup workflow (proposed UI; deterministic review logic implemented)

1. Describe your normal job types (e.g. new residential longrun, roof replacement, shingle repair, spouting). Identify usual and conditional requirements. For roof replacement, removal/disposal may be normal; for new build, they may be unnecessary. Scaffold may be a separate service or included elsewhere.
2. Review each existing library item. Preserve its ID and original description. Use a distinctive product/service name, concept, trade/system, profile/specification where applicable, supplier/region, measurement basis and unit. Alias is useful for terminology such as gutter/spouting, but must not imply technically different products are interchangeable. Enter structured attributes alongside name; keep exact product specifications and calculation rule revisions.
3. Define how a quantity is calculated: physical gross/net/projected basis, area/length/count, actual pitch adjustment only if necessary, coverage, overlaps, offcuts, waste, stock/pack rounding or service/labour basis. Confirm calculation rules independently. Price/rate is separate and is not inferred here.
4. Identify included products/services to avoid duplicate lines. If supply-and-install includes labour, specify that inclusion. Unknown package scope requires review. Use several libraries where useful rather than duplicating products. Define components per actual scope.
5. Review readiness: covered; needs setup review; possible usual gap; conditional gap. Suggested missing-item names are provisional, and should be compared with existing unreviewed/disabled/ambiguous products. Confirm applicability, exact product, unit and rules before creation. No automatic deletion, rename or creation.
6. When reviewing a job, compare actual source requirements to compatible components from all authorized libraries. Select explicitly where there are alternatives. Verify substitutions (e.g. trapezoidal vs corrugated) separately. A name or alias cannot override incompatibility. Previously approved associations are company-specific hints and stale on metadata changes; not automatic authority.

## Naming examples (illustrative)

| Vague name | More informative name | Important separate fields |
|---|---|---|
| Roofing | Longrun Metal Roofing — Residential | Trade, region, normal job types |
| Standard sheet | Trapezoidal Longrun — 0.40 mm BMT | Effective cover, product profile, manufacturer, approved cut/lap rules |
| Corrugate | Corrugated Longrun — 0.40 mm BMT | Profile, effective cover, length limits |
| Ridge | Colour-coated Ridge Flashing — 0.55 mm BMT | Profile compatibility, stock and lap rules |
| Underlay | Thermakraft 215 Roofing Underlay | Roll dimensions, overlap and laying rules |
| Labour | Longrun Roofing — Installation Labour | Actual vs supply quantity basis, included/excluded operations |
| Scaffold | Scaffolding — Supply/Erect/Dismantle | Scope, pricing/quantity basis and service requirements |
| Removal | Existing Metal Roofing — Removal and Disposal | Separate or bundled; job type and scope |

Use aliases for familiar language or abbreviations, not contradictory specs. If two suppliers have the same product, retain both and distinguish supplier/location/terms in structured metadata. Don't create artificial product attributes just to satisfy an audit; ask whether they matter to the job.

## What the current candidate can do

Review supplied typical-job profiles and metadata, identify unclear names and missing rules, find exact structured compatibility and rank name/alias matches, return draft descriptions for unresolved job requirements, and compare reviewed bundle overlaps. It does not access live libraries, automatically discover the normal job profiles, persist learning, create items or set rates. Those are explicit later gates. AI-assisted onboarding can propose profiles and metadata from customer descriptions or historical authorized quotes; customers must review proposed applicability before use. Keep costs low with native matching and reuse of reviewed associations; use paid AI only where interpretation remains materially ambiguous.
