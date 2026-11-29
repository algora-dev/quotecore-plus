# EXTERNAL AGENT BRIEF — QuoteCore+ source handoff

**Snapshot:** `origin/development` @ `e2209d3e` (2026-11-24, identical to `main` and currently live on production). This is the newest tip of the codebase.
**Scope:** ONE repo = main app (`app.quote-core.com`) + marketing site (`quote-core.com`) + ALL free tools. Next.js 16 (App Router) + React 18 + TypeScript + Tailwind CSS 4 + Supabase.

## Read first (in this order)
1. `AGENTS.md` (repo root) — repo guide, validation gates, protected files.
2. `docs/DESIGN_SYSTEM.md` — **the UX standard. The Phase 6/7 "v2" section is the current authority; older sections are historical.**
3. `docs/ux/phase-9/` — current UX standard detail.

## Working agreement (non-negotiable)
- You make code changes **against this snapshot only**. You do NOT push, commit to any remote, deploy, or touch infrastructure. The internal agent (Gavin) applies your changes, runs the build, and ships to the testing environment where the owner reviews.
- Deliver back ONE of:
  - (a) a unified diff (`git diff` format) against this snapshot, or
  - (b) full contents of every changed/added file with its complete repo-relative path.
- Include a short change summary + list of touched files + any new files added.
- **No new npm dependencies** without listing and justifying them separately.
- No `.env`/secrets exist in this zip by design — do not attempt to run the app or hit databases. Work statically (code + types). Ask via Shaun if you need runtime facts.
- Do not touch protected paths (see repo `AGENTS.md`): migrations (`backend/supabase/migrations/`, `supabase/migrations/`), `docs/sa-*/validation/*` fixtures, `quote-core-roof-takeoff-*.tgz`, `app/lib/supabase/database.types.ts` (UTF-16LE, node-script edits only), `docs/DESIGN_SYSTEM.md`.

## Repo map
- `app/` — main authenticated app (workspaces, quotes, takeoff workstation, components, billing, admin)
- `app/(public)/` — marketing site + ALL free tools (trade calculators, roofing calculators, takeoff builder, doc generators, measurement-to-quote, supplier-pricing-tool …)
- `app/components/ui/v2/` — **v2 UI primitives. Build UI on these (`QcButton`, `QcLinkButton`, `QcDialog`, …; `data-qc-ui="v2"`), plus tokens in `app/components/ui/v2/qc-tokens.css`**
- `lib/` — shared logic · `app/api/` or API routes — backend · `emails/` — email templates · `docs/` — standards + docs
- `public/` — static assets · `scripts/` — ops/backfill scripts · `e2e/`, `tests/` — tests

## UX hard rules (v2 — apply to every UI change)
1. Controls are **rounded-corner squares, never full-round pills**. Radius tokens: control 12px `--qc-radius-control`, small 8px, card 16px, dialog 20px.
2. Primary button: orange gradient `linear-gradient(135deg,#FF641F 0%,#FF8A3D 55%,#FFB36B 100%)` with `#191B20` text. Secondary: near-black `#191F27` with light text. Ghost: transparent, orange hover.
3. Use v2 primitives + CSS variables from `qc-tokens.css`. Never reintroduce rounded-full buttons/toggles on v2 surfaces.
4. Icons: Heroicons outline 24×24 (`fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}`). Never 20px solid-fill icons.
5. Never use browser `confirm()`/`alert()` — the app has its own confirm modal pattern (see existing components).
6. When unsure about a pattern: copy from `app/components/ui/v2/` or an already-migrated v2 surface. Do not guess.

## Code standards
- TypeScript strict; do not add new `any`s.
- Keep changes surgical — no drive-by refactors outside the task scope.
- Follow existing file/folder conventions; colocate with the feature you're editing.
- Client components: `'use client'` where needed; respect existing data-fetch patterns.

## If the build matters
You can't run `next build` here (no env/deps installed). Gavin runs it after applying your changes. If your change is type-risky, say so in the summary.
