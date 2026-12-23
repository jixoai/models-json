# models-json AGENTS.md

This repository uses the canonical UI rules in [`docs/UI-DESIGN-GRAIL.md`](docs/UI-DESIGN-GRAIL.md).
Read it before changing any `site-v2/` UI, copy, icons, charts, or layout.

## Required UI workflow

1. Start from the design grail; keep its prompt as the review checklist.
2. Make UI changes only in `site-v2/` (plus shared scripts/schemas when needed).
3. Keep the creator-only catalog and static GitHub Pages constraints intact:
   - no runtime third-party requests, no inline scripts, no secrets;
   - same-origin data under `/site-data/*`; all filters and view state in the URL;
   - 12 locales must stay in sync; update `site-v2/src/i18n/messages/*.json`.
4. Apply the grail before writing code:
   - no eyebrow labels, `uppercase`, `word · word`, `a | b`, or `IconSparkles`;
   - no decorative gradients/glows/blinking dots; only meaningful color;
   - badges only for exceptional/actionable states, never default metadata;
   - no nested bordered containers; use spacing and background layers;
   - one solid primary button per view; no nested modals; whole rows clickable;
   - long lists summarize and use "Show more" / "Show less";
   - no extra `max-w-*` on body/heading text; use the shared page container;
   - charts use straight segments and square markers, isolated points visible;
   - monospace only for machine text (ids, URLs, code, numeric tables).
5. Run the shift-left gates before finishing:
   ```bash
   node scripts/ui-grail-check.mjs
   node scripts/i18n-check.mjs
   node --test scripts/test.mjs
   pnpm --prefix site-v2 typecheck
   pnpm --prefix site-v2 test
   pnpm --prefix site-v2 build
   node scripts/build-site-v2.mjs --skip-build
   node scripts/verify-site-v2-artifact.mjs --dir _site-v2
   # mobile/UI DOM checks (requires preview on 13681):
   pnpm --prefix site-v2 check:mobile
   ```
6. When removing UI, delete its CSS, unused components, tests, and documentation references
   (no zombie code). Never leave decorative components behind.
7. Commit marker: `🤖jixoai/models-json@warbler1⌨️`. PRs squash-merge; do not touch port 55124.

## Catalog and release boundaries

- Creator-only policy: never add reseller/deployer providers or models.
- `dist/` is generated; rebuild with the deterministic scripts, do not hand-edit.
- `fixtures/` are dated upstream captures; refresh through `scripts/refresh-upstreams.mjs`
  and `scripts/refresh-agents.mjs`; never pin a single dated fixture or page hash.
- Unpriced rows must stay explicit (`missing-token-price`), never fabricated.
- Release assets and `SHA256SUMS.txt` must stay deterministic.
