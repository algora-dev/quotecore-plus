# QC018 review-settings RLS proposal

## Why this file exists

The supplied source contains an actor-scoping defect in the policy definitions for `public.intelligence_review_settings`. The three policies in `backend/supabase/migrations/20261129200000_intelligence_pilot.sql` check only `user_belongs_to_company(company_id)`. The table permits company, personal-user and per-quote layers, but those policies do not bind a personal layer to the acting user or a project layer to a quote in the same company. The source also grants authenticated users direct INSERT and UPDATE privileges.

This is a source finding. No hosted database was inspected or modified for this proposal, and no live exploit is asserted. The application reader now fetches only the three layers applicable to its authenticated actor and quote, but an application query fix does not replace database enforcement for direct authenticated writes.

The new business preferences use the existing service-role-only `intelligence_owner_rules` store. They do not depend on this settings table or require this SQL to be applied.

## Proposed change

`review_settings_rls.sql` adds three **restrictive** policies alongside the original permissive policies. Each applicable permissive policy must still pass, and the new restrictive condition must also pass. The original policies, grants, table structure and rows are retained.

| Layer/action | Required scope |
|---|---|
| Read company settings | Acting user's current company matches the row |
| Write company settings | Same company; acting user's native role is owner or admin |
| Read/write personal settings | Same company; `user_id` is the acting user; no quote ID |
| Read/write project settings | Same company; `user_id` is the acting user; quote exists in that company |
| INSERT/UPDATE attribution | `updated_by` is the acting user |
| Native service role | Existing bypass-RLS behavior and privileges preserved |

Company owners/admins do not inherit another user's personal or project settings through these policies. Native service operations remain available for the existing server paths. This proposal does not grant new privileges or introduce a SECURITY DEFINER function.

The transaction aborts if the expected table/columns, RLS state, layer constraint, unique index, original policy inventory, policy roles/commands/expressions or expected authenticated/anonymous grants differ. A repeated application also aborts rather than silently replacing existing policies. A data preflight rejects inconsistent existing actor/user/quote bindings for manual review; it does not delete or repair records. Short lock and statement timeouts bound the attempted change.

The restrictive-policy combination, separate UPDATE `USING`/`WITH CHECK` rules and the service role's bypass behavior were checked against PostgreSQL's official [CREATE POLICY reference](https://www.postgresql.org/docs/current/sql-createpolicy.html) and [row security documentation](https://www.postgresql.org/docs/current/ddl-rowsecurity.html). These references explain the mechanism; they do not qualify the target database.

## Qualification in a disposable local database

The harness deliberately reuses `tests/intelligence/reviewed-roof-handoff-db/bootstrap.sql`, then applies the **unchanged source** Phase 1B migration, this proposal, and transactional assertions. It uses synthetic companies/users/quotes only. It requires a fresh empty PostgreSQL database and a role allowed to create test roles/schemas. It is not suitable for an existing Supabase or customer database.

Run from the application checkout with a disposable connection URL in `QC_DISPOSABLE_DATABASE_URL`:

```bash
psql "$QC_DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f qualification/review_settings_rls_harness.sql
```

The setup creates synthetic test roles and schema and therefore intentionally remains only in that disposable database. The assertions themselves run in a transaction and roll back their settings rows. Destroy the disposable database/container after retaining the test output.

The assertion script checks owner company creation, company-default reads by members, owner/admin company modification, own personal/project writes, denial of other users' rows, foreign-company writes and quote links, forged `updated_by`, scope reassignment, anonymous access, and preservation of service-role access. It uses an own-user RLS policy and a company-quote RLS policy in the harness so the new subqueries are not tested against unrestricted user/quote tables.

**Local qualification passed on 2026-12-04:** the exact SQL files above ran against a disposable PostgreSQL 17.12 cluster using the existing native harness, under the normal agent account (uid 1000). The cluster listened only on `127.0.0.1`; Unix sockets were disabled because the workspace does not support creating them. The native PostgreSQL binaries came from an isolated `embedded-postgres@17.12.0-beta.19` scratch installation, outside the application dependency tree. The test executed the SQL via `node-postgres`; only psql display/control lines were omitted from the assertion file.

The full settings assertions passed. Additional negative tests proved that the preflight rejects reapplication, an unexpected original policy expression, and an existing settings row referencing a quote from another company. Those guard tests were rolled back, the expected six policies remained, and the local server was stopped and its temporary cluster removed. See `review_settings_local_evidence.json` for the runtime version, exact SQL hashes and results. No hosted database or application dependencies were changed.

This local proof does not establish that the hosted schema, role memberships, membership function, or user/quote RLS match the supplied source. The Node reader tests and this database harness cover separate parts of the behavior.

After the disposable proof, Gavin must compare the actual target's policy/function definitions, user/quote RLS and grants with the source and record the outcome. Any environment with additional policies or schema differences requires an explicit reconciled SQL review. Do not apply this proposal automatically during app deployment or add it to a migration runner without that qualification.

## Rollback review

No historical migration was edited. To remove the proposal, an installer can review dropping only `qc018_settings_read_scope`, `qc018_settings_insert_scope` and `qc018_settings_update_scope` in a transaction after confirming their exact definitions. That would restore the source's broader access and should be treated as a deliberate permission change, not routine cleanup. There is no automatic rollback script that removes these protections.
