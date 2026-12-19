# Intelligence → Digital Takeoff handoff

Baseline `fd0e93f301525f33e70fdf4be1de8cc1ae8e2917` on `feature/quotecore-intelligence`. Saved acceptance case `9e1948b4-c28a-4b58-b185-f876e5d8b009`, revision 20. Keep changes local and use no paid AI.

## Findings

The seed saves geometry, scale and labels without assigning components or native roof area IDs. On load, all unassigned lines and points go to the uncertain group. The native save only reconciles components included in its payload and can leave the entries for the last deleted mark. It can also replace manual entries with null page IDs when the library and area match. Informational faces need stable local area identities to persist their quantities and pitch. The native fallback to the first roof pitch is unsuitable for mixed pitches, and manual calibration must use the existing deterministic recalculation used by the assisted flow.

## Decisions

- Use Option B. Customer Quote Editor projects every customer-visible component and enables unit and price display even when its amount is zero. A zero rate is insufficient to keep internal counts private. Counts stay in Takeoff and project into Quote Builder from the saved marks. Use Scan Assist's existing system library IDs for supported lines in Takeoff. Project their saved quantities privately until a real product is attached, to avoid exposing zero-rate placeholders or counting them with the reviewed estimate.
- Organize automatically only for a pristine version-one seeded session with no area/component rows. For existing work, offer an explicit organize action. Only fill missing bindings on existing marks; preserve mark coordinates, quantities, assignments, deleted marks, calibration, and quote pricing. Use a page receipt to make this idempotent. Require a current draft, exact page, and quote owner.
- Keep known plan lengths available when the slope basis is unresolved. Use adjacent face evidence for slope-dependent quantities. A shared edge with incompatible pitch evidence remains a plan reference. Recalculate in the current page frame and skip points and offcuts on scale changes.
- Use one additive migration for organization, page-scoped native save protections, and owned area cleanup. Keep ordinary Takeoff behavior outside imported pages. Show protected priced quantities separately when their source changes.

## Implementation steps

1. Carry structured classification, stable source feature IDs, and face bindings from the existing canvas builder. Preserve compatibility with legacy labels.
2. Bind supported lines to the company’s actual Scan Assist defaults and persist native roof-area bindings on the seed/upgrade path. Keep unclassified marks and point counts editable without selecting a product.
3. Reuse existing mark editing, native calculation and calibration. Put roof geometry behind a collapsed control. Handle line edits, point add/remove, per-mark reassignment, and page-scoped save and cleanup.
4. Project saved measurements into Quote Builder. Avoid exposing independent attachment for quantities represented by Takeoff and preserve existing manual/priced lines.
5. Keep one editing entry point, one editable draft entry point, and an explicit priced estimate action. Group findings under the existing readiness controls.

## Verification matrix

| Scenario | Acceptance |
|---|---|
| Initial handoff and legacy upgrade | Same saved six faces, seventeen lines and six points, grouped from existing marks at revision 20, zero AI |
| Valley edits and reclassification | Edit an endpoint, move one mark to another group, delete the last mark and remove its stale saved entry |
| Point counts | Delete a corner and add an apex, reopen and show updated counts in Quote Builder |
| Pitch and scale | Recalculate live quantities and preserve counts, other pages and offcut entries |
| Retry and reopen | No duplicate marks, quote entries or private attachment quantities |
| Existing work | Preserve priced and manual entries, edited points, deleted marks and Takeoff calibration |

Run the relevant convergence, Intelligence and Takeoff tests, strict billing, the TypeScript baseline comparison, and the production build. Apply the migration only during the approved rollout.


## Review notes

The additive migration uses a separate organization RPC after the existing seed and makes repeat calls safe through the page receipt. It creates one native Roof plan area to group the imported faces. Individual face pitches remain on their entries. Legacy marks without a verified slope binding stay as plan references. When Takeoff measurements change, Quote Builder shows the saved quantities and an advisory, and Intelligence blocks applying the older estimate. Price the revised quantities in Quote Builder.
